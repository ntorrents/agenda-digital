'use client'

import { useCallback, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { Loader2, ArrowRight } from 'lucide-react'
import { useTranslations, useLocale } from 'next-intl'
import { LanguageSwitcher } from '@/components/ui/LanguageSwitcher'
import { Locale } from '@/i18n'
import { PetitDiariBrandHero } from '@/components/brand/PetitDiariBrand'
import { PetitDiariBrandFooter } from '@/components/brand/PetitDiariBrandFooter'
import { TurnstileWidget } from '@/components/auth/TurnstileWidget'

const GENERIC_ERROR =
  'Credencials incorrectes. Si el problema continua, contacta amb l’escola.'
const CAPTCHA_ERROR = 'Completa la verificació de seguretat i torna-ho a provar.'
const RATE_LIMIT_ERROR =
  'Massa intents des d’aquest dispositiu. Espera uns minuts i torna-ho a provar.'

type GateResponse = {
  allowed: boolean
  captchaRequired: boolean
  locked: boolean
  retryAfterSeconds: number
  failCount: number
  message: string | null
  turnstileSiteKey?: string | null
  captchaInvalid?: boolean
}

function isAuthRateLimitError(error: { message?: string; status?: number } | null): boolean {
  if (!error) return false
  if (error.status === 429) return true
  const msg = (error.message || '').toLowerCase()
  return (
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('over_request_rate_limit')
  )
}

export default function LoginPage() {
  const t = useTranslations('login')
  const locale = useLocale() as Locale
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [captchaRequired, setCaptchaRequired] = useState(false)
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const [captchaKey, setCaptchaKey] = useState(0)

  const onCaptchaToken = useCallback((token: string | null) => {
    setCaptchaToken(token)
  }, [])

  const resetCaptcha = () => {
    setCaptchaToken(null)
    setCaptchaKey((k) => k + 1)
  }

  const applyGateUi = (gate: GateResponse) => {
    if (gate.turnstileSiteKey) setTurnstileSiteKey(gate.turnstileSiteKey)
    setCaptchaRequired(Boolean(gate.captchaRequired && gate.turnstileSiteKey))
    if (gate.message) setErrorMessage(gate.message)
    else if (!gate.allowed) setErrorMessage(GENERIC_ERROR)
  }

  const handleEmailChange = (value: string) => {
    setEmail(value)
    // Canviar de compte: no heretar captcha/errors de l’anterior
    setErrorMessage(null)
    setCaptchaRequired(false)
    resetCaptcha()
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setErrorMessage(null)

    try {
      // 1) Gate per EMAIL (no per IP): cooldown / bloqueig / captcha
      const gateRes = await fetch('/api/auth/login-gate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      if (!gateRes.ok) {
        setErrorMessage(GENERIC_ERROR)
        setIsLoading(false)
        return
      }
      const gate = (await gateRes.json()) as GateResponse
      applyGateUi(gate)

      if (!gate.allowed) {
        setIsLoading(false)
        return
      }

      if (gate.captchaRequired && gate.turnstileSiteKey && !captchaToken) {
        setErrorMessage(CAPTCHA_ERROR)
        setIsLoading(false)
        return
      }

      const supabase = createClient()
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined)

      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (error) {
        if (isAuthRateLimitError(error)) {
          setErrorMessage(RATE_LIMIT_ERROR)
          setIsLoading(false)
          return
        }

        void import('@/app/actions/audit').then(({ recordAuditError }) =>
          recordAuditError({
            action: 'auth.login_failed',
            entityType: 'session',
            message: error.message,
            context: { email },
          })
        )

        const failRes = await fetch('/api/auth/login-failure', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, captchaToken }),
        })
        if (failRes.ok) {
          const failGate = (await failRes.json()) as GateResponse
          applyGateUi(failGate)
          if (!failGate.message) setErrorMessage(GENERIC_ERROR)
        } else {
          setErrorMessage(GENERIC_ERROR)
        }
        resetCaptcha()
        setIsLoading(false)
        return
      }

      // Èxit → netejar comptador NOMÉS d’aquest email
      void fetch('/api/auth/login-success', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      }).catch(() => undefined)

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('force_password_reset, role, status')
        .eq('id', data.user.id)
        .maybeSingle()

      if (profileError) {
        console.error('Profile fetch error:', profileError)
      }

      if (profile?.status && profile.status !== 'active') {
        await supabase.auth.signOut()
        setErrorMessage(t('errorInactive'))
        setIsLoading(false)
        return
      }

      if (profile?.force_password_reset) {
        void import('@/app/actions/audit').then(({ recordLoginAudit }) => recordLoginAudit())
        window.location.assign('/force-password-reset')
        return
      }

      const role =
        profile?.role || data.user.app_metadata?.role || data.user.user_metadata?.role

      let dest = '/dashboard'
      if (role === 'superadmin') dest = '/superadmin'
      else if (role === 'guardian') dest = '/mi-hijo'
      else if (role === 'teacher' || role === 'admin' || role === 'auxiliary') dest = '/dashboard'
      else {
        setErrorMessage(GENERIC_ERROR)
        setIsLoading(false)
        return
      }

      void import('@/app/actions/audit')
        .then(({ recordLoginAudit }) => recordLoginAudit())
        .catch(() => undefined)

      window.location.assign(dest)
      return
    } catch {
      setErrorMessage(GENERIC_ERROR)
      setIsLoading(false)
    }
  }

  return (
    <main className="min-h-screen bg-[#faf8f5] flex items-center justify-center p-4 sm:p-6 font-sans">
      <div className="fixed top-4 right-4 z-50">
        <LanguageSwitcher currentLocale={locale} />
      </div>

      <div className="w-full mx-auto space-y-6" style={{ maxWidth: '420px' }}>
        <div className="text-center space-y-2">
          <PetitDiariBrandHero />
          <h1 className="text-2xl font-black tracking-tight text-stone-800">{t('title')}</h1>
          <p className="text-xs text-stone-500 max-w-[280px] mx-auto">{t('subtitle')}</p>
        </div>

        <Card className="rounded-[28px] border border-stone-200/80 bg-white shadow-xl shadow-stone-200/50 p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-stone-800">Iniciar sessió</h2>
            <p className="text-xs text-stone-400 mt-0.5">Accedeix amb el teu compte del centre</p>
          </div>

          {errorMessage && (
            <div className="p-3.5 rounded-2xl bg-orange-50 border border-orange-200/80 text-orange-800 text-xs font-medium leading-relaxed">
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold tracking-wide text-stone-600 uppercase">
                {t('emailLabel')}
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => handleEmailChange(e.target.value)}
                className="w-full bg-[#f8f6f3] border-none text-stone-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]/20 transition-all font-medium"
                placeholder={t('emailPlaceholder')}
                required
                autoComplete="username"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold tracking-wide text-stone-600 uppercase">
                  {t('passwordLabel')}
                </label>
                <Link
                  href="/auth/forgot-password"
                  className="text-[11px] font-bold text-[#0f766e] hover:underline"
                >
                  {t('forgotLink')}
                </Link>
              </div>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-[#f8f6f3] border-none text-stone-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#0f766e]/20 transition-all font-medium"
                placeholder={t('passwordPlaceholder')}
                required
                autoComplete="current-password"
              />
            </div>

            {captchaRequired && turnstileSiteKey && (
              <TurnstileWidget
                key={captchaKey}
                siteKey={turnstileSiteKey}
                onToken={onCaptchaToken}
              />
            )}

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full bg-[#0f766e] hover:bg-[#0f766e]/90 text-white font-bold py-6 rounded-xl shadow-lg shadow-[#0f766e]/20 transition-all active:scale-[0.98] mt-2 group"
            >
              {isLoading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <>
                  {t('button')}
                  <ArrowRight className="ml-2 h-4 w-4 opacity-70 group-hover:translate-x-1 transition-transform" />
                </>
              )}
            </Button>
          </form>
        </Card>

        <PetitDiariBrandFooter />
      </div>
    </main>
  )
}
