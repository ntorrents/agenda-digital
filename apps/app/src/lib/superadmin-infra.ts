import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3'
import { getSuperadminDb } from '@/lib/superadmin'
import { PHOTOS_BUCKET, DOCUMENTS_BUCKET, ASSETS_BUCKET } from '@/lib/storage'
import type { SaOpsFilterValues } from '@/lib/superadmin-filters'

async function countStorageBucket(bucketId: string, schoolId?: string | null) {
  const admin = await getSuperadminDb()
  try {
    let query = admin
      .schema('storage')
      .from('objects')
      .select('id', { count: 'exact', head: true })
      .eq('bucket_id', bucketId)

    if (schoolId) {
      // Claus típiques: {schoolId}/...
      query = query.like('name', `${schoolId}/%`)
    }

    const { count, error } = await query
    if (!error && typeof count === 'number') {
      return { objects: count, bytes: null as number | null }
    }
  } catch {
    // ignore
  }
  return { objects: null as number | null, bytes: null as number | null }
}

async function sumR2Bucket(filters: {
  schoolId?: string | null
  sinceIso?: string
  untilIso?: string | null
}): Promise<{ objects: number; bytes: number; objectsInPeriod: number; bytesInPeriod: number } | null> {
  const endpoint = process.env.R2_ENDPOINT
  const accessKeyId = process.env.R2_ACCESS_KEY_ID
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY
  const bucket = process.env.R2_BUCKET_NAME
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) return null

  const client = new S3Client({
    region: 'auto',
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
  })

  const sinceMs = filters.sinceIso ? Date.parse(filters.sinceIso) : null
  const untilMs = filters.untilIso ? Date.parse(filters.untilIso) : null

  let objects = 0
  let bytes = 0
  let objectsInPeriod = 0
  let bytesInPeriod = 0
  let token: string | undefined
  do {
    const res = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: filters.schoolId ? `${filters.schoolId}/` : undefined,
        ContinuationToken: token,
        MaxKeys: 1000,
      })
    )
    for (const obj of res.Contents || []) {
      const size = obj.Size || 0
      objects += 1
      bytes += size
      const lm = obj.LastModified ? obj.LastModified.getTime() : null
      if (lm != null) {
        if (sinceMs != null && lm < sinceMs) continue
        if (untilMs != null && lm >= untilMs) continue
        objectsInPeriod += 1
        bytesInPeriod += size
      }
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined
  } while (token)

  return { objects, bytes, objectsInPeriod, bytesInPeriod }
}

export async function fetchInfraSnapshot(filters: SaOpsFilterValues) {
  const { schoolId, sinceIso, untilIso } = filters
  const [photos, docs, assets, r2, schools] = await Promise.all([
    countStorageBucket(PHOTOS_BUCKET, schoolId),
    countStorageBucket(DOCUMENTS_BUCKET, schoolId),
    countStorageBucket(ASSETS_BUCKET, schoolId),
    sumR2Bucket({ schoolId, sinceIso, untilIso }).catch(() => null),
    getSuperadminDb().then((admin) => admin.from('schools').select('id, name').order('name')),
  ])

  return {
    supabase: {
      dailyPhotos: photos,
      schoolDocuments: docs,
      schoolAssets: assets,
    },
    r2: r2
      ? {
          bucket: process.env.R2_BUCKET_NAME || null,
          publicUrl: process.env.NEXT_PUBLIC_R2_PUBLIC_URL || null,
          objects: r2.objects,
          bytes: r2.bytes,
          objectsInPeriod: r2.objectsInPeriod,
          bytesInPeriod: r2.bytesInPeriod,
          mb: r2.bytes / (1024 * 1024),
          gb: r2.bytes / (1024 * 1024 * 1024),
        }
      : null,
    schools: schools.data || [],
    fetchedAt: new Date().toISOString(),
  }
}

export function formatBytes(bytes: number | null | undefined) {
  if (bytes == null || Number.isNaN(bytes)) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}
