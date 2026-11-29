/**
 * Migra EXCLUSIVAMENT el bucket Supabase `daily-photos` → Cloudflare R2 (PRE/PRO).
 *
 * No toca `school-documents` ni `school-assets`.
 * No borra nada de Supabase Storage.
 *
 * PRE (usa .env.local):
 *   npm run migrate:daily-photos:dry
 *   npm run migrate:daily-photos
 *
 * PROD (SOLO con archivo dedicado; NUNCA mezclar con .env.local):
 *   1) Copia scripts/env.prod.migration.example → .env.prod.migration y rellena secretos
 *   2) npm run migrate:daily-photos:prod:dry
 *   3) Tras revisión humana: npm run migrate:daily-photos:prod  (exige --confirm-prod)
 *
 * Passos:
 *   A) Backup local
 *   B) Pujada a R2 conservant Key + ContentType
 *   C) Update BBDD: daily_logs.photos + classroom_daily_notes.photo_urls/photo_url
 *   D) HEAD de cada URL migrada (ha de ser 200)
 */

import { createClient } from '@supabase/supabase-js'
import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, writeFile, readFile, access } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const APP_ROOT = resolve(__dirname, '..')
const PHOTOS_BUCKET = 'daily-photos'
const DRY_RUN = process.argv.includes('--dry-run')
const CONFIRM_PROD = process.argv.includes('--confirm-prod')

function argValue(name: string): string | null {
  const pref = `${name}=`
  const hit = process.argv.find((a) => a.startsWith(pref))
  return hit ? hit.slice(pref.length) : null
}

const ENV_FILE_ARG = argValue('--env-file')
const BACKUP_DIR_ARG = argValue('--backup-dir')

type StorageObject = {
  key: string
  contentType: string
  size: number | null
}

/** Carga un .env: con --env-file SOLO ese archivo (override total, sin mezclar PRE). */
function loadEnvFile(filePath: string, { override }: { override: boolean }) {
  if (!existsSync(filePath)) {
    throw new Error(`No se encuentra el archivo de entorno: ${filePath}`)
  }
  const raw = readFileSync(filePath, 'utf8')
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    if (override || !process.env[key]) {
      process.env[key] = val
    }
  }
}

function resolveBackupDir(): string {
  if (BACKUP_DIR_ARG) return resolve(APP_ROOT, BACKUP_DIR_ARG)
  const bucket = process.env.R2_BUCKET_NAME || ''
  const publicUrl = process.env.NEXT_PUBLIC_R2_PUBLIC_URL || ''
  const looksProd =
    bucket.includes('-pro') ||
    publicUrl.includes('media.petitdiari.com') ||
    (ENV_FILE_ARG || '').includes('prod')
  return resolve(
    APP_ROOT,
    looksProd ? '.tmp-prod-daily-photos-backup' : '.tmp-daily-photos-backup'
  )
}

