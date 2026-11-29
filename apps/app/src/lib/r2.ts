import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { randomUUID } from 'node:crypto'
import { PHOTOS_BUCKET } from '@/lib/storage'

let r2Client: S3Client | null = null

function requireEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) {
    throw new Error(`Falta la variable d'entorn ${name}`)
  }
  return value
}

export function getR2PublicBaseUrl(): string {
  return requireEnv('NEXT_PUBLIC_R2_PUBLIC_URL').replace(/\/$/, '')
}

export function getR2BucketName(): string {
  return requireEnv('R2_BUCKET_NAME')
}

export function getR2Client(): S3Client {
  if (r2Client) return r2Client

  r2Client = new S3Client({
    region: 'auto',
    endpoint: requireEnv('R2_ENDPOINT'),
    credentials: {
      accessKeyId: requireEnv('R2_ACCESS_KEY_ID'),
      secretAccessKey: requireEnv('R2_SECRET_ACCESS_KEY'),
    },
  })

  return r2Client
}

/** Clave de objeto a partir de URL pública R2 o URL legacy de Supabase `daily-photos`. */
export function extractDailyPhotoKey(url: string): string | null {
  try {
    const parsed = new URL(url)
    const r2Base = process.env.NEXT_PUBLIC_R2_PUBLIC_URL?.replace(/\/$/, '')
    if (r2Base) {
      const r2Origin = new URL(r2Base)
      if (parsed.origin === r2Origin.origin) {
        const basePath = r2Origin.pathname.replace(/\/$/, '')
        let key = parsed.pathname
        if (basePath && key.startsWith(basePath + '/')) {
          key = key.slice(basePath.length + 1)
        } else {
          key = key.replace(/^\//, '')
        }
        return key ? decodeURIComponent(key) : null
      }
    }

    const marker = `/storage/v1/object/public/${PHOTOS_BUCKET}/`
    const idx = parsed.pathname.indexOf(marker)
    if (idx !== -1) {
      return decodeURIComponent(parsed.pathname.slice(idx + marker.length))
    }

    return null
  } catch {
    return null
  }
}

export function isDailyPhotoUrl(url: string): boolean {
  return extractDailyPhotoKey(url) !== null
}

export function publicUrlForDailyPhotoKey(key: string): string {
  return `${getR2PublicBaseUrl()}/${key.replace(/^\//, '')}`
}

export function buildDailyLogPhotoKey(
  schoolId: string,
  studentId: string,
  dateStr: string,
  ext: string
): string {
  const safeExt = (ext || 'webp').replace(/^\./, '').toLowerCase()
  return `${schoolId}/daily-logs/${studentId}/${dateStr}-${randomUUID()}.${safeExt}`
}

export function buildClassroomPhotoKey(
  schoolId: string,
  classroomId: string,
  dateStr: string,
  ext: string
): string {
  const safeExt = (ext || 'webp').replace(/^\./, '').toLowerCase()
  return `${schoolId}/classrooms/${classroomId}/${dateStr}-${randomUUID()}.${safeExt}`
}

export async function uploadDailyPhotoToR2(params: {
  key: string
  body: Buffer | Uint8Array | Blob
  contentType: string
}): Promise<string> {
  const client = getR2Client()
  const body =
    params.body instanceof Blob ? Buffer.from(await params.body.arrayBuffer()) : params.body

  await client.send(
    new PutObjectCommand({
      Bucket: getR2BucketName(),
      Key: params.key,
      Body: body,
      ContentType: params.contentType || 'application/octet-stream',
    })
  )

  return publicUrlForDailyPhotoKey(params.key)
}

export async function createDailyPhotoPresignedPutUrl(params: {
  key: string
  contentType: string
  expiresInSeconds?: number
}): Promise<{ uploadUrl: string; publicUrl: string; key: string }> {
  const client = getR2Client()
  const command = new PutObjectCommand({
    Bucket: getR2BucketName(),
    Key: params.key,
    ContentType: params.contentType,
  })

  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: params.expiresInSeconds ?? 60 * 5,
  })

  return {
    uploadUrl,
    publicUrl: publicUrlForDailyPhotoKey(params.key),
    key: params.key,
  }
}

/** Borra un objeto de R2 a partir de su URL pública (R2 o legacy Supabase) o clave. */
export async function deleteDailyPhotoFromR2(urlOrKey: string): Promise<boolean> {
  let key = extractDailyPhotoKey(urlOrKey)
  if (!key && !urlOrKey.includes('://')) {
    key = urlOrKey.replace(/^\//, '')
  }
  if (!key) return false

  await getR2Client().send(
    new DeleteObjectCommand({
      Bucket: getR2BucketName(),
      Key: key,
    })
  )

  return true
}
