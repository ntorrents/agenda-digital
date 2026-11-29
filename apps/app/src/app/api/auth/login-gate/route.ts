import { NextResponse } from 'next/server'
import { getLoginGate } from '@/lib/login-security'

export async function POST(request: Request) {
  let email = ''
  try {
    const body = (await request.json()) as { email?: string }
    email = body.email || ''
  } catch {
    return NextResponse.json({ error: 'invalid' }, { status: 400 })
  }

  try {
    const gate = await getLoginGate(email)
    return NextResponse.json({
      ...gate,
      turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || null,
    })
  } catch (e) {
    console.error('[login-gate]', e)
    // Fail-open suave: no tumbar login si falta la tabla aún
    return NextResponse.json({
      allowed: true,
      captchaRequired: false,
      locked: false,
      retryAfterSeconds: 0,
      failCount: 0,
      message: null,
      turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || null,
    })
  }
}