function assertProdSafety() {
  const bucket = requireEnv('R2_BUCKET_NAME')
  const publicUrl = requireEnv('NEXT_PUBLIC_R2_PUBLIC_URL')
  const supabaseUrl = requireEnv('NEXT_PUBLIC_SUPABASE_URL')
  const looksProd =
    bucket.includes('-pro') ||
    publicUrl.includes('media.petitdiari.com') ||
    (!supabaseUrl.includes('127.0.0.1') && !supabaseUrl.includes('localhost'))

  if (!looksProd) return

  console.log('⚠️  Objetivo detectado como PRODUCCIÓN')
  console.log(`   Supabase: ${supabaseUrl}`)
  console.log(`   R2:       ${bucket}`)
  console.log(`   Público:  ${publicUrl}`)

  if (DRY_RUN) {
    console.log('   Modo dry-run: no se escribe en R2 ni en Postgres.')
    return
  }

  if (!CONFIRM_PROD) {
    throw new Error(
      'Migración PROD bloqueada: añade --confirm-prod tras revisar el dry-run (y confirmación explícita).'
    )
  }
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Falta ${name}`)
  return value
}

/** Evita el fallo silencioso de pegar la anon key en SUPABASE_SERVICE_ROLE_KEY. */
function assertServiceRoleJwt(serviceKey: string) {
  try {
    const payloadPart = serviceKey.split('.')[1]
    if (!payloadPart) throw new Error('JWT incompleto')
    const json = Buffer.from(payloadPart, 'base64url').toString('utf8')
    const payload = JSON.parse(json) as { role?: string; ref?: string }
    if (payload.role !== 'service_role') {
      throw new Error(
        `SUPABASE_SERVICE_ROLE_KEY tiene role="${payload.role || '?'}" (ref=${payload.ref || '?'}). ` +
          'Debe ser la clave service_role del Dashboard → Settings → API (NO la anon / publishable).'
      )
    }
    console.log(`JWT OK: role=service_role ref=${payload.ref || '?'}`)
  } catch (e) {
    if (e instanceof Error && e.message.includes('role=')) throw e
    throw new Error(
      `SUPABASE_SERVICE_ROLE_KEY no es un JWT service_role válido: ${
        e instanceof Error ? e.message : e
      }`
    )
  }
}

function r2PublicBase(): string {
  return requireEnv('NEXT_PUBLIC_R2_PUBLIC_URL').replace(/\/$/, '')
}

function publicUrlForKey(key: string): string {
  return `${r2PublicBase()}/${key}`
}

function supabasePublicUrl(supabaseUrl: string, key: string): string {
  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${PHOTOS_BUCKET}/${key}`
}

/** Extreu la key d'una URL pública de daily-photos (Supabase o R2). */
function extractKeyFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    const r2Base = process.env.NEXT_PUBLIC_R2_PUBLIC_URL?.replace(/\/$/, '')
    if (r2Base) {
      const r2 = new URL(r2Base)
      if (parsed.origin === r2.origin) {
        const basePath = r2.pathname.replace(/\/$/, '')
        let key = parsed.pathname
        if (basePath && key.startsWith(basePath + '/')) {
          key = key.slice(basePath.length + 1)
        } else {
          key = key.replace(/^\//, '')
        }
        return key ? decodeURIComponent(key) : null
      }
    }

    // public / sign / authenticated
    const markers = [
      `/storage/v1/object/public/${PHOTOS_BUCKET}/`,
      `/storage/v1/object/sign/${PHOTOS_BUCKET}/`,
      `/storage/v1/object/authenticated/${PHOTOS_BUCKET}/`,
    ]
    for (const marker of markers) {
      const idx = parsed.pathname.indexOf(marker)
      if (idx !== -1) {
        let key = decodeURIComponent(parsed.pathname.slice(idx + marker.length))
        // URLs firmadas a veces llevan /token al final del path — no aplica a public
        return key || null
      }
    }
    return null
  } catch {
    return null
  }
}

function isStorageFolder(item: {
  id?: string | null
  name: string
  metadata?: { size?: number } | null
}): boolean {
  if (item.name === '.emptyFolderPlaceholder') return true
  // Heurística fiable en Storage API: carpetas sin metadata.size
  if (item.metadata == null) return true
  if (typeof item.metadata.size !== 'number') return true
  return false
}

function mapUrlToR2(url: string): { changed: boolean; next: string } {
  const key = extractKeyFromUrl(url)
  if (!key) return { changed: false, next: url }
  const next = publicUrlForKey(key)
  return { changed: next !== url, next }
}

// Cliente admin sin tipado Database: el script es CLI y debe funcionar en PRE/PRO
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminClient = any

