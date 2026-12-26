import { auth } from './firebase';
import {
  isNativeVideoTranscoderAvailable,
  readTranscodedOutputAsBlob,
  releaseTranscodedOutput,
  transcodeVideoOnAndroid,
  uploadTranscodedVideoOnAndroid,
} from './videoTranscoder';
import type {
  BrandMediaItem,
  BrandMediaStorageProvider,
  BrandMediaType,
} from '../types/lenschoose';

export const BRAND_MEDIA_ALLOWED_IMAGE_MIMES = [
  'image/webp',
  'image/jpeg',
  'image/png',
  'image/bmp',
  'image/heic',
  'image/heif',
] as const;

export const BRAND_MEDIA_ALLOWED_VIDEO_MIMES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
] as const;

export const BRAND_MEDIA_MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MiB
export const BRAND_MEDIA_MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MiB (safe under CF Worker 100 MB body limit)

const REMOTE_ENDPOINT = (
  typeof import.meta !== 'undefined' &&
  typeof import.meta.env?.VITE_BRAND_MEDIA_ENDPOINT === 'string'
    ? import.meta.env.VITE_BRAND_MEDIA_ENDPOINT.trim().replace(/\/+$/, '')
    : ''
);

const LOCAL_IDB_NAME = 'lenschoose_brand_media_local_v1';
const LOCAL_IDB_STORE = 'blobs';

export function getActiveStorageProvider(): BrandMediaStorageProvider {
  if (REMOTE_ENDPOINT) return 'backblaze-b2';
  return 'local-test';
}

export function isRemoteStorageConfigured(): boolean {
  return Boolean(REMOTE_ENDPOINT);
}

export function formatMediaBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function deriveMediaTitleFromFilename(filename: string, fallback: string): string {
  const cleaned = filename
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const title = cleaned || fallback;
  return title.slice(0, 120);
}

/**
 * Inspects file header magic bytes so we do not trust the client MIME type alone.
 */
async function detectMagicMimeType(file: Blob): Promise<string | null> {
  try {
    const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (header.length < 4) return null;

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47
    ) {
      return 'image/png';
    }

    // JPEG: FF D8 FF
    if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
      return 'image/jpeg';
    }

    // WebP: RIFF....WEBP
    if (
      header.length >= 12 &&
      header[0] === 0x52 &&
      header[1] === 0x49 &&
      header[2] === 0x46 &&
      header[3] === 0x46 &&
      header[8] === 0x57 &&
      header[9] === 0x45 &&
      header[10] === 0x42 &&
      header[11] === 0x50
    ) {
      return 'image/webp';
    }

    // WebM / Matroska: 1A 45 DF A3
    if (
      header[0] === 0x1a &&
      header[1] === 0x45 &&
      header[2] === 0xdf &&
      header[3] === 0xa3
    ) {
      return 'video/webm';
    }

    // BMP: 42 4D ('BM')
    if (header[0] === 0x42 && header[1] === 0x4d) {
      return 'image/bmp';
    }

    // ISO BMFF (MP4 / QuickTime MOV / HEIC / HEIF): bytes 4..7 == 'ftyp'
    if (
      header.length >= 12 &&
      header[4] === 0x66 &&
      header[5] === 0x74 &&
      header[6] === 0x79 &&
      header[7] === 0x70
    ) {
      const brand = String.fromCharCode(header[8], header[9], header[10], header[11]);
      if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'hevx') {
        return 'image/heic';
      }
      if (brand === 'mif1' || brand === 'msf1' || brand === 'heif') {
        return 'image/heif';
      }
      if (brand === 'qt  ') return 'video/quicktime';
      return 'video/mp4';
    }

    return null;
  } catch {
    return null;
  }
}

