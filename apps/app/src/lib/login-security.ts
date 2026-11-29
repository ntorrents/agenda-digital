import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeEmail } from '@/lib/auth-email'

/** Escalado: 7 fallos → 15 min; 12 → 30 min; 15 → bloqueo hasta desbloqueo manual */
export const LOGIN_SECURITY = {
  tier1Fails: 7,
  tier1CooldownSeconds: 15 * 60,
  tier2Fails: 12,
  tier2CooldownSeconds: 30 * 60,
  lockFails: 15,
} as const

export const LOGIN_GENERIC_ERROR =
  'Credencials incorrectes. Si el problema continua, contacta amb l’escola.'

export const LOGIN_LOCKED_ERROR =
  'Aquest compte està bloquejat per massa intents fallits. Contacta amb l’escola per desbloquejar-lo.'

export const LOGIN_CAPTCHA_ERROR =
  'Completa la verificació de seguretat i torna-ho a provar.'

export const LOGIN_CAPTCHA_INVALID_ERROR =
  'La verificació de seguretat ha caducat o no és vàlida. Torna-la a completar.'

export const LOGIN_RATE_LIMIT_ERROR =
  'Massa intents des d’aquest dispositiu. Espera uns minuts i torna-ho a provar amb el compte correcte.'

export type LoginGateStatus = {
  allowed: boolean
  captchaRequired: boolean
  locked: boolean
  retryAfterSeconds: number
  failCount: number
  message: string | null
}

type LoginSecurityRow = {
  email_normalized: string
  fail_count: number
  cooldown_until: string | null
  locked_at: string | null
  locked_reason: string | null
  captcha_required: boolean
}

function secondsUntil(iso: string | null | undefined): number {
  if (!iso) return 0
  const ms = new Date(iso).getTime() - Date.now()
  return ms > 0 ? Math.ceil(ms / 1000) : 0
}

export function formatRetryAfter(seconds: number): string {
  if (seconds <= 0) return ''
  const mins = Math.max(1, Math.ceil(seconds / 60))
  if (mins === 1) return '1 minut'
  return `${mins} minuts`
}

export function cooldownMessage(retryAfterSeconds: number): string {
  const wait = formatRetryAfter(retryAfterSeconds)
  if (!wait) {
    return 'Massa intents fallits. Torna-ho a provar més tard o contacta amb l’escola.'
  }
  return `Massa intents fallits en aquest compte. Espera ${wait} abans de tornar-ho a provar.`
}

export async function getLoginGate(emailRaw: string): Promise<LoginGateStatus> {
  const email = normalizeEmail(emailRaw)
  if (!email) {
    return {
      allowed: false,
      captchaRequired: false,
      locked: false,
      retryAfterSeconds: 0,
      failCount: 0,
      message: LOGIN_GENERIC_ERROR,
    }
  }

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('login_security')
    .select(
      'email_normalized, fail_count, cooldown_until, locked_at, locked_reason, captcha_required'
    )
    .eq('email_normalized', email)
    .maybeSingle()

  if (error) {
    console.error('[login-security] getLoginGate', error.message)
    return {
      allowed: true,
      captchaRequired: false,
      locked: false,
      retryAfterSeconds: 0,
      failCount: 0,
      message: null,
    }
  }

  const row = data as LoginSecurityRow | null
  if (!row) {
    return {
      allowed: true,
      captchaRequired: false,
      locked: false,
      retryAfterSeconds: 0,
      failCount: 0,
      message: null,
    }
  }

  if (row.locked_at) {
    return {
      allowed: false,
      captchaRequired: false,
      locked: true,
      retryAfterSeconds: 0,
      failCount: row.fail_count,
      message: LOGIN_LOCKED_ERROR,
    }
  }

  const retryAfterSeconds = secondsUntil(row.cooldown_until)
  if (retryAfterSeconds > 0) {
    return {
      allowed: false,
      captchaRequired: row.captcha_required || row.fail_count >= LOGIN_SECURITY.tier1Fails,
      locked: false,
      retryAfterSeconds,
      failCount: row.fail_count,
      message: cooldownMessage(retryAfterSeconds),
    }
  }

  return {
    allowed: true,
    captchaRequired: row.captcha_required || row.fail_count >= 3,
    locked: false,
    retryAfterSeconds: 0,
    failCount: row.fail_count,
    message: null,
  }
}

