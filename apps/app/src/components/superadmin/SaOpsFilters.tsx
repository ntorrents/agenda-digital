'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { SA_DATE_RANGE_OPTIONS, type SaDateRangePreset } from '@/lib/superadmin-filters'
import { SaButton, SaField, SaInput, SaSelect } from './sa-ui'

type SchoolOption = { id: string; name: string }

export function SaOpsFilters({
  basePath,
  schools,
  schoolId,
  range,
  from,
  to,
  showSchool = true,
  showDate = true,
  defaultRange = '7d',
  extra,
}: {
  basePath: string
  schools?: SchoolOption[]
  schoolId?: string | null
  range: SaDateRangePreset
  from?: string | null
  to?: string | null
  showSchool?: boolean
  showDate?: boolean
  defaultRange?: SaDateRangePreset
  /** Camps amagats / params a preservar (p.ex. category als logs) */
  extra?: Record<string, string>
}) {
  const router = useRouter()
  const [selectedRange, setSelectedRange] = useState<SaDateRangePreset>(range)

  useEffect(() => {
    setSelectedRange(range)
  }, [range])

  const apply = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const params = new URLSearchParams()

    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        if (v) params.set(k, v)
      }
    }

    const school = String(fd.get('school') || '')
    const nextRange = String(fd.get('range') || defaultRange) as SaDateRangePreset
    const nextFrom = String(fd.get('from') || '')
    const nextTo = String(fd.get('to') || '')

    if (school) params.set('school', school)
    if (showDate) {
      params.set('range', nextRange)
      if (nextRange === 'custom') {
        if (nextFrom) params.set('from', nextFrom)
        if (nextTo) params.set('to', nextTo)
      }
    }

    const qs = params.toString()
    router.push(qs ? `${basePath}?${qs}` : basePath)
  }

  const clear = () => {
    const params = new URLSearchParams()
    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        if (v) params.set(k, v)
      }
    }
    const qs = params.toString()
    router.push(qs ? `${basePath}?${qs}` : basePath)
  }

  const hasFilters = !!(
    schoolId ||
    (showDate && (range !== defaultRange || range === 'custom'))
  )

  return (
    <form
      onSubmit={apply}
      className="mb-5 rounded-2xl border border-white/8 bg-slate-900/50 p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6 items-end"
    >
      {showSchool ? (
        <SaField label="Escola">
          <SaSelect name="school" defaultValue={schoolId || ''}>
            <option value="">Totes les escoles</option>
            {(schools || []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </SaSelect>
        </SaField>
      ) : null}

      {showDate ? (
        <>
          <SaField label="Període">
            <SaSelect
              name="range"
              value={selectedRange}
              onChange={(e) => setSelectedRange(e.target.value as SaDateRangePreset)}
            >
              {SA_DATE_RANGE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SaSelect>
          </SaField>
          <SaField label="Des de">
            <SaInput
              type="date"
              name="from"
              defaultValue={from || ''}
              disabled={selectedRange !== 'custom'}
            />
          </SaField>
          <SaField label="Fins a">
            <SaInput
              type="date"
              name="to"
              defaultValue={to || ''}
              disabled={selectedRange !== 'custom'}
            />
          </SaField>
        </>
      ) : null}

      <div className="flex gap-2 lg:col-span-2">
        <SaButton type="submit">Filtrar</SaButton>
        {hasFilters ? (
          <SaButton type="button" variant="ghost" onClick={clear}>
            Netejar
          </SaButton>
        ) : null}
      </div>
    </form>
  )
}