export async function computeFileSha256Hex(file: Blob): Promise<string | null> {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null;
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

export async function validateMediaFile(
  file: File,
  expectedType: BrandMediaType,
): Promise<
  | { valid: true; verifiedMime: string; needsTranscode?: boolean }
  | { valid: false; error: string }
> {
  if (!file || file.size <= 0) {
    return { valid: false, error: 'Selected file is empty.' };
  }

  const maxBytes =
    expectedType === 'image' ? BRAND_MEDIA_MAX_IMAGE_BYTES : BRAND_MEDIA_MAX_VIDEO_BYTES;
  if (file.size > maxBytes) {
    return {
      valid: false,
      error: expectedType === 'video'
        ? 'Video exceeds the 50 MB limit.'
        : 'Image exceeds the 10 MB limit.',
    };
  }

  const detected = await detectMagicMimeType(file);
  if (expectedType === 'image') {
    if (!detected || !(BRAND_MEDIA_ALLOWED_IMAGE_MIMES as readonly string[]).includes(detected)) {
      return {
        valid: false,
        error: `"${file.name}" is not a supported image format.`,
      };
    }
    return { valid: true, verifiedMime: detected };
  }

  if (!detected || !(BRAND_MEDIA_ALLOWED_VIDEO_MIMES as readonly string[]).includes(detected)) {
    return {
      valid: false,
      error: 'This video format is not supported on this device.',
    };
  }

  const canAutoTranscode = isNativeVideoTranscoderAvailable();
  if (detected !== 'video/mp4') {
    if (canAutoTranscode) {
      return { valid: true, verifiedMime: detected, needsTranscode: true };
    }
    return {
      valid: false,
      error: 'This video format is not supported in this browser. Please upload from the Android app or choose a standard MP4 video.',
    };
  }
  const codecCheck = await inspectMp4Codecs(file);
  if (!codecCheck.ok) {
    if (canAutoTranscode) {
      return { valid: true, verifiedMime: detected, needsTranscode: true };
    }
    return { valid: false, error: 'This video format is not supported in this browser.' };
  }
  return { valid: true, verifiedMime: detected, needsTranscode: false };
}

/**
 * Lightweight zero-dependency ISO BMFF / MP4 FourCC scanner.
 * Rejects incompatible codecs (HEVC/H.265, VP9, AV1) instead of trusting file extension alone.
 */
async function inspectMp4Codecs(file: Blob): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    // Read up to first 2 MiB + last 2 MiB where the `moov` atom normally lives
    const chunkSize = Math.min(file.size, 2 * 1024 * 1024);
    const headBytes = new Uint8Array(await file.slice(0, chunkSize).arrayBuffer());
    const tailStart = Math.max(chunkSize, file.size - chunkSize);
    const tailBytes =
      tailStart < file.size
        ? new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer())
        : new Uint8Array(0);

    const hasTag = (bytes: Uint8Array, tag: string): boolean => {
      const a = tag.charCodeAt(0);
      const b = tag.charCodeAt(1);
      const c = tag.charCodeAt(2);
      const d = tag.charCodeAt(3);
      for (let i = 0; i <= bytes.length - 4; i++) {
        if (bytes[i] === a && bytes[i + 1] === b && bytes[i + 2] === c && bytes[i + 3] === d) {
          return true;
        }
      }
      return false;
    };

    const contains = (tag: string) => hasTag(headBytes, tag) || hasTag(tailBytes, tag);

    const hasH264 = contains('avc1') || contains('avc3');
    const hasHevc = contains('hvc1') || contains('hev1');
    const hasVp9 = contains('vp09');
    const hasAv1 = contains('av01');

    if ((hasHevc || hasVp9 || hasAv1) && !hasH264) {
      return {
        ok: false,
        error:
          'This video uses a format (HEVC/VP9/AV1) that may not play on older Android phones. Please convert it to standard MP4 (H.264 video with sound) and try again.',
      };
    }

    return { ok: true };
  } catch {
    return { ok: true };
  }
}

/**
 * Checks whether the current browser/WebView can decode and play the uploaded video
 * container/codec before storing it, preventing silent black-screen or no-audio failures.
 */
