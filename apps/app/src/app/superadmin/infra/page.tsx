import { Suspense } from 'react'
import { requireSuperadmin } from '@/lib/superadmin-auth'
import { fetchInfraSnapshot, formatBytes } from '@/lib/superadmin-infra'
import { parseSaOpsFilters } from '@/lib/superadmin-filters'
import { SaOpsFilters } from '@/components/superadmin/SaOpsFilters'
import { SaKpi, SaPageHeader, SaPanel, SaPanelHeader } from '@/components/superadmin/sa-ui'

export default async function SuperadminInfraPage({
  searchParams,
}: {
  searchParams: Promise<{ school?: string; range?: string; from?: string; to?: string }>
}) {
  await requireSuperadmin()
  const sp = await searchParams
  const filters = parseSaOpsFilters(sp, { range: '30d' })
  const snap = await fetchInfraSnapshot(filters)

  return (
    <div>
      <SaPageHeader
        eyebrow="Ops"
        title="Infraestructura"
        description="Emmagatzematge Supabase vs Cloudflare R2 (daily-photos). Filtra per escola i període (R2 per LastModified)."
      />

      <Suspense fallback={null}>
        <SaOpsFilters
          basePath="/superadmin/infra"
          schools={snap.schools}
          schoolId={filters.schoolId}
          range={filters.range}
          from={filters.from}
          to={filters.to}
          defaultRange="30d"
        />
      </Suspense>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <SaKpi
          label="R2 objectes (total)"
          value={snap.r2 ? snap.r2.objects.toLocaleString('ca-ES') : '—'}
          hint={snap.r2?.bucket || 'Sense credencials R2'}
          tone="ok"
        />
        <SaKpi
          label={`R2 al període (${filters.label})`}
          value={snap.r2 ? snap.r2.objectsInPeriod.toLocaleString('ca-ES') : '—'}
          hint={snap.r2 ? formatBytes(snap.r2.bytesInPeriod) : undefined}
          tone="ok"
        />
        <SaKpi
          label="Supabase daily-photos"
          value={
            snap.supabase.dailyPhotos.objects != null
              ? snap.supabase.dailyPhotos.objects.toLocaleString('ca-ES')
              : '—'
          }
          hint="Objectes restants (post-migració)"
          tone="warn"
        />
        <SaKpi
          label="Docs + assets"
          value={`${snap.supabase.schoolDocuments.objects ?? '—'} / ${snap.supabase.schoolAssets.objects ?? '—'}`}
          hint="school-documents / school-assets"
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <SaPanel>
          <SaPanelHeader title="Cloudflare R2" subtitle="Fotos d’agenda" />
          <div className="p-5 text-sm space-y-2 text-slate-400">
            <p>
              Bucket:{' '}
              <span className="text-slate-200 font-medium">{snap.r2?.bucket || 'no configurat'}</span>
            </p>
            <p>
              Públic:{' '}
              <span className="text-teal-300/90 break-all">{snap.r2?.publicUrl || '—'}</span>
            </p>
            <p>
              Total:{' '}
              <span className="text-white tabular-nums">
                {snap.r2
                  ? `${snap.r2.objects.toLocaleString('ca-ES')} · ${formatBytes(snap.r2.bytes)}`
                  : '—'}
              </span>
            </p>
            <p>
              Període ({filters.label}):{' '}
              <span className="text-white tabular-nums">
                {snap.r2
                  ? `${snap.r2.objectsInPeriod.toLocaleString('ca-ES')} · ${formatBytes(snap.r2.bytesInPeriod)}`
                  : '—'}
              </span>
            </p>
          </div>
        </SaPanel>

        <SaPanel>
          <SaPanelHeader title="Supabase Storage" subtitle="Quota Free ~1 GB (Usage pot trigar 1h)" />
          <div className="p-5 text-sm space-y-3 text-slate-400">
            <Row label="daily-photos" value={String(snap.supabase.dailyPhotos.objects ?? '—')} />
            <Row
              label="school-documents"
              value={String(snap.supabase.schoolDocuments.objects ?? '—')}
            />
            <Row label="school-assets" value={String(snap.supabase.schoolAssets.objects ?? '—')} />
            <p className="text-[11px] text-slate-600 pt-2">
              Actualitzat {new Date(snap.fetchedAt).toLocaleString('ca-ES')}
              {filters.schoolId ? ' · filtrat per escola' : ''}
            </p>
          </div>
        </SaPanel>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-white/5 pb-2">
      <span>{label}</span>
      <span className="text-white tabular-nums font-medium">{value}</span>
    </div>
  )
}
