import { requireSuperadmin } from '@/lib/superadmin-auth'
import { fetchSecurityDashboard } from '@/lib/superadmin-security-data'
import { SecurityPanelClient } from '@/components/superadmin/SecurityPanelClient'
import { SaKpi, SaPageHeader, SaPanel, SaPanelHeader } from '@/components/superadmin/sa-ui'

export default async function SuperadminSeguretatPage() {
  await requireSuperadmin()

  let data: Awaited<ReturnType<typeof fetchSecurityDashboard>> | null = null
  let loadError: string | null = null
  try {
    data = await fetchSecurityDashboard()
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

      {loadError ? (
        <SaPanel>
          <div className="p-5 text-sm text-rose-300">{loadError}</div>
        </SaPanel>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <SaKpi
              label="Fails 24h"
              value={data.summary.fails24h}
              tone={data.summary.fails24h > 30 ? 'danger' : 'warn'}
            />
            <SaKpi label="Logins OK 24h" value={data.summary.loginsOk24h} tone="ok" />
            <SaKpi
              label="Ratio fail"
              value={`${Math.round(data.summary.failRatio24h * 100)}%`}
              tone={data.summary.failRatio24h > 0.5 ? 'danger' : 'neutral'}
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