async function listAllDailyPhotoObjects(admin: AdminClient): Promise<StorageObject[]> {
  const results: StorageObject[] = []
  const PAGE = 1000

  async function listPage(prefix: string, offset: number) {
    const { data, error } = await admin.storage.from(PHOTOS_BUCKET).list(prefix, {
      limit: PAGE,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    })
    if (error) {
      throw new Error(`list(${prefix || '/'} offset=${offset}): ${error.message}`)
    }
    return data || []
  }

  async function walk(prefix: string, depth = 0) {
    if (depth > 12) {
      console.warn(`  ⚠️  profundidad >12 en ${prefix || '/'} — se omite`)
      return
    }

    let offset = 0
    for (;;) {
      const items = await listPage(prefix, offset)
      if (items.length === 0) break

      for (const item of items) {
        if (item.name === '.emptyFolderPlaceholder') continue
        const key = prefix ? `${prefix}/${item.name}` : item.name

        if (isStorageFolder(item)) {
          await walk(key, depth + 1)
          continue
        }

        results.push({
          key,
          contentType:
            (item.metadata as { mimetype?: string } | null)?.mimetype ||
            guessContentType(key) ||
            'application/octet-stream',
          size: (item.metadata as { size?: number } | null)?.size ?? null,
        })
      }

      if (items.length < PAGE) break
      offset += items.length
    }
  }

  // Sanity: el bucket debe existir (con anon a veces listBuckets=[] y list=[])
  const { data: buckets, error: bucketsError } = await admin.storage.listBuckets()
  if (bucketsError) {
    throw new Error(`listBuckets: ${bucketsError.message}`)
  }
  const bucketIds = (buckets || []).map((b: { id: string }) => b.id)
  if (!bucketIds.includes(PHOTOS_BUCKET)) {
    throw new Error(
      `Bucket "${PHOTOS_BUCKET}" no visible (buckets=[${bucketIds.join(', ') || 'ninguno'}]). ` +
        'Revisa SUPABASE_SERVICE_ROLE_KEY (debe ser service_role, no anon).'
    )
  }

  await walk('')
  const byKey = new Map(results.map((r) => [r.key, r]))
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key))
}

function guessContentType(key: string): string | null {
  const ext = key.split('.').pop()?.toLowerCase()
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'png':
      return 'image/png'
    case 'webp':
      return 'image/webp'
    case 'gif':
      return 'image/gif'
    case 'heic':
      return 'image/heic'
    default:
      return null
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function withRetries<T>(
  label: string,
  fn: () => Promise<T>,
  attempts = 5
): Promise<T> {
  let lastError: unknown
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn()
    } catch (error) {
      lastError = error
      const msg = error instanceof Error ? error.message : String(error)
      if (i === attempts) break
      const waitMs = Math.min(30_000, 1000 * 2 ** (i - 1))
      console.warn(`  ⟳ reintento ${i}/${attempts} ${label}: ${msg} (espera ${waitMs}ms)`)
      await sleep(waitMs)
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`${label}: ${String(lastError)}`)
}

async function downloadToBackup(
  admin: AdminClient,
  obj: StorageObject,
  backupDir: string
): Promise<{ path: string; skipped: boolean }> {
  const dest = join(backupDir, obj.key)
  await mkdir(dirname(dest), { recursive: true })

  try {
    await access(dest)
    return { path: dest, skipped: true }
  } catch {
    // no existeix
  }

  await withRetries(`download ${obj.key}`, async () => {
    const { data, error } = await admin.storage.from(PHOTOS_BUCKET).download(obj.key)
    if (error || !data) {
      throw new Error(error?.message || 'sense dades / fetch failed')
    }
    const buffer = Buffer.from(await data.arrayBuffer())
    await writeFile(dest, buffer)
  })

  return { path: dest, skipped: false }
}

async function r2ObjectExists(
  client: S3Client,
  bucket: string,
  key: string
): Promise<boolean> {
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    return true
  } catch {
    return false
  }
}

