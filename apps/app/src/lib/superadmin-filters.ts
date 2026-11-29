export type SaDateRangePreset = '7d' | '30d' | '90d' | '12m' | 'custom'

export type SaOpsFilterValues = {
  schoolId: string | null
  range: SaDateRangePreset
  from: string | null
  to: string | null
  /** Inicio inclusivo (ISO) */
  sinceIso: string
  /** Fin exclusivo (ISO), o null = ahora */
  untilIso: string | null
  label: string
}

export const SA_DATE_RANGE_OPTIONS: { value: SaDateRangePreset; label: string }[] = [
  { value: '7d', label: '7 dies' },
  { value: '30d', label: '30 dies' },
  { value: '90d', label: '90 dies' },
  { value: '12m', label: '12 mesos' },
  { value: 'custom', label: 'Personalitzat' },
]

function startOfDayLocal(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0)
}

function endExclusiveLocal(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, (m || 1) - 1, (d || 1) + 1, 0, 0, 0, 0)
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86400_000).toISOString()
}

function monthsAgoIso(months: number): string {
  const d = new Date()
  d.setMonth(d.getMonth() - months)
  return d.toISOString()
}

export function isSaDateRangePreset(value: string | null | undefined): value is SaDateRangePreset {
  return value === '7d' || value === '30d' || value === '90d' || value === '12m' || value === 'custom'
}

/** Parseja searchParams comuns de panells ops (escola + rang de dates). */
export function parseSaOpsFilters(
  params: {
    school?: string
    range?: string
    from?: string
    to?: string
  },
  defaults: { range?: SaDateRangePreset } = {}
): SaOpsFilterValues {
  const schoolId = params.school?.trim() || null
  const fallbackRange = defaults.range ?? '7d'
  const range = isSaDateRangePreset(params.range) ? params.range : fallbackRange

  const from = params.from?.trim() || null
  const to = params.to?.trim() || null

  if (range === 'custom' && from) {
    const since = startOfDayLocal(from)
    const until = to ? endExclusiveLocal(to) : null
    const label =
      to && to !== from ? `${from} → ${to}` : from
    return {
      schoolId,
      range,
      from,
      to,
      sinceIso: since.toISOString(),
      untilIso: until ? until.toISOString() : null,
      label,
    }
  }

  const preset: Exclude<SaDateRangePreset, 'custom'> =
    range === 'custom' ? fallbackRange === 'custom' ? '7d' : fallbackRange : range

  const sinceIso =
    preset === '7d'
      ? daysAgoIso(7)
      : preset === '30d'
        ? daysAgoIso(30)
        : preset === '90d'
          ? daysAgoIso(90)
          : monthsAgoIso(12)

  const label =
    SA_DATE_RANGE_OPTIONS.find((o) => o.value === preset)?.label || preset

  return {
    schoolId,
    range: preset,
    from: null,
    to: null,
    sinceIso,
    untilIso: null,
    label,
  }
}

export function dateOnly(isoOrDate: string): string {
  return isoOrDate.slice(0, 10)
}