export async function recordLoginFailure(input: {
  email: string
  ip?: string | null
}): Promise<LoginGateStatus> {
  const email = normalizeEmail(input.email)
  if (!email) {
    return {
      allowed: false,
      captchaRequired: false,
      locked: false,
      retryAfterSeconds: 0,
      failCount: 0,
      message: LOGIN_GENERIC_ERROR,
    }
  }

  const admin = createAdminClient()
  const { data: existing } = await admin
    .from('login_security')
    .select(
      'email_normalized, fail_count, cooldown_until, locked_at, locked_reason, captcha_required'
    )
    .eq('email_normalized', email)
    .maybeSingle()

  const prevRow = existing as LoginSecurityRow | null
  const prev = prevRow?.fail_count || 0
  const nextCount = prev + 1
  const now = new Date()
  let cooldownUntil: string | null = null
  let lockedAt: string | null = prevRow?.locked_at || null
  let lockedReason: string | null = prevRow?.locked_reason || null
  let captchaRequired = nextCount >= 3

  if (nextCount >= LOGIN_SECURITY.lockFails) {
    lockedAt = now.toISOString()
    lockedReason = 'max_failed_attempts'
    cooldownUntil = null
  } else if (nextCount >= LOGIN_SECURITY.tier2Fails) {
    cooldownUntil = new Date(
      now.getTime() + LOGIN_SECURITY.tier2CooldownSeconds * 1000
    ).toISOString()
  } else if (nextCount >= LOGIN_SECURITY.tier1Fails) {
    cooldownUntil = new Date(
      now.getTime() + LOGIN_SECURITY.tier1CooldownSeconds * 1000
    ).toISOString()
  }

  if (nextCount >= LOGIN_SECURITY.tier1Fails) captchaRequired = true

  const payload = {
    email_normalized: email,
    fail_count: nextCount,
    cooldown_until: cooldownUntil,
    locked_at: lockedAt,
    locked_reason: lockedReason,
    last_ip: input.ip || null,
    last_attempt_at: now.toISOString(),
    captcha_required: captchaRequired,
    updated_at: now.toISOString(),
  }

  const { error } = await admin.from('login_security').upsert(payload, {
    onConflict: 'email_normalized',
  })
  if (error) {
    console.error('[login-security] upsert fail', error.message)
  }

  return getLoginGate(email)
}

export async function clearLoginSecurity(emailRaw: string) {
  const email = normalizeEmail(emailRaw)
  if (!email) return
  const admin = createAdminClient()
  await admin.from('login_security').delete().eq('email_normalized', email)
}

export async function unlockLoginAccount(emailRaw: string) {
  return clearLoginSecurity(emailRaw)
}

export async function verifyTurnstileToken(token: string | null | undefined, ip?: string | null) {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim()
  if (!secret) {
    return { ok: true, skipped: true as const }
  }
  if (!token) return { ok: false, skipped: false as const }

  const body = new URLSearchParams()
  body.set('secret', secret)
  body.set('response', token)
  if (ip) body.set('remoteip', ip)

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body,
  })
  const data = (await res.json()) as { success?: boolean }
  return { ok: Boolean(data.success), skipped: false as const }
}

export function clientIpFromHeaders(headers: Headers): string | null {
  const xf = headers.get('x-forwarded-for')
  if (xf) return xf.split(',')[0]?.trim() || null
  return headers.get('x-real-ip')
}

/** Detecta rate-limit de Supabase Auth (per IP), no el nostre bloqueig per email. */
export function isAuthRateLimitError(error: { message?: string; status?: number } | null): boolean {
  if (!error) return false
  if (error.status === 429) return true
  const msg = (error.message || '').toLowerCase()
  return (
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('over_request_rate_limit')
  )
}
