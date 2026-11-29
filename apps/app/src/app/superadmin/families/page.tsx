import { requireSuperadmin } from '@/lib/superadmin-auth'
import { fetchFamiliesOpsDashboard } from '@/lib/superadmin-families-data'
import {
  SaBadge,
  SaKpi,
  SaPageHeader,
  SaPanel,
  SaPanelHeader,
  SaTable,
} from '@/components/superadmin/sa-ui'
import Link from 'next/link'

export default async function SuperadminFamiliesPage({
  searchParams,
}: {
  searchParams: Promise<{ school?: string }>
}) {
  await requireSuperadmin()
  const sp = await searchParams
  const schoolId = sp.school || null
  const { rows, summary, schools } = await fetchFamiliesOpsDashboard(schoolId)

  return (
    <div>
      <SaPageHeader
        eyebrow="Ops"
        title="Famílies"
        description="Activitat (7 dies), PWA, notificacions push i password pendent. Filtra per escola."
        action={
          <form method="get" className="flex gap-2">
            <select
              name="school"
              defaultValue={schoolId || ''}
              className="bg-slate-950 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-200"
            >
              <option value="">Totes les escoles</option>
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-teal-600 text-white"
            >
              Filtrar
            </button>
          </form>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
        <SaKpi label="Famílies" value={summary.total} />
        <SaKpi label="Actives 7d" value={summary.active7d} tone="ok" />
        <SaKpi label="Inactives 7d" value={summary.inactive7d} tone="warn" />
        <SaKpi label="Amb PWA" value={summary.withPwa} tone="ok" />
        <SaKpi label="Push ON" value={summary.withPush} />
      </div>

      <SaPanel>
        <SaPanelHeader title={`Llistat (${rows.length})`} subtitle="Màx. 500 registres" />
        <SaTable>
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/5">
              <th className="px-4 py-3 font-semibold">Família</th>
              <th className="px-4 py-3 font-semibold">Centre</th>
              <th className="px-4 py-3 font-semibold">PWA</th>
              <th className="px-4 py-3 font-semibold">Push</th>
              <th className="px-4 py-3 font-semibold">Login 7d</th>
              <th className="px-4 py-3 font-semibold">Pwd</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-white/5 text-xs hover:bg-white/[0.02]">
                <td className="px-4 py-3">
                  <div className="text-slate-100 font-medium">{r.fullName || '—'}</div>
                  <div className="text-slate-500 break-all">{r.email}</div>
                </td>
                <td className="px-4 py-3 text-slate-400">
                  {r.schoolId ? (
                    <Link
                      href={`/superadmin/escoles/${r.schoolId}`}
                      className="hover:text-teal-300"
                    >
                      {r.schoolName}
                    </Link>
                  ) : (
                    r.schoolName
                  )}
                </td>
                <td className="px-4 py-3">
                  {r.pwaStandalone ? (
                    <SaBadge tone="ok">App</SaBadge>
                  ) : r.openedBrowser ? (
                    <SaBadge>Navegador</SaBadge>
                  ) : (
                    <SaBadge tone="warn">—</SaBadge>
                  )}
                </td>
                <td className="px-4 py-3">
                  {r.pushEnabled ? (
                    <SaBadge tone="ok">ON</SaBadge>
                  ) : (
                    <SaBadge>OFF</SaBadge>
                  )}
                </td>
                <td className="px-4 py-3 text-slate-400 tabular-nums">
                  {r.lastLoginAt
                    ? new Date(r.lastLoginAt).toLocaleString('ca-ES', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '—'}
                </td>
                <td className="px-4 py-3">
                  {r.forcePasswordReset ? (
                    <SaBadge tone="danger">Temporal</SaBadge>
                  ) : (
                    <SaBadge tone="ok">OK</SaBadge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </SaTable>
      </SaPanel>
    </div>
  )
}
