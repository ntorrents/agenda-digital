const DEFAULT_MAX_SIDE = 1600
const DEFAULT_QUALITY = 0.8
const DEFAULT_MAX_BYTES = 750_000

type CompressOptions = {
  maxSide?: number
  quality?: number
  maxBytes?: number
}

function extensionForMime(mime: string): string {
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/jpeg') return 'jpg'
  if (mime === 'image/png') return 'png'
  return 'jpg'
}

/**
 * Redueix fotos al client abans de pujar-les (R2 / Server Actions).
 * - Màxim 1600px al costat major
 * - WebP ~0.80 (fallback JPEG si el navegador no pot)
 * - GIFs animats: sense re-codificar
 */
export async function compressImageFile(
  file: File,
  options: CompressOptions = {}
): Promise<File> {
  const maxSide = options.maxSide ?? DEFAULT_MAX_SIDE
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  let quality = options.quality ?? DEFAULT_QUALITY

  if (!file.type.startsWith('image/') || file.type === 'image/gif') {
    return file
  }

  if (typeof createImageBitmap !== 'function') {
    return file
  }

  let bitmap: ImageBitmap | null = null

  try {
    bitmap = await createImageBitmap(file)
    let { width, height } = bitmap
    const scale = Math.min(1, maxSide / Math.max(width, height))
    width = Math.max(1, Math.round(width * scale))
    height = Math.max(1, Math.round(height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file

    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    bitmap = null

    const tryMime = (mime: string, q: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, q))

    // Preferir WebP. Algunos navegadores devuelven blob.type vacío aunque el encode
    // WebP haya funcionado: solo hacemos fallback JPEG si toBlob(webp) falla de verdad.
    let mime: 'image/webp' | 'image/jpeg' = 'image/webp'
    let blob: Blob | null = await tryMime('image/webp', quality)
    if (!blob || blob.size === 0) {
      mime = 'image/jpeg'
      blob = await tryMime('image/jpeg', quality)
    }

    for (let attempt = 0; attempt < 6 && blob; attempt++) {
      if (blob.size <= maxBytes) break
      quality = Math.max(0.45, quality - 0.08)
      blob = await tryMime(mime, quality)
    }

    // Si el original ya es más pequeño, lo dejamos; pero si pedimos WebP y salió
    // WebP, lo preferimos aunque sea similar (ContentType coherente en R2).
    if (!blob) return file
    if (blob.size >= file.size && mime !== 'image/webp') {
      return file
    }
    if (blob.size >= file.size * 1.05) {
      return file
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'foto'
    return new File([blob], `${baseName}.${extensionForMime(mime)}`, {
      type: mime,
      lastModified: Date.now(),
    })
  } catch {
    if (bitmap) bitmap.close()
    return file
  }
}

/**
 * Comprime en serie (no en paralelo) para no saturar memoria/CPU
 * al seleccionar muchas fotos a la vez en el móvil.
 */
export async function compressImageFiles(files: File[]): Promise<File[]> {
  const compressed: File[] = []
  for (const file of files) {
    compressed.push(await compressImageFile(file))
  }
  return compressed
}
