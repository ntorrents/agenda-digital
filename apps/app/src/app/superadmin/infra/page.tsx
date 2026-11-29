import { requireSuperadmin } from '@/lib/superadmin-auth'
import { fetchInfraSnapshot, formatBytes } from '@/lib/superadmin-infra'
import { SaKpi, SaPageHeader, SaPanel, SaPanelHeader } from '@/components/superadmin/sa-ui'

export default async function SuperadminInfraPage() {
  await requireSuperadmin()
  const snap = await fetchInfraSnapshot()

  return (
    <div>
      <SaPageHeader
        eyebrow="Ops"
        title="Infraestructura"
        description="Estat d’emmagatzematge Supabase vs Cloudflare R2 (daily-photos). school-documents i school-assets continuen a Supabase."
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <SaKpi
          label="R2 objectes"
          value={snap.r2 ? snap.r2.objects.toLocaleString('ca-ES') : '—'}
          hint={snap.r2?.bucket || 'Sense credencials R2'}
          tone="ok"
        />
        <SaKpi
          label="R2 mida"
          value={snap.r2 ? formatBytes(snap.r2.bytes) : '—'}
          hint={snap.r2?.publicUrl || undefined}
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
          <SaPanelHeader title="Cloudflare R2" subtitle="Fotos d’agenda (producción)" />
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
              Objectes / mida:{' '}
              <span className="text-white tabular-nums">
                {snap.r2
                  ? `${snap.r2.objects.toLocaleString('ca-ES')} · ${formatBytes(snap.r2.bytes)}`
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