export async function probeVideoPlayability(file: Blob): Promise<{
  playable: boolean;
  hasDimensions: boolean;
  warning?: string;
}> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      const timer = window.setTimeout(() => {
        resolve({
          playable: false,
          hasDimensions: false,
          warning: 'Video metadata could not be read. Prefer MP4 (H.264 video + AAC-LC audio) for Android 8+ compatibility.',
        });
      }, 4500);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const hasDims = video.videoWidth > 0 && video.videoHeight > 0;
        resolve({
          playable: hasDims,
          hasDimensions: hasDims,
          warning: hasDims
            ? undefined
            : 'Video track could not be decoded on this device. Use MP4 (H.264 + AAC-LC).',
        });
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        resolve({
          playable: false,
          hasDimensions: false,
          warning: 'Unsupported video codec. Convert to MP4 (H.264 video + AAC-LC audio) before uploading.',
        });
      };
      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Optimizes an image to WebP (with JPEG fallback) while keeping small text &
 * technical optical diagrams sharp. Uses createImageBitmap -> FileReader data URL
 * fallback for reliable decoding on Android Capacitor WebView, and safely falls
 * back to uploading the original magic-byte-verified image if canvas decoding fails.
 */
export async function optimizeBrandImageFile(
  file: File,
  verifiedMime?: string,
): Promise<{
  blob: Blob;
  mimeType: 'image/webp' | 'image/jpeg' | 'image/png';
  width: number;
  height: number;
}> {
  const safeFallbackMime = (
    verifiedMime === 'image/webp' ||
    verifiedMime === 'image/png' ||
    verifiedMime === 'image/jpeg'
      ? verifiedMime
      : file.type === 'image/webp' || file.type === 'image/png'
        ? file.type
        : 'image/jpeg'
  ) as 'image/webp' | 'image/jpeg' | 'image/png';

  const drawFromSource = async (
    source: CanvasImageSource,
    srcWidth: number,
    srcHeight: number,
  ): Promise<{
    blob: Blob;
    mimeType: 'image/webp' | 'image/jpeg' | 'image/png';
    width: number;
    height: number;
  }> => {
    const maxEdge = 1600;
    let width = Math.max(1, srcWidth);
    let height = Math.max(1, srcHeight);
    if (width > maxEdge || height > maxEdge) {
      const ratio = Math.min(maxEdge / width, maxEdge / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: file, mimeType: safeFallbackMime, width, height };
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, width, height);

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.88),
    );
    if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
      if (
        (safeFallbackMime === 'image/webp' || safeFallbackMime === 'image/png') &&
        file.size <= webpBlob.size &&
        width === srcWidth
      ) {
        return { blob: file, mimeType: safeFallbackMime, width, height };
      }
      return { blob: webpBlob, mimeType: 'image/webp', width, height };
    }

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9),
    );
    if (jpegBlob && jpegBlob.size > 0) {
      return { blob: jpegBlob, mimeType: 'image/jpeg', width, height };
    }
    return { blob: file, mimeType: safeFallbackMime, width, height };
  };

  // Strategy 1: createImageBitmap (best compatibility with Android WebView & large files)
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        return await drawFromSource(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to FileReader data URL strategy
    }
  }

  // Strategy 2: FileReader data URL (avoids Android WebView blob: URI decode quirks)
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('FileReader failed'));
      reader.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image element decode failed'));
      el.src = dataUrl;
    });
    return await drawFromSource(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
  } catch {
    // Reject corrupted or unviewable images rather than silently uploading them
    throw new Error(
      'Unable to decode this image file. It may be corrupted or an unsupported variant. Please select a valid JPEG, PNG, or WebP image.',
    );
  }
}

export async function readVideoDimensions(
  file: Blob,
): Promise<{ width?: number; height?: number; durationSeconds?: number }> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      const timer = window.setTimeout(() => resolve({}), 4000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve({
          width: video.videoWidth || undefined,
          height: video.videoHeight || undefined,
          durationSeconds:
            Number.isFinite(video.duration) && video.duration > 0
              ? Number(video.duration.toFixed(1))
              : undefined,
        });
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        resolve({});
      };
      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function openLocalMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(LOCAL_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LOCAL_IDB_STORE)) {
        db.createObjectStore(LOCAL_IDB_STORE, { keyPath: 'path' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Unable to open local media storage.'));
  });
}