async function uploadBackupToR2(
  client: S3Client,
  bucket: string,
  obj: StorageObject,
  localPath: string
): Promise<{ skipped: boolean }> {
  if (await r2ObjectExists(client, bucket, obj.key)) {
    return { skipped: true }
  }

  const body = await readFile(localPath)
  await withRetries(`PutObject ${obj.key}`, async () => {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: obj.key,
        Body: body,
        ContentType: obj.contentType,
      })
    )
  })
  return { skipped: false }
}

async function headOk(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' })
    if (res.ok) return true
    // Alguns orígens R2 públics no exposen HEAD; provar GET range
    const get = await fetch(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-0' },
    })
    return get.ok || get.status === 206
  } catch {
    return false
  }
}

async function fetchAllRows(
  admin: AdminClient,
  table: string,
  columns: string,
  buildQuery?: (q: AdminClient) => AdminClient
): Promise<Record<string, unknown>[]> {
  const PAGE = 1000
  const all: Record<string, unknown>[] = []
  let from = 0
  for (;;) {
    let q = admin.from(table).select(columns)
    if (buildQuery) q = buildQuery(q)
    const { data, error } = await q.range(from, from + PAGE - 1)
    if (error) throw new Error(`${table} select: ${error.message}`)
    const rows = (data || []) as Record<string, unknown>[]
    all.push(...rows)
    if (rows.length < PAGE) break
    from += rows.length
  }
  return all
}

async function updateDatabaseUrls(admin: AdminClient) {
  let logsUpdated = 0
  let notesUpdated = 0
  let urlsRewritten = 0
  let sampleLogsPrinted = 0
  let sampleNotesPrinted = 0

  const logs = await fetchAllRows(admin, 'daily_logs', 'id, photos', (q) =>
    q.not('photos', 'is', null)
  )

  for (const log of logs) {
    const photos = ((log.photos as string[] | null) || []).filter(Boolean)
    if (photos.length === 0) continue

    if (DRY_RUN && sampleLogsPrinted < 2) {
      console.log(`  [sample] daily_logs ${log.id} URL: ${photos[0]}`)
      sampleLogsPrinted++
    }

    let changed = false
    const next = photos.map((url) => {
      const mapped = mapUrlToR2(url)
      if (mapped.changed) {
        changed = true
        urlsRewritten++
      }
      return mapped.next
    })

    if (!changed) continue

    if (DRY_RUN) {
      if (logsUpdated < 3) {
        console.log(`  [dry-run] daily_logs ${log.id}: ${photos[0]} → ${next[0]}`)
      }
      logsUpdated++
      continue
    }

    const { error } = await admin.from('daily_logs').update({ photos: next }).eq('id', log.id)
    if (error) throw new Error(`daily_logs update ${log.id}: ${error.message}`)
    logsUpdated++
  }

  const notes = await fetchAllRows(
    admin,
    'classroom_daily_notes',
    'id, photo_url, photo_urls'
  )

  for (const note of notes) {
    const photoUrls = ((note.photo_urls as string[] | null) || []).filter(Boolean)
    const photoUrl = (note.photo_url as string | null) || null
    if (photoUrls.length === 0 && !photoUrl) continue

    if (DRY_RUN && sampleNotesPrinted < 2) {
      console.log(
        `  [sample] classroom_daily_notes ${note.id} URL: ${photoUrls[0] || photoUrl}`
      )
      sampleNotesPrinted++
    }

    let changed = false
    const nextUrls = photoUrls.map((url) => {
      const mapped = mapUrlToR2(url)
      if (mapped.changed) {
        changed = true
        urlsRewritten++
      }
      return mapped.next
    })

    let nextPhotoUrl = photoUrl
    if (photoUrl) {
      const mapped = mapUrlToR2(photoUrl)
      if (mapped.changed) {
        changed = true
        urlsRewritten++
      }
      nextPhotoUrl = mapped.next
    }
    if (nextUrls.length > 0) {
      nextPhotoUrl = nextUrls[0]
    }

    if (!changed) continue

    if (DRY_RUN) {
      if (notesUpdated < 3) {
        console.log(
          `  [dry-run] classroom_daily_notes ${note.id}: ${photoUrls[0] || photoUrl} → ${
            nextUrls[0] || nextPhotoUrl
          }`
        )
      }
      notesUpdated++
      continue
    }

    const { error } = await admin
      .from('classroom_daily_notes')
      .update({
        photo_urls: nextUrls,
        photo_url: nextPhotoUrl,
      })
      .eq('id', note.id)

    if (error) throw new Error(`classroom_daily_notes update ${note.id}: ${error.message}`)
    notesUpdated++
  }

  return { logsUpdated, notesUpdated, urlsRewritten }
}

