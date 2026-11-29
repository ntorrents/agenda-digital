import { getSuperadminDb } from '@/lib/superadmin'
import { DEFAULT_STAFF_PASSWORD } from '@/lib/superadmin-constants'

function hoursAgoIso(hours: number) {
  return new Date(Date.now() - hours * 3600_000).toISOString()
}

export async function fetchSecurityDashboard() {
  const admin = await getSuperadminDb()
  const since24h = hoursAgoIso(24)
  const since7d = hoursAgoIso(24 * 7)

  const [
    { data: fails24 },
    { data: fails7 },
    { data: locks },
    { data: pendingReset },
    { data: knownEmails },
    loginOkRes,
  ] = await Promise.all([
    admin
      .from('audit_logs')
      .select('id, payload, created_at')
      .eq('action', 'auth.login_failed')
      .gte('created_at', since24h)
      .order('created_at', { ascending: false })
      .limit(2000),
    admin
      .from('audit_logs')
      .select('id, payload, created_at')
      .eq('action', 'auth.login_failed')
      .gte('created_at', since7d)
      .limit(5000),
    admin
      .from('login_security')
      .select('email_normalized, fail_count, locked_at, cooldown_until, last_ip, last_attempt_at, captcha_required')
      .order('updated_at', { ascending: false })
      .limit(200),
    admin
      .from('profiles')
      .select('id, email, full_name, role, school_id, force_password_reset, schools(name)')
      .eq('force_password_reset', true)
      .neq('role', 'superadmin')
      .order('email')
      .limit(200),
    admin.from('profiles').select('email').not('email', 'is', null).limit(20000),
    admin
      .from('audit_logs')
      .select('*', { count: 'exact', head: true })
      .eq('action', 'auth.login')
      .gte('created_at', since24h),
  ])

  const known = new Set(
    (knownEmails || [])
      .map((r) => (r.email as string | null)?.toLowerCase())
      .filter(Boolean) as string[]
  )

  const emailCounts = new Map<string, number>()
  for (const row of fails24 || []) {
    const email = String((row.payload as { email?: string } | null)?.email || '')
      .trim()
      .toLowerCase()
    if (!email) continue
    emailCounts.set(email, (emailCounts.get(email) || 0) + 1)
  }

  const suspiciousEmails = [...emailCounts.entries()]
    .map(([email, count]) => ({
      email,
      count,
      knownUser: known.has(email),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 30)

  const ipCounts = new Map<string, number>()
  for (const row of locks || []) {
    const ip = (row.last_ip as string | null) || ''
    if (!ip) continue
    ipCounts.set(ip, (ipCounts.get(ip) || 0) + 1)
  }

  const fail24 = fails24?.length || 0
  const loginOk24 = loginOkRes.count || 0
  const fail7 = fails7?.length || 0

  // Fallos por familia conocida (guardian)
  const familyFailMap = new Map<string, { email: string; count: number }>()
  for (const [email, count] of emailCounts) {
    if (!known.has(email)) continue
    familyFailMap.set(email, { email, count })
  }

  const lockedRows = (locks || []).filter((r) => r.locked_at)
  const cooldownRows = (locks || []).filter(
    (r) => !r.locked_at && r.cooldown_until && new Date(r.cooldown_until as string) > new Date()
  )

  return {
    summary: {
      fails24h: fail24,
      fails7d: fail7,
      loginsOk24h: loginOk24 || 0,
      failRatio24h:
        fail24 + (loginOk24 || 0) > 0
          ? fail24 / (fail24 + (loginOk24 || 0))
          : 0,
      lockedAccounts: lockedRows.length,
      inCooldown: cooldownRows.length,
      pendingPasswordReset: (pendingReset || []).length,
    },
    suspiciousEmails,
    topIps: [...ipCounts.entries()]
      .map(([ip, count]) => ({ ip, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 20),
    locks: locks || [],
    pendingReset: pendingReset || [],
    familyFails: [...familyFailMap.values()].sort((a, b) => b.count - a.count).slice(0, 40),
    defaultPasswordHint: DEFAULT_STAFF_PASSWORD,
    alerts: buildSecurityAlerts({
      fail24,
      locked: lockedRows.length,
      suspiciousUnknown: suspiciousEmails.filter((s) => !s.knownUser && s.count >= 5).length,
    }),
  }
}

function buildSecurityAlerts(input: {
  fail24: number
  locked: number
  suspiciousUnknown: number
}) {
  const alerts: { level: 'critical' | 'warn' | 'info'; text: string }[] = []
  if (input.fail24 >= 50) {
    alerts.push({
      level: 'critical',
      text: `${input.fail24} intents de login fallits en 24h (possible atac automatitzat).`,
    })
  } else if (input.fail24 >= 15) {
    alerts.push({
      level: 'warn',
      text: `${input.fail24} intents fallits en 24h.`,
    })
  }
  if (input.locked > 0) {
    alerts.push({
      level: 'warn',
      text: `${input.locked} comptes bloquejats per intents fallits.`,
    })
  }
  if (input.suspiciousUnknown >= 3) {
    alerts.push({
      level: 'critical',
      text: `${input.suspiciousUnknown} emails desconeguts amb ≥5 fallades (credential stuffing).`,
    })
  }
  if (alerts.length === 0) {
    alerts.push({ level: 'info', text: 'Sense alertes crítiques d’accés en les darreres 24h.' })
  }
  return alerts
}