async function putLocalBlob(path: string, blob: Blob, mimeType: string): Promise<void> {
  const db = await openLocalMediaDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(LOCAL_IDB_STORE, 'readwrite');
      tx.objectStore(LOCAL_IDB_STORE).put({ path, blob, mimeType, savedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to store local media blob.'));
    });
  } finally {
    db.close();
  }
}

async function getLocalBlob(path: string): Promise<Blob | null> {
  const db = await openLocalMediaDb();
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(LOCAL_IDB_STORE, 'readonly');
      const req = tx.objectStore(LOCAL_IDB_STORE).get(path);
      req.onsuccess = () => {
        const rec = req.result as { blob?: Blob } | undefined;
        resolve(rec?.blob ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read local media blob.'));
    });
  } finally {
    db.close();
  }
}

async function deleteLocalBlob(path: string): Promise<void> {
  try {
    const db = await openLocalMediaDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(LOCAL_IDB_STORE, 'readwrite');
        tx.objectStore(LOCAL_IDB_STORE).delete(path);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to delete local media blob.'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Non-fatal cleanup error
  }
}

export interface UploadBrandMediaResult {
  storageProvider: BrandMediaStorageProvider;
  storagePath: string;
  downloadUrl?: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  durationSeconds?: number;
}

function sanitizePathSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'item';
}

function mimeToExt(mime: string): string {
  switch (mime) {
    case 'image/webp':
      return 'webp';
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'video/mp4':
      return 'mp4';
    case 'video/webm':
      return 'webm';
    case 'video/quicktime':
      return 'mov';
    default:
      return 'bin';
  }
}

export function toFriendlyMediaError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (raw) console.warn('[BrandMedia]', raw);
  const lower = raw.toLowerCase();
  if (
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('offline')
  ) {
    return 'No internet connection.';
  }
  if (lower.includes('not enough storage')) {
    return 'Not enough storage space.';
  }
  if (lower.includes('exceeds the 50 mb') || lower.includes('413')) {
    return 'Video exceeds the 50 MB limit.';
  }
  if (lower.includes('not supported on this device') || lower.includes('unsupported video')) {
    return 'This video format is not supported on this device.';
  }
  if (lower.includes('not authorized') || lower.includes('permission') || lower.includes('401') || lower.includes('403')) {
    return 'You do not have permission for this action.';
  }
  if (lower.includes('cancelled')) {
    return 'Operation cancelled.';
  }
  if (lower.includes('{') || /\b(400|404|429|500|502|503)\b/.test(lower)) {
    return fallback;
  }
  return raw || fallback;
}

function uploadBlobWithProgress(params: {
  url: string;
  idToken: string;
  brandId: string;
  mediaId: string;
  type: BrandMediaType;
  mimeType: string;
  blob: Blob;
  onProgress?: (percent: number) => void;
}): Promise<{
  storageProvider?: BrandMediaStorageProvider;
  storagePath?: string;
  downloadUrl?: string;
}> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', params.url, true);
    xhr.setRequestHeader('Authorization', `Bearer ${params.idToken}`);
    xhr.setRequestHeader('X-Brand-Id', params.brandId);
    xhr.setRequestHeader('X-Media-Id', params.mediaId);
    xhr.setRequestHeader('X-Media-Type', params.type);
    xhr.setRequestHeader('Content-Type', params.mimeType);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        params.onProgress?.(Math.max(0, Math.min(100, Math.round((ev.loaded / ev.total) * 100))));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(xhr.responseText ? JSON.parse(xhr.responseText) : {});
        } catch {
          resolve({});
        }
      } else {
        console.warn('[BrandMedia] Upload failed:', xhr.status, xhr.responseText);
        if (xhr.status === 413) {
          reject(new Error(params.type === 'video' ? 'Video exceeds the 50 MB limit.' : 'Image exceeds the 10 MB limit.'));
        } else if (xhr.status === 401 || xhr.status === 403) {
          reject(new Error('You do not have permission for this action.'));
        } else {
          reject(new Error('Upload failed. Please try again.'));
        }
      }
    };

    xhr.onerror = () => {
      reject(
        new Error(
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'No internet connection.'
            : 'Upload failed. Please try again.',
        ),
      );
    };

    xhr.onabort = () => reject(new Error('Operation cancelled.'));
    xhr.send(params.blob);
  });
}

