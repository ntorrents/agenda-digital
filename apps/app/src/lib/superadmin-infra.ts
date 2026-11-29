import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3'
import { getSuperadminDb } from '@/lib/superadmin'
import { PHOTOS_BUCKET, DOCUMENTS_BUCKET, ASSETS_BUCKET } from '@/lib/storage'

async function countStorageBucket(bucketId: string) {
  const admin = await getSuperadminDb()
  // storage.objects via schema API may fail; fallback list via storage API sample counts
  try {
    const { count, error } = await admin
      .schema('storage')
      .from('objects')
      .select('id', { count: 'exact', head: true })
      .eq('bucket_id', bucketId)
    if (!error && typeof count === 'number') {
      return { objects: count, bytes: null as number | null }
    }
  } catch {
    // ignore
  }
  return { objects: null as number | null, bytes: null as number | null }
}

async function sumR2Bucket(): Promise<{ objects: number; bytes: number } | null> {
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

  let objects = 0
  let bytes = 0
  let token: string | undefined
  do {
    const res = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        ContinuationToken: token,
        MaxKeys: 1000,
      })
    )
    for (const obj of res.Contents || []) {
      objects += 1
      bytes += obj.Size || 0
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined
  } while (token)

  return { objects, bytes }
}

export async function fetchInfraSnapshot() {
  const [photos, docs, assets, r2] = await Promise.all([
    countStorageBucket(PHOTOS_BUCKET),
    countStorageBucket(DOCUMENTS_BUCKET),
    countStorageBucket(ASSETS_BUCKET),
    sumR2Bucket().catch(() => null),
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
          mb: r2.bytes / (1024 * 1024),
          gb: r2.bytes / (1024 * 1024 * 1024),
        }
      : null,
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
