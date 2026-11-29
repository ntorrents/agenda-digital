/**
 * Limpieza SEGURA del bucket Supabase `daily-photos` (solo Storage API oficial).
 * NO usa DELETE FROM storage.objects.
 * NO toca school-documents ni school-assets.
 * NO toca R2 ni Postgres.
 *
 * Uso (apps/app):
 *   npx tsx scripts/cleanup-supabase-daily-photos.ts --dry-run --env-file=.env.prod.migration
 *   npx tsx scripts/cleanup-supabase-daily-photos.ts --env-file=.env.prod.migration --confirm-prod
 *
 * Por defecto: dry-run. Selecciona hasta 300 fotos más antiguas de ago/sep 2026
 * (nombre de fichero 2026-08-* o 2026-09-*), tras verificar backup local o HEAD R2.
 */

import { createClient } from '@supabase/supabase-js'
import { existsSync, readFileSync } from 'node:fs'
import { access } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const APP_ROOT = resolve(__dirname, '..')
const PHOTOS_BUCKET = 'daily-photos'
const BATCH_SIZE = 100
const TARGET_MONTH_PREFIXES = ['2026-08-', '2026-09-'] as const

const CONFIRM_PROD = process.argv.includes('--confirm-prod')
const DRY_RUN = process.argv.includes('--dry-run') || !CONFIRM_PROD

function argValue(name: string): string | null {
  const pref = `${name}=`
  const hit = process.argv.find((a) => a.startsWith(pref))
  return hit ? hit.slice(pref.length) : null
}

const ENV_FILE_ARG = argValue('--env-file')
const BACKUP_DIR_ARG = argValue('--backup-dir')
const MAX_DELETE = Math.max(1, parseInt(argValue('--limit') || '300', 10) || 300)

type StorageObject = {
  key: string
  size: number
  fileDate: string // YYYY-MM-DD extraído del nombre
}

