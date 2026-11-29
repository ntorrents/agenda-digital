/**
 * Nombre histórico del bucket Supabase de fotos de agenda.
 * Las subidas nuevas van a Cloudflare R2 (`src/lib/r2.ts`);
 * este id se mantiene para políticas/migración y detección de URLs legacy.
 */
export const PHOTOS_BUCKET = 'daily-photos'

/** Bucket público Supabase para menús y documentos del centro (NO migrar a R2) */
export const DOCUMENTS_BUCKET = 'school-documents'

/** Bucket público Supabase para logos / identidad (NO migrar a R2) */
export const ASSETS_BUCKET = 'school-assets'
