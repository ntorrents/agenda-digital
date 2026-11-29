import { NextResponse } from 'next/server'
import { clearLoginSecurity } from '@/lib/login-security'

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { email?: string }
    if (body.email) await clearLoginSecurity(body.email)
  } catch {
    // ignore
  }
  return NextResponse.json({ ok: true })
}
