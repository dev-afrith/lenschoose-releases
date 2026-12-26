import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface VideoTranscoderNativePlugin {
  transcodeToMp4H264(options: {
    base64Data: string;
    fileExt?: string;
  }): Promise<{ base64Data: string; mimeType: string; sizeBytes: number }>;
  cancel(): Promise<{ cancelled: boolean }>;
  addListener(
    eventName: 'transcodeProgress',
    listenerFunc: (data: { progress: number }) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeVideoTranscoder = registerPlugin<VideoTranscoderNativePlugin>('VideoTranscoder');

export function isNativeVideoTranscoderAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

/**
 * Transcodes an incompatible video (HEVC/VP9/AV1/MOV/MKV/WebM) to MP4 (H.264 + AAC-LC)
 * natively on Android using hardware-accelerated Media3 Transformer.
 */
export async function transcodeVideoOnAndroid(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ blob: Blob; mimeType: 'video/mp4'; sizeBytes: number }> {
  if (!isNativeVideoTranscoderAvailable()) {
    throw new Error(
      'Automatic video conversion is available in the Android app. On desktop web, please upload an MP4 (H.264 + AAC) video.',
    );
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
    const base64Data = arrayBufferToBase64(await file.arrayBuffer());

    const result = await NativeVideoTranscoder.transcodeToMp4H264({ base64Data, fileExt });
    const blob = base64ToBlob(result.base64Data, 'video/mp4');
    return {
      blob,
      mimeType: 'video/mp4',
      sizeBytes: blob.size,
    };
  } finally {
    if (listener) {
      await listener.remove().catch(() => {});
    }
  }
}

export async function cancelAndroidVideoTranscode(): Promise<void> {
  if (!isNativeVideoTranscoderAvailable()) return;
  await NativeVideoTranscoder.cancel().catch(() => {});
}
