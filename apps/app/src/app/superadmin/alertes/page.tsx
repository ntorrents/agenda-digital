import { Suspense } from 'react'
import { fetchOperationalHealth } from '@/lib/superadmin-health'
import { parseSaOpsFilters, dateOnly } from '@/lib/superadmin-filters'
import { getSuperadminDb } from '@/lib/superadmin'
import { SaOpsFilters } from '@/components/superadmin/SaOpsFilters'
import { SuperadminAlertsClient } from '@/components/superadmin/SuperadminAlertsClient'
import { SaPageHeader } from '@/components/superadmin/sa-ui'

export default async function SuperadminAlertsPage({
  searchParams,
}: {
  searchParams: Promise<{ school?: string; range?: string; from?: string; to?: string }>
}) {
  const sp = await searchParams
  const filters = parseSaOpsFilters(sp, { range: '7d' })
  const admin = await getSuperadminDb()
  const { data: schools } = await admin.from('schools').select('id, name').order('name')

  const { alerts } = await fetchOperationalHealth({
    schoolId: filters.schoolId,
    sinceDate: dateOnly(filters.sinceIso),
  })

  return (
    <div className="space-y-4">
      <SaPageHeader
        eyebrow="Ops"
        title="Alertes operatives"
        description="Contractes, accés de direcció, factures vençudes i ús de l’agenda. Filtra per escola i període d’activitat."
      />

      <Suspense fallback={null}>
        <SaOpsFilters
          basePath="/superadmin/alertes"
          schools={schools || []}
          schoolId={filters.schoolId}
          range={filters.range}
          from={filters.from}
          to={filters.to}
          defaultRange="7d"
        />
      </Suspense>

      <SuperadminAlertsClient alerts={alerts} />
    </div>
  )
}
