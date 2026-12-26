import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface VideoTranscoderNativePlugin {
  beginInput(options: {
    fileExt?: string;
    expectedBytes?: number;
  }): Promise<{ inputToken: string }>;
  appendInputChunk(options: {
    inputToken: string;
    chunkBase64: string;
  }): Promise<void>;
  startTranscode(options: { inputToken: string }): Promise<{
    outputToken: string;
    mimeType: string;
    sizeBytes: number;
    width?: number;
    height?: number;
    durationSeconds?: number;
  }>;
  uploadOutput(options: {
    outputToken: string;
    uploadUrl: string;
    idToken: string;
    brandId: string;
    mediaId: string;
    mediaType: string;
    mimeType: string;
  }): Promise<{ responseText: string }>;
  readOutputChunk(options: {
    outputToken: string;
    offset: number;
    length?: number;
  }): Promise<{ chunkBase64: string; eof: boolean }>;
  releaseOutput(options: { outputToken: string }): Promise<void>;
  cancel(): Promise<{ cancelled: boolean }>;
  addListener(
    eventName: 'transcodeProgress' | 'uploadProgress',
    listenerFunc: (data: { progress: number }) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeVideoTranscoder = registerPlugin<VideoTranscoderNativePlugin>('VideoTranscoder');

export function isNativeVideoTranscoderAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

const CHUNK_BYTES = 512 * 1024; // 512 KiB slices keep JS/Java memory tiny

function uint8ToBase64(bytes: Uint8Array): string {
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export interface NativeTranscodeResult {
  outputToken: string;
  mimeType: 'video/mp4';
  sizeBytes: number;
  width?: number;
  height?: number;
  durationSeconds?: number;
}

/**
 * Streams a video file in 512 KiB slices to native cache and transcodes it to MP4 (H.264 + AAC-LC)
 * via AndroidX Media3 Transformer without holding the whole video as Base64 in memory.
 */
export async function transcodeVideoOnAndroid(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<NativeTranscodeResult> {
  if (!isNativeVideoTranscoderAvailable()) {
    throw new Error('This video format is not supported on this browser.');
  }

  let listener: PluginListenerHandle | null = null;
  try {
    if (onProgress) {
      listener = await NativeVideoTranscoder.addListener('transcodeProgress', (ev) => {
        if (typeof ev?.progress === 'number' && Number.isFinite(ev.progress)) {
          onProgress(Math.max(0, Math.min(100, Math.round(ev.progress))));
        }
      });
    }

    const extMatch = /\.([a-zA-Z0-9]{1,8})$/.exec(file.name);
    const fileExt = extMatch ? extMatch[1].toLowerCase() : 'mp4';

    const { inputToken } = await NativeVideoTranscoder.beginInput({
      fileExt,
      expectedBytes: file.size,
    });

    for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
      const slice = await file.slice(offset, Math.min(file.size, offset + CHUNK_BYTES)).arrayBuffer();
      const chunkBase64 = uint8ToBase64(new Uint8Array(slice));
      await NativeVideoTranscoder.appendInputChunk({ inputToken, chunkBase64 });
    }

    const result = await NativeVideoTranscoder.startTranscode({ inputToken });
    return {
      outputToken: result.outputToken,
      mimeType: 'video/mp4',
      sizeBytes: result.sizeBytes,
      width: result.width,
      height: result.height,
      durationSeconds: result.durationSeconds,
    };
  } finally {
    if (listener) {
      await listener.remove().catch(() => {});
    }
  }
}

export async function uploadTranscodedVideoOnAndroid(params: {
  outputToken: string;
  uploadUrl: string;
  idToken: string;
  brandId: string;
  mediaId: string;
  onProgress?: (percent: number) => void;
}): Promise<{
  storageProvider?: string;
  storagePath?: string;
  downloadUrl?: string;
}> {
  let listener: PluginListenerHandle | null = null;
  try {
    if (params.onProgress) {
      listener = await NativeVideoTranscoder.addListener('uploadProgress', (ev) => {
        if (typeof ev?.progress === 'number' && Number.isFinite(ev.progress)) {
          params.onProgress?.(Math.max(0, Math.min(100, Math.round(ev.progress))));
        }
      });
    }

    const { responseText } = await NativeVideoTranscoder.uploadOutput({
      outputToken: params.outputToken,
      uploadUrl: params.uploadUrl,
      idToken: params.idToken,
      brandId: params.brandId,
      mediaId: params.mediaId,
      mediaType: 'video',
      mimeType: 'video/mp4',
    });

    return responseText ? (JSON.parse(responseText) as {
      storageProvider?: string;
      storagePath?: string;
      downloadUrl?: string;
    }) : {};
  } finally {
    if (listener) {
      await listener.remove().catch(() => {});
    }
  }
}

export async function readTranscodedOutputAsBlob(outputToken: string): Promise<Blob> {
  const parts: BlobPart[] = [];
  let offset = 0;
  for (;;) {
    const { chunkBase64, eof } = await NativeVideoTranscoder.readOutputChunk({
      outputToken,
      offset,
      length: CHUNK_BYTES,
    });
    if (chunkBase64) {
      const bytes = base64ToUint8(chunkBase64);
      parts.push(new Uint8Array(bytes.buffer.slice(0)) as unknown as BlobPart);
      offset += bytes.byteLength;
    }
    if (eof || !chunkBase64) break;
  }
  return new Blob(parts, { type: 'video/mp4' });
}

export async function releaseTranscodedOutput(outputToken: string): Promise<void> {
  if (!isNativeVideoTranscoderAvailable() || !outputToken) return;
  await NativeVideoTranscoder.releaseOutput({ outputToken }).catch(() => {});
}

export async function cancelAndroidVideoTranscode(): Promise<void> {
  if (!isNativeVideoTranscoderAvailable()) return;
  await NativeVideoTranscoder.cancel().catch(() => {});
}
