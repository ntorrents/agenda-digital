import { Suspense } from 'react'
import { requireSuperadmin } from '@/lib/superadmin-auth'
import { fetchSecurityDashboard } from '@/lib/superadmin-security-data'
import { parseSaOpsFilters } from '@/lib/superadmin-filters'
import { SaOpsFilters } from '@/components/superadmin/SaOpsFilters'
import { SecurityPanelClient } from '@/components/superadmin/SecurityPanelClient'
import { SaKpi, SaPageHeader, SaPanel, SaPanelHeader } from '@/components/superadmin/sa-ui'

export default async function SuperadminSeguretatPage({
  searchParams,
}: {
  searchParams: Promise<{ school?: string; range?: string; from?: string; to?: string }>
}) {
  await requireSuperadmin()
  const sp = await searchParams
  const filters = parseSaOpsFilters(sp, { range: '7d' })

  let data: Awaited<ReturnType<typeof fetchSecurityDashboard>> | null = null
  let loadError: string | null = null
  try {
    data = await fetchSecurityDashboard(filters)
  } catch (e) {
    loadError =
      e instanceof Error
        ? e.message
        : 'Error carregant dades. Executa scripts/2026-login-security.sql a PRE/PRO.'
  }

  return (
    <div>
      <SaPageHeader
        eyebrow="Ops"
        title="Seguretat"
        description="Atacs de login, bloquejos, accounts amb password temporal i senyals d’adopció d’accés. Sense MFA."
      />

      <Suspense fallback={null}>
        <SaOpsFilters
          basePath="/superadmin/seguretat"
          schools={data?.schools || []}
          schoolId={filters.schoolId}
          range={filters.range}
          from={filters.from}
          to={filters.to}
          defaultRange="7d"
        />
      </Suspense>

      {loadError ? (
        <SaPanel>
          <div className="p-5 text-sm text-rose-300">{loadError}</div>
        </SaPanel>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <SaKpi
              label={`Fails (${filters.label})`}
              value={data.summary.failsInPeriod}
              tone={data.summary.failsInPeriod > 30 ? 'danger' : 'warn'}
            />
            <SaKpi
              label={`Logins OK (${filters.label})`}
              value={data.summary.loginsOkInPeriod}
              tone="ok"
            />
            <SaKpi
              label="Ratio fail"
              value={`${Math.round(data.summary.failRatio * 100)}%`}
              tone={data.summary.failRatio > 0.5 ? 'danger' : 'neutral'}
            />
            <SaKpi
              label="Bloquejats"
              value={data.summary.lockedAccounts}
              hint={`${data.summary.inCooldown} en cooldown`}
              tone={data.summary.lockedAccounts > 0 ? 'danger' : 'ok'}
            />
          </div>

          <SaPanel className="mb-4">
            <SaPanelHeader title="Alertes" />
            <ul className="p-4 space-y-2">
              {data.alerts.map((a, i) => (
                <li
                  key={i}
                  className={
                    a.level === 'critical'
                      ? 'text-sm text-rose-300'
                      : a.level === 'warn'
                        ? 'text-sm text-amber-300'
                        : 'text-sm text-slate-400'
                  }
                >
                  {a.text}
                </li>
              ))}
            </ul>
          </SaPanel>

          <SecurityPanelClient
            locks={data.locks as never}
            pendingReset={data.pendingReset as never}
            suspiciousEmails={data.suspiciousEmails}
            familyFails={data.familyFails}
            topIps={data.topIps}
          />
        </>
      ) : null}
    </div>
  )
}
