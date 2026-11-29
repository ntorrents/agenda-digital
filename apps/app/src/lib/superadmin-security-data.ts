import { getSuperadminDb } from '@/lib/superadmin'
import { DEFAULT_STAFF_PASSWORD } from '@/lib/superadmin-constants'
import type { SaOpsFilterValues } from '@/lib/superadmin-filters'

export async function fetchSecurityDashboard(filters: SaOpsFilterValues) {
  const admin = await getSuperadminDb()
  const { schoolId, sinceIso, untilIso, label } = filters

  let failsQuery = admin
    .from('audit_logs')
    .select('id, payload, created_at, school_id')
    .eq('action', 'auth.login_failed')
    .gte('created_at', sinceIso)
    .order('created_at', { ascending: false })
    .limit(5000)

  let loginOkQuery = admin
    .from('audit_logs')
    .select('*', { count: 'exact', head: true })
    .eq('action', 'auth.login')
    .gte('created_at', sinceIso)

  if (untilIso) {
    failsQuery = failsQuery.lt('created_at', untilIso)
    loginOkQuery = loginOkQuery.lt('created_at', untilIso)
  }
  if (schoolId) {
    failsQuery = failsQuery.eq('school_id', schoolId)
    loginOkQuery = loginOkQuery.eq('school_id', schoolId)
  }

  let pendingResetQuery = admin
    .from('profiles')
    .select('id, email, full_name, role, school_id, force_password_reset, schools(name)')
    .eq('force_password_reset', true)
    .neq('role', 'superadmin')
    .order('email')
    .limit(200)

  if (schoolId) pendingResetQuery = pendingResetQuery.eq('school_id', schoolId)

  let profilesForSchoolQuery = schoolId
    ? admin.from('profiles').select('email').eq('school_id', schoolId).not('email', 'is', null).limit(20000)
    : admin.from('profiles').select('email').not('email', 'is', null).limit(20000)

  const [
    { data: fails },
    { data: locks },
    { data: pendingReset },
    { data: knownEmails },
    loginOkRes,
    { data: schools },
  ] = await Promise.all([
    failsQuery,
    admin
      .from('login_security')
      .select('email_normalized, fail_count, locked_at, cooldown_until, last_ip, last_attempt_at, captcha_required, updated_at')
      .order('updated_at', { ascending: false })
      .limit(300),
    pendingResetQuery,
    profilesForSchoolQuery,
    loginOkQuery,
    admin.from('schools').select('id, name').order('name'),
  ])

  const known = new Set(
    (knownEmails || [])
      .map((r) => (r.email as string | null)?.toLowerCase())
      .filter(Boolean) as string[]
  )

  // Si hi ha escola però els fails no porten school_id, completem per email del centre
  let failRows = fails || []
  if (schoolId && failRows.length === 0) {
    let fallback = admin
      .from('audit_logs')
      .select('id, payload, created_at, school_id')
      .eq('action', 'auth.login_failed')
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(5000)
    if (untilIso) fallback = fallback.lt('created_at', untilIso)
    const { data: failsAll } = await fallback

    failRows = (failsAll || []).filter((row) => {
      const email = String((row.payload as { email?: string } | null)?.email || '')
        .trim()
        .toLowerCase()
      return email && known.has(email)
    })
  }

  const emailCounts = new Map<string, number>()
  for (const row of failRows) {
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

  let lockRows = locks || []
  if (schoolId) {
    lockRows = lockRows.filter((r) => known.has(String(r.email_normalized || '').toLowerCase()))
  }
  // Filtre temporal aproximat per last_attempt / updated
  lockRows = lockRows.filter((r) => {
    const ts = (r.last_attempt_at as string | null) || (r.updated_at as string | null)
    if (!ts) return true
    if (ts < sinceIso) return false
    if (untilIso && ts >= untilIso) return false
    return true
  })

  const ipCounts = new Map<string, number>()
  for (const row of lockRows) {
    const ip = (row.last_ip as string | null) || ''
    if (!ip) continue
    ipCounts.set(ip, (ipCounts.get(ip) || 0) + 1)
  }

  const failCount = failRows.length
  const loginOk = loginOkRes.count || 0

  const familyFailMap = new Map<string, { email: string; count: number }>()
  for (const [email, count] of emailCounts) {
    if (!known.has(email)) continue
    familyFailMap.set(email, { email, count })
  }

  const lockedRows = lockRows.filter((r) => r.locked_at)
  const cooldownRows = lockRows.filter(
    (r) => !r.locked_at && r.cooldown_until && new Date(r.cooldown_until as string) > new Date()
  )

  return {
    summary: {
      failsInPeriod: failCount,
      loginsOkInPeriod: loginOk,
      failRatio:
        failCount + loginOk > 0 ? failCount / (failCount + loginOk) : 0,
      lockedAccounts: lockedRows.length,
      inCooldown: cooldownRows.length,
      pendingPasswordReset: (pendingReset || []).length,
      periodLabel: label,
    },
    suspiciousEmails,
    topIps: [...ipCounts.entries()]
      .map(([ip, count]) => ({ ip, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 20),
    locks: lockRows,
    pendingReset: pendingReset || [],
    familyFails: [...familyFailMap.values()].sort((a, b) => b.count - a.count).slice(0, 40),
    defaultPasswordHint: DEFAULT_STAFF_PASSWORD,
    schools: schools || [],
    alerts: buildSecurityAlerts({
      failCount,
      locked: lockedRows.length,
      suspiciousUnknown: suspiciousEmails.filter((s) => !s.knownUser && s.count >= 5).length,
      periodLabel: label,
    }),
  }
}

function buildSecurityAlerts(input: {
  failCount: number
  locked: number
  suspiciousUnknown: number
  periodLabel: string
}) {
  const alerts: { level: 'critical' | 'warn' | 'info'; text: string }[] = []
  if (input.failCount >= 50) {
    alerts.push({
      level: 'critical',
      text: `${input.failCount} intents de login fallits (${input.periodLabel}) — possible atac automatitzat.`,
    })
  } else if (input.failCount >= 15) {
    alerts.push({
      level: 'warn',
      text: `${input.failCount} intents fallits (${input.periodLabel}).`,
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
    alerts.push({
      level: 'info',
      text: `Sense alertes crítiques d’accés en el període (${input.periodLabel}).`,
    })
  }
  return alerts
}
