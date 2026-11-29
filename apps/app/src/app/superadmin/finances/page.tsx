import { Suspense } from 'react'
import { getSuperadminDb } from '@/lib/superadmin'
import { getSchoolMrr, isSchoolBillingActive } from '@/lib/superadmin-billing'
import { isErpTableMissing } from '@/lib/superadmin-commercial'
import { parseSaOpsFilters, dateOnly } from '@/lib/superadmin-filters'
import { SaOpsFilters } from '@/components/superadmin/SaOpsFilters'
import { SuperadminFinancesClient } from '@/components/superadmin/SuperadminFinancesClient'
import { SaPageHeader } from '@/components/superadmin/sa-ui'

export default async function SuperadminFinancesPage({
  searchParams,
}: {
  searchParams: Promise<{ school?: string; range?: string; from?: string; to?: string }>
}) {
  const sp = await searchParams
  const filters = parseSaOpsFilters(sp, { range: '12m' })
  const admin = await getSuperadminDb()

  const { data: schools } = await admin.from('schools').select('id, name, settings').order('name')

  let invoicesQuery = admin
    .from('school_invoices')
    .select('id, school_id, period_start, period_end, amount, status, due_date, paid_at, reference')
    .gte('period_start', dateOnly(filters.sinceIso))
    .order('period_start', { ascending: false })
    .limit(500)

  if (filters.untilIso) {
    invoicesQuery = invoicesQuery.lt('period_start', dateOnly(filters.untilIso))
  }
  if (filters.schoolId) {
    invoicesQuery = invoicesQuery.eq('school_id', filters.schoolId)
  }

  const { data: invoicesRaw, error: invError } = await invoicesQuery

  const erpTablesMissing = isErpTableMissing(invError)

  const schoolMap = new Map((schools || []).map((s) => [s.id, s.name]))
  const schoolOptions = (schools || []).map((s) => ({ id: s.id, name: s.name }))

  const invoices = (invoicesRaw || []).map((inv) => ({
    ...inv,
    school_name: schoolMap.get(inv.school_id) || inv.school_id.slice(0, 8),
    amount: Number(inv.amount),
  }))

  const schoolsForMrr = filters.schoolId
    ? (schools || []).filter((s) => s.id === filters.schoolId)
    : schools || []

  const totalMrr = schoolsForMrr.reduce((sum, s) => {
    if (!isSchoolBillingActive(s.settings)) return sum
    return sum + getSchoolMrr(s.settings)
  }, 0)

  const pendingAmount = invoices
    .filter((i) => ['pending', 'sent', 'overdue'].includes(i.status))
    .reduce((s, i) => s + i.amount, 0)

  const overdueCount = invoices.filter((i) => i.status === 'overdue').length

  const paidInPeriod = invoices
    .filter((i) => {
      if (i.status !== 'paid' || !i.paid_at) return false
      if (i.paid_at < filters.sinceIso) return false
      if (filters.untilIso && i.paid_at >= filters.untilIso) return false
      return true
    })
    .reduce((s, i) => s + i.amount, 0)

  return (
    <div className="space-y-4">
      <SaPageHeader
        eyebrow="Ops"
        title="Finances (ERP)"
        description="Factures, cobraments, exportació i generació massiva. Filtra per escola i període."
      />

      <Suspense fallback={null}>
        <SaOpsFilters
          basePath="/superadmin/finances"
          schools={schoolOptions}
          schoolId={filters.schoolId}
          range={filters.range}
          from={filters.from}
          to={filters.to}
          defaultRange="12m"
        />
      </Suspense>

      <SuperadminFinancesClient
        invoices={invoices}
        erpTablesMissing={erpTablesMissing}
        summary={{
          totalMrr,
          pendingAmount,
          overdueCount,
          paidThisMonth: paidInPeriod,
        }}
        periodLabel={filters.label}
      />
    </div>
  )
}