export async function uploadBrandMediaBlob(params: {
  brandId: string;
  mediaId: string;
  type: BrandMediaType;
  file: File;
  verifiedMime: string;
  needsTranscode?: boolean;
  onProgress?: (percent: number) => void;
  onStageChange?: (stage: string) => void;
}): Promise<UploadBrandMediaResult> {
  const { brandId, mediaId, type, file, verifiedMime, needsTranscode, onProgress, onStageChange } =
    params;
  onProgress?.(5);

  let uploadBlob: Blob = file;
  let finalMime = verifiedMime;
  let width: number | undefined;
  let height: number | undefined;
  let durationSeconds: number | undefined;
  let nativeOutputToken: string | null = null;
  let nativeOutputSizeBytes = 0;

  const safeBrand = sanitizePathSegment(brandId);
  const safeMedia = sanitizePathSegment(mediaId);

  try {
    if (type === 'image') {
      onStageChange?.('Preparing…');
      const optimized = await optimizeBrandImageFile(file, verifiedMime);
      uploadBlob = optimized.blob;
      finalMime = optimized.mimeType;
      width = optimized.width > 0 ? optimized.width : undefined;
      height = optimized.height > 0 ? optimized.height : undefined;
      onProgress?.(35);
    } else if (needsTranscode && isNativeVideoTranscoderAvailable()) {
      onStageChange?.('Converting…');
      const transcoded = await transcodeVideoOnAndroid(file, (pct) => {
        onProgress?.(Math.max(5, Math.min(55, Math.round(pct * 0.55))));
      });
      nativeOutputToken = transcoded.outputToken;
      nativeOutputSizeBytes = transcoded.sizeBytes;
      finalMime = transcoded.mimeType;
      width = transcoded.width;
      height = transcoded.height;
      durationSeconds = transcoded.durationSeconds;
      onProgress?.(58);
    } else {
      onStageChange?.('Preparing…');
      const meta = await readVideoDimensions(file);
      width = meta.width;
      height = meta.height;
      durationSeconds = meta.durationSeconds;
      onProgress?.(20);
    }

    const ext = mimeToExt(finalMime);
    const storagePath = `brand-media/${safeBrand}/${type}s/${safeMedia}.${ext}`;

    onStageChange?.('Uploading…');

    if (REMOTE_ENDPOINT) {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('Sign in required.');
      }
      const idToken = await currentUser.getIdToken();

      if (nativeOutputToken) {
        const data = await uploadTranscodedVideoOnAndroid({
          outputToken: nativeOutputToken,
          uploadUrl: `${REMOTE_ENDPOINT}/media/upload`,
          idToken,
          brandId: safeBrand,
          mediaId: safeMedia,
          onProgress: (pct) => {
            onProgress?.(58 + Math.round(pct * 0.42));
          },
        });
        onProgress?.(100);
        return {
          storageProvider: (data.storageProvider as BrandMediaStorageProvider) || 'backblaze-b2',
          storagePath: data.storagePath || storagePath,
          downloadUrl: data.downloadUrl,
          mimeType: finalMime,
          sizeBytes: nativeOutputSizeBytes,
          width,
          height,
          durationSeconds,
        };
      }

      const basePct = type === 'image' ? 35 : 20;
      const data = await uploadBlobWithProgress({
        url: `${REMOTE_ENDPOINT}/media/upload`,
        idToken,
        brandId: safeBrand,
        mediaId: safeMedia,
        type,
        mimeType: finalMime,
        blob: uploadBlob,
        onProgress: (pct) => {
          onProgress?.(basePct + Math.round(pct * ((100 - basePct) / 100)));
        },
      });
      onProgress?.(100);
      return {
        storageProvider: data.storageProvider || 'backblaze-b2',
        storagePath: data.storagePath || storagePath,
        downloadUrl: data.downloadUrl,
        mimeType: finalMime,
        sizeBytes: uploadBlob.size,
        width,
        height,
        durationSeconds,
      };
    }

    // Local test adapter (IndexedDB)
    if (nativeOutputToken) {
      uploadBlob = await readTranscodedOutputAsBlob(nativeOutputToken);
    }
    await putLocalBlob(storagePath, uploadBlob, finalMime);
    onProgress?.(100);
    return {
      storageProvider: 'local-test',
      storagePath,
      mimeType: finalMime,
      sizeBytes: uploadBlob.size,
      width,
      height,
      durationSeconds,
    };
  } finally {
    if (nativeOutputToken) {
      await releaseTranscodedOutput(nativeOutputToken);
    }
  }
}

