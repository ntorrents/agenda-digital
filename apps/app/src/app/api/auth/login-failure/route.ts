import { NextResponse } from 'next/server'
import {
  clientIpFromHeaders,
  LOGIN_GENERIC_ERROR,
  recordLoginFailure,
  verifyTurnstileToken,
} from '@/lib/login-security'

export async function POST(request: Request) {
  let email = ''
  let captchaToken: string | null = null
  try {
    const body = (await request.json()) as { email?: string; captchaToken?: string }
    email = body.email || ''
    captchaToken = body.captchaToken || null
  } catch {
    return NextResponse.json({ error: 'invalid' }, { status: 400 })
  }

  const ip = clientIpFromHeaders(request.headers)

  try {
    // Si ya requería captcha (fail_count previo), validamos token cuando esté configurado
    const { getLoginGate } = await import('@/lib/login-security')
    const before = await getLoginGate(email)
    if (before.captchaRequired) {
      const captcha = await verifyTurnstileToken(captchaToken, ip)
      if (!captcha.ok) {
        return NextResponse.json({
          ...before,
          allowed: false,
          message: LOGIN_GENERIC_ERROR,
          captchaInvalid: true,
        })
      }
    }

    const gate = await recordLoginFailure({ email, ip })
    return NextResponse.json({
      ...gate,
      message: gate.locked
        ? gate.message
        : gate.retryAfterSeconds > 0
          ? gate.message
          : LOGIN_GENERIC_ERROR,
      turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || null,
    })
  } catch (e) {
    console.error('[login-failure]', e)
    return NextResponse.json({
      allowed: false,
      captchaRequired: false,
      locked: false,
      retryAfterSeconds: 0,
      failCount: 0,
      message: LOGIN_GENERIC_ERROR,
    })
  }
}