function loadEnvFile(filePath: string) {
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
    process.env[key] = val
  }
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Falta ${name}`)
  return value
}

function assertServiceRoleJwt(serviceKey: string) {
  const payloadPart = serviceKey.split('.')[1]
  if (!payloadPart) throw new Error('JWT incompleto')
  const payload = JSON.parse(
    Buffer.from(payloadPart, 'base64url').toString('utf8')
  ) as { role?: string; ref?: string }
  if (payload.role !== 'service_role') {
    throw new Error(
      `SUPABASE_SERVICE_ROLE_KEY tiene role="${payload.role || '?'}". Debe ser service_role.`
    )
  }
  console.log(`JWT OK: role=service_role ref=${payload.ref || '?'}`)
}

function isStorageFolder(item: {
  name: string
  metadata?: { size?: number } | null
}): boolean {
  if (item.name === '.emptyFolderPlaceholder') return true
  if (item.metadata == null) return true
  if (typeof item.metadata.size !== 'number') return true
  return false
}

/** Extrae YYYY-MM-DD del nombre de fichero: .../2026-09-15-xxxx.jpg */
function extractFileDateFromKey(key: string): string | null {
  const base = key.split('/').pop() || ''
  const m = base.match(/^(20\d{2}-\d{2}-\d{2})-/)
  return m?.[1] ?? null
}

function matchesTargetMonths(key: string): boolean {
  const base = key.split('/').pop() || ''
  return TARGET_MONTH_PREFIXES.some((p) => base.startsWith(p))
}

async function listAllDailyPhotoObjects(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any
): Promise<StorageObject[]> {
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
    if (depth > 12) return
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
        const fileDate = extractFileDateFromKey(key)
        results.push({
          key,
          size: (item.metadata as { size?: number } | null)?.size ?? 0,
          fileDate: fileDate || '9999-99-99',
        })
      }
      if (items.length < PAGE) break
      offset += items.length
    }
  }

  const { data: buckets, error: bucketsError } = await admin.storage.listBuckets()
  if (bucketsError) throw new Error(`listBuckets: ${bucketsError.message}`)
  const ids = (buckets || []).map((b: { id: string }) => b.id)
  if (!ids.includes(PHOTOS_BUCKET)) {
    throw new Error(`Bucket "${PHOTOS_BUCKET}" no visible (buckets=[${ids.join(', ')}])`)
  }

  await walk('')
  return results
}

async function existsInLocalBackup(backupDir: string, key: string): Promise<boolean> {
  try {
    await access(join(backupDir, key))
    return true
  } catch {
    return false
  }
}

async function existsInR2Public(publicBase: string, key: string): Promise<boolean> {
  const url = `${publicBase.replace(/\/$/, '')}/${key}`
  try {
    const head = await fetch(url, { method: 'HEAD' })
    if (head.ok) return true
    const get = await fetch(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-0' },
    })
    return get.ok || get.status === 206
  } catch {
    return false
  }
}

async function assertSafeToDelete(
  obj: StorageObject,
  backupDir: string,
  publicBase: string
): Promise<'backup' | 'r2'> {
  if (await existsInLocalBackup(backupDir, obj.key)) return 'backup'
  if (await existsInR2Public(publicBase, obj.key)) return 'r2'
  throw new Error(
    `ABORT: ${obj.key} no está en backup local ni responde 200 en R2. No se borrará nada.`
  )
}

async function main() {
  if (!ENV_FILE_ARG) {
    throw new Error('Obligatorio --env-file=.env.prod.migration (no se mezcla .env.local)')
  }
  const envPath = resolve(APP_ROOT, ENV_FILE_ARG)
  loadEnvFile(envPath)

  const supabaseUrl = requireEnv('NEXT_PUBLIC_SUPABASE_URL')
  const serviceKey = requireEnv('SUPABASE_SERVICE_ROLE_KEY')
  assertServiceRoleJwt(serviceKey)
  const publicBase =
    process.env.NEXT_PUBLIC_R2_PUBLIC_URL?.trim() || 'https://media.petitdiari.com'

  const backupDir = resolve(
    APP_ROOT,
    BACKUP_DIR_ARG || '.tmp-prod-daily-photos-backup'
  )

  if (!supabaseUrl.includes('127.0.0.1') && !supabaseUrl.includes('localhost')) {
    console.log('⚠️  Objetivo PRODUCCIÓN (Supabase Storage cleanup)')
    console.log(`   Supabase: ${supabaseUrl}`)
    console.log(`   R2 public verify: ${publicBase}`)
    console.log(`   Backup local: ${backupDir}`)
    if (DRY_RUN) {
      console.log('   Modo dry-run: NO se borra nada.')
    } else if (!CONFIRM_PROD) {
      throw new Error('Falta --confirm-prod para borrar en PROD')
    } else {
      console.log('   Modo APPLY: borrará vía storage.remove() en lotes de 100.')
    }
  }

  console.log('═══════════════════════════════════════════')
  console.log(
    ` cleanup-supabase-daily-photos  ${DRY_RUN ? '(DRY-RUN)' : '(APPLY)'}`
  )
  console.log('═══════════════════════════════════════════')
  console.log(`Env: ${envPath}`)
  console.log(`Bucket: ${PHOTOS_BUCKET}`)
  console.log(`Filtro nombre: ${TARGET_MONTH_PREFIXES.join(' | ')}*`)
  console.log(`Máximo a borrar: ${MAX_DELETE}`)
  console.log('')

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  console.log('Listando daily-photos (recursivo)…')
  const all = await listAllDailyPhotoObjects(admin)
  console.log(`  Total objetos en bucket: ${all.length}`)

  const candidates = all
    .filter((o) => matchesTargetMonths(o.key))
    .sort((a, b) => {
      const d = a.fileDate.localeCompare(b.fileDate)
      if (d !== 0) return d
      return a.key.localeCompare(b.key)
    })
    .slice(0, MAX_DELETE)

  console.log(
    `  Candidatos ago/sep 2026 (top ${MAX_DELETE} más antiguos): ${candidates.length}`
  )

  if (candidates.length === 0) {
    console.log('Nada que borrar.')
    return
  }

  console.log('\nVerificando backup local o R2 (doble seguridad)…')
  const verified: { obj: StorageObject; via: 'backup' | 'r2' }[] = []
  for (let i = 0; i < candidates.length; i++) {
    const obj = candidates[i]
    const via = await assertSafeToDelete(obj, backupDir, publicBase)
    verified.push({ obj, via })
    if ((i + 1) % 50 === 0 || i + 1 === candidates.length) {
      console.log(`  … verificados ${i + 1}/${candidates.length}`)
    }
  }

  const totalBytes = verified.reduce((s, v) => s + v.obj.size, 0)
  const totalMb = totalBytes / (1024 * 1024)
  const viaBackup = verified.filter((v) => v.via === 'backup').length
  const viaR2 = verified.filter((v) => v.via === 'r2').length

  const byDay = new Map<string, number>()
  for (const { obj } of verified) {
    byDay.set(obj.fileDate, (byDay.get(obj.fileDate) || 0) + 1)
  }

  console.log('\n── Resumen selección ──')
  console.log(`  Fotos: ${verified.length}`)
  console.log(`  Tamaño: ${totalMb.toFixed(2)} MB (${totalBytes} bytes)`)
  console.log(`  Verificados: backup=${viaBackup}, r2=${viaR2}`)
  console.log('  Por día:')
  for (const [day, n] of [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    console.log(`    ${day}: ${n}`)
  }
  console.log('  Primeras 5 keys:')
  for (const { obj, via } of verified.slice(0, 5)) {
    console.log(`    - [${via}] ${obj.key} (${(obj.size / 1024).toFixed(1)} KB)`)
  }
  console.log('  Últimas 5 keys:')
  for (const { obj, via } of verified.slice(-5)) {
    console.log(`    - [${via}] ${obj.key} (${(obj.size / 1024).toFixed(1)} KB)`)
  }

  if (DRY_RUN) {
    console.log(
      `\n✅ Dry-run OK: ${verified.length} fotos listas para borrar de Supabase Storage.`
    )
    console.log('   Ejecuta con --confirm-prod (sin --dry-run implícito) tras tu OK.')
    return
  }

  console.log('\nBorrando vía storage.from(daily-photos).remove(batch)…')
  const keys = verified.map((v) => v.obj.key)
  let deleted = 0
  for (let i = 0; i < keys.length; i += BATCH_SIZE) {
    const batch = keys.slice(i, i + BATCH_SIZE)
    const { data, error } = await admin.storage.from(PHOTOS_BUCKET).remove(batch)
    if (error) {
      throw new Error(
        `remove lote ${i / BATCH_SIZE + 1} falló tras borrar ${deleted}: ${error.message}`
      )
    }
    deleted += data?.length ?? batch.length
    console.log(
      `  ✓ lote ${Math.floor(i / BATCH_SIZE) + 1}: ${batch.length} objetos (acum=${deleted})`
    )
  }

  console.log(
    `\n✅ Cleanup OK: ${deleted} objetos eliminados de Supabase Storage (${PHOTOS_BUCKET}). R2 y BBDD intactos.`
  )
}

main().catch((err) => {
  console.error('❌ Cleanup abortado:', err)
  process.exit(1)
})