export interface ResolvedMediaSource {
  url: string;
  expiresAtMs?: number;
  fromCache?: boolean;
  revoke: () => void;
}

// Bounded session-scoped in-memory image cache (never persisted to disk or shared across accounts).
const IMAGE_CACHE_MAX_ITEMS = 20;
const IMAGE_CACHE_MAX_BYTES = 25 * 1024 * 1024; // 25 MiB cap
interface CachedImageEntry {
  key: string;
  mediaId: string;
  objectUrl: string;
  sizeBytes: number;
  lastAccess: number;
}
const imageMemoryCache = new Map<string, CachedImageEntry>();
const inFlightImageRequests = new Map<string, Promise<ResolvedMediaSource>>();
let imageMemoryCacheBytes = 0;
let imageCacheEpoch = 0;

function buildImageCacheKey(uid: string, item: BrandMediaItem): string {
  return `${uid}|${item.id}|${item.storagePath}`;
}

function evictIfNeeded(incomingBytes: number): void {
  while (
    imageMemoryCache.size > 0 &&
    (imageMemoryCache.size >= IMAGE_CACHE_MAX_ITEMS ||
      imageMemoryCacheBytes + incomingBytes > IMAGE_CACHE_MAX_BYTES)
  ) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, v] of imageMemoryCache.entries()) {
      if (v.lastAccess < oldestTime) {
        oldestTime = v.lastAccess;
        oldestKey = k;
      }
    }
    if (!oldestKey) break;
    const evicted = imageMemoryCache.get(oldestKey)!;
    imageMemoryCache.delete(oldestKey);
    imageMemoryCacheBytes = Math.max(0, imageMemoryCacheBytes - evicted.sizeBytes);
    try {
      URL.revokeObjectURL(evicted.objectUrl);
    } catch {
      // ignore
    }
  }
}

export function invalidateBrandMediaCache(mediaId?: string): void {
  if (!mediaId) {
    clearAllBrandMediaCache();
    return;
  }
  for (const [key, entry] of imageMemoryCache.entries()) {
    if (entry.mediaId === mediaId) {
      imageMemoryCache.delete(key);
      imageMemoryCacheBytes = Math.max(0, imageMemoryCacheBytes - entry.sizeBytes);
      try {
        URL.revokeObjectURL(entry.objectUrl);
      } catch {
        // ignore
      }
    }
  }
}

export function clearAllBrandMediaCache(): void {
  imageCacheEpoch += 1;
  for (const entry of imageMemoryCache.values()) {
    try {
      URL.revokeObjectURL(entry.objectUrl);
    } catch {
      // ignore
    }
  }
  imageMemoryCache.clear();
  inFlightImageRequests.clear();
  imageMemoryCacheBytes = 0;
}

/**
 * Resolves a playable/displayable URL for a BrandMediaItem.
 * For images served via Backblaze B2, caches decoded blobs strictly in session memory
 * keyed by (uid | mediaId | storagePath) so repeated opens are instant while respecting auth.
 */
