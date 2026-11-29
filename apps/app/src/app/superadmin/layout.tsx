import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { SuperadminLogout } from '@/components/superadmin/SuperadminLogout'

const nav = [
  { href: '/superadmin', label: 'Panoràmica', group: 'CEO' },
  { href: '/superadmin/escoles', label: 'Escoles', group: 'CEO' },
  { href: '/superadmin/finances', label: 'Finances', group: 'CEO' },
  { href: '/superadmin/families', label: 'Famílies', group: 'Ops' },
  { href: '/superadmin/infra', label: 'Infra', group: 'Ops' },
  { href: '/superadmin/seguretat', label: 'Seguretat', group: 'Ops' },
  { href: '/superadmin/importar', label: 'Importació', group: 'Ops' },
  { href: '/superadmin/alertes', label: 'Alertes', group: 'Ops' },
  { href: '/superadmin/usuaris', label: 'Usuaris', group: 'Ops' },
  { href: '/superadmin/logs', label: 'Auditoria', group: 'Ops' },
  { href: '/superadmin/ajustes', label: 'Ajustos', group: 'Sistema' },
]

export default async function SuperadminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const tCommon = await getTranslations('common')

  if (!user) redirect('/login')

  const metaRole = user.app_metadata?.role as string | undefined
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, force_password_reset')
    .eq('id', user.id)
    .maybeSingle()

  const role = profile?.role || metaRole
  if (role !== 'superadmin') redirect('/login')

  if (profile?.force_password_reset) redirect('/force-password-reset')

  const groups = ['CEO', 'Ops', 'Sistema'] as const

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_#0f766e22_0%,_transparent_45%),linear-gradient(180deg,#020617_0%,#0b1220_100%)] text-slate-300 font-sans flex">
      <aside className="w-56 bg-slate-950/80 border-r border-white/6 flex flex-col fixed inset-y-0 left-0 z-50 backdrop-blur-xl">
        <div className="h-16 flex items-center px-5 border-b border-white/6">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-teal-400/90">
              Petit Diari
            </p>
            <h1 className="text-sm font-semibold text-white tracking-tight">Command center</h1>
          </div>
        </div>

        <nav className="flex-1 py-4 px-3 space-y-4 overflow-y-auto">
          {groups.map((group) => (
            <div key={group}>
              <p className="px-2 mb-1.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-slate-600">
                {group}
              </p>
              <div className="space-y-0.5">
                {nav
                  .filter((n) => n.group === group)
                  .map(({ href, label }) => (
                    <Link
                      key={href}
                      href={href}
                      className="block px-3 py-2 rounded-xl text-[13px] font-medium text-slate-400 hover:bg-white/5 hover:text-white transition-colors"
                    >
                      {label}
                    </Link>
                  ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-white/6 space-y-2">
          <p className="text-[10px] text-slate-600 truncate px-2" title={user.email || ''}>
            {user.email}
          </p>
          <SuperadminLogout label={tCommon('logout')} />
        </div>
      </aside>

      <main className="flex-1 ml-56 min-h-screen">
        <div className="max-w-6xl mx-auto p-6 md:p-8">{children}</div>
      </main>
    </div>
  )
}
