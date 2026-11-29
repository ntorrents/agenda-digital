import { getSuperadminDb } from '@/lib/superadmin'

export async function fetchFamiliesOpsDashboard(schoolId?: string | null) {
  const admin = await getSuperadminDb()
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString()

  let guardiansQuery = admin
    .from('profiles')
    .select('id, email, full_name, school_id, welcome_email_sent, force_password_reset, created_at, schools(name)')
    .eq('role', 'guardian')
    .eq('status', 'active')
    .order('full_name')
    .limit(500)

  if (schoolId) guardiansQuery = guardiansQuery.eq('school_id', schoolId)

  const { data: guardians } = await guardiansQuery
  const ids = (guardians || []).map((g) => g.id as string)

  const [{ data: pushRows }, { data: pwaRows }, { data: loginRows }, { data: schools }] =
    await Promise.all([
      ids.length
        ? admin.from('push_subscriptions').select('user_id').in('user_id', ids)
        : Promise.resolve({ data: [] as { user_id: string }[] }),
      admin
        .from('audit_logs')
        .select('actor_id, action, created_at')
        .in('action', ['pwa.standalone', 'pwa.install', 'pwa.browser'])
        .gte('created_at', weekAgo)
        .limit(3000),
      admin
        .from('audit_logs')
        .select('actor_id, created_at')
        .eq('action', 'auth.login')
        .gte('created_at', weekAgo)
        .limit(5000),
      admin.from('schools').select('id, name').order('name'),
    ])

  const pushSet = new Set((pushRows || []).map((r) => r.user_id as string))
  const pwaStandalone = new Set<string>()
  const pwaBrowser = new Set<string>()
  for (const row of pwaRows || []) {
    const id = row.actor_id as string | null
    if (!id) continue
    if (row.action === 'pwa.standalone' || row.action === 'pwa.install') pwaStandalone.add(id)
    if (row.action === 'pwa.browser') pwaBrowser.add(id)
  }

  const lastLogin = new Map<string, string>()
  for (const row of loginRows || []) {
    const id = row.actor_id as string | null
    if (!id) continue
    const prev = lastLogin.get(id)
    if (!prev || row.created_at > prev) lastLogin.set(id, row.created_at as string)
  }

  const rows = (guardians || []).map((g) => {
    const id = g.id as string
    const loginAt = lastLogin.get(id) || null
    return {
      id,
      email: g.email as string | null,
      fullName: g.full_name as string | null,
      schoolId: g.school_id as string | null,
      schoolName: (g.schools as { name?: string } | null)?.name || '—',
      welcomeSent: Boolean(g.welcome_email_sent),
      forcePasswordReset: Boolean(g.force_password_reset),
      pushEnabled: pushSet.has(id),
      pwaStandalone: pwaStandalone.has(id),
      openedBrowser: pwaBrowser.has(id) && !pwaStandalone.has(id),
      lastLoginAt: loginAt,
      active7d: Boolean(loginAt),
    }
  })

  const summary = {
    total: rows.length,
    withPush: rows.filter((r) => r.pushEnabled).length,
    withPwa: rows.filter((r) => r.pwaStandalone).length,
    active7d: rows.filter((r) => r.active7d).length,
    inactive7d: rows.filter((r) => !r.active7d).length,
    pendingPassword: rows.filter((r) => r.forcePasswordReset).length,
  }

  return { rows, summary, schools: schools || [] }
}