export async function resolveBrandMediaSource(item: BrandMediaItem): Promise<ResolvedMediaSource> {
  if (item.storageProvider === 'local-test') {
    const blob = await getLocalBlob(item.storagePath);
    if (!blob) {
      throw new Error('Media file is stored locally on another device or was cleared.');
    }
    const objectUrl = URL.createObjectURL(blob);
    return {
      url: objectUrl,
      revoke: () => URL.revokeObjectURL(objectUrl),
    };
  }

  if (
    (item.storageProvider === 'backblaze-b2' || item.storageProvider === 'cloudflare-r2') &&
    REMOTE_ENDPOINT
  ) {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('Sign in required to access brand media.');
    }

    const cacheKey = buildImageCacheKey(currentUser.uid, item);

    // Instant session cache hit for unchanged authorized images
    if (item.type === 'image') {
      const cached = imageMemoryCache.get(cacheKey);
      if (cached) {
        cached.lastAccess = Date.now();
        return {
          url: cached.objectUrl,
          fromCache: true,
          // Keep cached objectUrl alive; evicted/cleared strictly on replace/delete/logout
          revoke: () => {},
        };
      }
      const pending = inFlightImageRequests.get(cacheKey);
      if (pending) return pending;
    }

    const startEpoch = imageCacheEpoch;
    const fetchPromise = (async (): Promise<ResolvedMediaSource> => {
      const idToken = await currentUser.getIdToken();
      const res = await fetch(
        `${REMOTE_ENDPOINT}/media/sign?mediaId=${encodeURIComponent(item.id)}`,
        {
          headers: { Authorization: `Bearer ${idToken}` },
        },
      );
      if (!res.ok) {
        throw new Error('You are not authorized to access this media or it is unavailable.');
      }
      const data = (await res.json()) as { url?: string; expiresAtMs?: number };
      if (!data.url || !data.url.startsWith('https://')) {
        throw new Error('Invalid media URL returned by server.');
      }

      if (item.type === 'image') {
        const imgRes = await fetch(data.url);
        if (!imgRes.ok) {
          throw new Error('Unable to load image. Please try again.');
        }
        const blob = await imgRes.blob();
        if (blob.size > 0 && blob.size <= IMAGE_CACHE_MAX_BYTES) {
          const objectUrl = URL.createObjectURL(blob);
          // Only populate cache if user did NOT log out / switch accounts mid-flight
          if (imageCacheEpoch === startEpoch) {
            evictIfNeeded(blob.size);
            imageMemoryCache.set(cacheKey, {
              key: cacheKey,
              mediaId: item.id,
              objectUrl,
              sizeBytes: blob.size,
              lastAccess: Date.now(),
            });
            imageMemoryCacheBytes += blob.size;
            return {
              url: objectUrl,
              expiresAtMs: typeof data.expiresAtMs === 'number' ? data.expiresAtMs : undefined,
              fromCache: false,
              revoke: () => {},
            };
          }
          // Account changed mid-flight: return non-cached URL and let caller revoke immediately
          return {
            url: objectUrl,
            expiresAtMs: typeof data.expiresAtMs === 'number' ? data.expiresAtMs : undefined,
            fromCache: false,
            revoke: () => URL.revokeObjectURL(objectUrl),
          };
        }
      }

      return {
        url: data.url,
        expiresAtMs: typeof data.expiresAtMs === 'number' ? data.expiresAtMs : undefined,
        fromCache: false,
        revoke: () => {},
      };
    })();

    if (item.type === 'image') {
      inFlightImageRequests.set(cacheKey, fetchPromise);
      fetchPromise.finally(() => {
        inFlightImageRequests.delete(cacheKey);
      });
    }

    return fetchPromise;
  }

  if (item.downloadUrl && item.downloadUrl.startsWith('https://')) {
    return { url: item.downloadUrl, revoke: () => {} };
  }

  throw new Error('Media source is not available. Configure remote storage to view this file.');
}

export async function deleteBrandMediaBlob(
  item: Pick<BrandMediaItem, 'id' | 'storageProvider' | 'storagePath'>,
): Promise<void> {
  if (item.storageProvider === 'local-test') {
    await deleteLocalBlob(item.storagePath);
    return;
  }

  if (
    (item.storageProvider === 'backblaze-b2' || item.storageProvider === 'cloudflare-r2') &&
    REMOTE_ENDPOINT
  ) {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('Sign in required.');
    }
    const idToken = await currentUser.getIdToken();
    const res = await fetch(`${REMOTE_ENDPOINT}/media/${encodeURIComponent(item.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok && res.status !== 404) {
      const errText = await res.text().catch(() => '');
      console.warn('[BrandMedia] Remote delete failed:', res.status, errText);
      throw new Error('Delete failed. Please try again.');
    }
  }
}