async function main() {
  // PRE: .env.local (fill). PROD: --env-file=.env.prod.migration (override total).
  if (ENV_FILE_ARG) {
    const envPath = resolve(APP_ROOT, ENV_FILE_ARG)
    loadEnvFile(envPath, { override: true })
    console.log(`Env file: ${envPath} (override, sin mezclar .env.local)`)
  } else {
    const localPath = resolve(APP_ROOT, '.env.local')
    if (!existsSync(localPath)) {
      throw new Error('Falta .env.local o pasa --env-file=.env.prod.migration')
    }
    loadEnvFile(localPath, { override: false })
    console.log(`Env file: ${localPath}`)
  }

  assertProdSafety()

  const BACKUP_DIR = resolveBackupDir()
  const supabaseUrl = requireEnv('NEXT_PUBLIC_SUPABASE_URL')
  const serviceKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY')
  assertServiceRoleJwt(serviceKey)
  const r2Endpoint = requireEnv('R2_ENDPOINT')
  const r2AccessKey = requireEnv('R2_ACCESS_KEY_ID')
  const r2Secret = requireEnv('R2_SECRET_ACCESS_KEY')
  const r2Bucket = requireEnv('R2_BUCKET_NAME')
  requireEnv('NEXT_PUBLIC_R2_PUBLIC_URL')

  console.log('═══════════════════════════════════════════')
  console.log(` migrate-daily-photos-to-r2  ${DRY_RUN ? '(DRY-RUN)' : '(APPLY)'}`)
  console.log('═══════════════════════════════════════════')
  console.log(`Supabase: ${supabaseUrl}`)
  console.log(`R2 bucket: ${r2Bucket}`)
  console.log(`R2 public: ${r2PublicBase()}`)
  console.log(`Backup:    ${BACKUP_DIR}`)
  console.log('')

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const r2 = new S3Client({
    region: 'auto',
    endpoint: r2Endpoint,
    credentials: {
      accessKeyId: r2AccessKey,
      secretAccessKey: r2Secret,
    },
  })

  // ── A) Llistar + backup ──────────────────────────────────────────
  console.log('Paso A: listar y backup local de daily-photos…')
  const objects = await listAllDailyPhotoObjects(admin)
  console.log(`  Objetos encontrados: ${objects.length}`)

  if (objects.length === 0) {
    console.log('  No hay objetos que migrar. Se actualizará BBDD por si hay URLs residuales.')
  } else {
    const schools = new Map<string, number>()
    for (const obj of objects) {
      const school = obj.key.split('/')[0] || '?'
      schools.set(school, (schools.get(school) || 0) + 1)
    }
    console.log('  Por centro:')
    for (const [school, n] of [...schools.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      console.log(`    - ${school}: ${n}`)
    }
    console.log(`  Ejemplos: ${objects[0]?.key}`)
    if (objects[1]) console.log(`            ${objects[1].key}`)
  }

  if (!DRY_RUN) {
    await mkdir(BACKUP_DIR, { recursive: true })
  }

  const localPaths = new Map<string, string>()
  let backupSkipped = 0
  let backupDownloaded = 0
  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i]
    if (DRY_RUN) {
      if (i < 5) console.log(`  [dry-run] backup → ${join(BACKUP_DIR, obj.key)}`)
      continue
    }
    const result = await downloadToBackup(admin, obj, BACKUP_DIR)
    localPaths.set(obj.key, result.path)
    if (result.skipped) backupSkipped++
    else backupDownloaded++

    const done = i + 1
    if (result.skipped) {
      if (done % 200 === 0 || done === objects.length) {
        console.log(
          `  … progreso backup ${done}/${objects.length} (nuevos=${backupDownloaded}, ya_locales=${backupSkipped})`
        )
      }
    } else {
      console.log(`  ✓ backup [${done}/${objects.length}] ${obj.key}`)
    }
  }
  if (!DRY_RUN) {
    console.log(
      `  Resumen backup: descargados=${backupDownloaded}, reanudados/skip=${backupSkipped}, total=${objects.length}`
    )
  }

  // ── B) Subir a R2 ────────────────────────────────────────────────
  console.log('\nPaso B: subir a R2 conservando Key…')
  let r2Skipped = 0
  let r2Uploaded = 0
  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i]
    if (DRY_RUN) {
      if (i < 5) console.log(`  [dry-run] PutObject ${r2Bucket}/${obj.key}`)
      continue
    }
    const localPath = localPaths.get(obj.key)
    if (!localPath) throw new Error(`Falta backup local de ${obj.key}`)
    const result = await uploadBackupToR2(r2, r2Bucket, obj, localPath)
    if (result.skipped) r2Skipped++
    else r2Uploaded++

    const done = i + 1
    if (result.skipped) {
      if (done % 200 === 0 || done === objects.length) {
        console.log(
          `  … progreso R2 ${done}/${objects.length} (nuevos=${r2Uploaded}, ya_en_r2=${r2Skipped})`
        )
      }
    } else {
      console.log(`  ✓ r2 [${done}/${objects.length}] ${obj.key}`)
    }
  }
  if (!DRY_RUN) {
    console.log(
      `  Resumen R2: subidos=${r2Uploaded}, reanudados/skip=${r2Skipped}, total=${objects.length}`
    )
  }

  // ── C) Actualizar BBDD ───────────────────────────────────────────
  console.log('\nPaso C: actualizar URLs en Postgres…')
  const db = await updateDatabaseUrls(admin)
  console.log(
    `  daily_logs actualizados: ${db.logsUpdated} | classroom_daily_notes: ${db.notesUpdated} | urls reescritas: ${db.urlsRewritten}`
  )

  // ── D) Verificar HEAD/GET ────────────────────────────────────────
  console.log('\nPaso D: verificar URLs públicas R2…')
  const failures: string[] = []
  for (const obj of objects) {
    const url = publicUrlForKey(obj.key)
    if (DRY_RUN) {
      console.log(`  [dry-run] HEAD ${url}`)
      continue
    }
    // Preferir HeadObject autenticado + HEAD público
    try {
      await r2.send(
        new HeadObjectCommand({
          Bucket: r2Bucket,
          Key: obj.key,
        })
      )
    } catch (e) {
      failures.push(`${obj.key} (HeadObject R2 falló: ${e instanceof Error ? e.message : e})`)
      continue
    }

    const ok = await headOk(url)
    if (!ok) {
      failures.push(`${obj.key} (URL pública no OK: ${url})`)
      continue
    }
    console.log(`  ✓ ${url}`)
  }

  console.log('')
  if (failures.length > 0) {
    console.error('❌ Verificación fallida:')
    for (const f of failures) console.error(`  - ${f}`)
    process.exit(1)
  }

  console.log(
    DRY_RUN
      ? `✅ Dry-run OK: ${objects.length} objetos listos para migrar. Ejecuta sin --dry-run para aplicar.`
      : `✅ Migración OK: ${objects.length} objetos en R2. Supabase Storage NO se ha borrado (backup + origen intactos).`
  )
}

main().catch((err) => {
  console.error('❌ Migración abortada:', err)
  process.exit(1)
})
