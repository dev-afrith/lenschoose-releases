import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface AppVersionInfo {
  versionCode: number;
  versionName: string;
  packageName: string;
}

export interface DownloadProgressEvent {
  percent: number;
  bytesDownloaded: number;
  totalBytes: number;
}

export interface DownloadVerifyResult {
  filePath: string;
  sha256: string;
}

export interface InstallApkResult {
  started: boolean;
  needsPermission: boolean;
}

export interface UpdateMetadataPayload {
  versionCode?: number;
  versionName?: string;
  apkUrl?: string;
  sha256?: string;
  releaseNotes?: string;
}

export interface AppUpdaterPluginInterface {
  getAppVersion(): Promise<AppVersionInfo>;
  fetchUpdateMetadata(options: { url: string }): Promise<UpdateMetadataPayload>;
  downloadAndVerifyApk(options: {
    url: string;
    expectedSha256: string;
    expectedVersionCode?: number;
  }): Promise<DownloadVerifyResult>;
  installApk(options: { filePath: string }): Promise<InstallApkResult>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: DownloadProgressEvent) => void,
  ): Promise<PluginListenerHandle>;
}

export const UPDATE_METADATA_URL =
  'https://github.com/dev-afrith/lenschoose-releases/releases/latest/download/version.json';

export const MIRROR_UPDATE_METADATA_URL =
  'https://lenschoose-notifications.afrith15.workers.dev/releases/latest/download/version.json';

export const ALLOWED_APK_URL_PREFIX = 'https://github.com/dev-afrith/lenschoose-releases/';

export const MIRROR_APK_URL_PREFIX =
  'https://lenschoose-notifications.afrith15.workers.dev/releases/latest/download/';

export const AppUpdater = registerPlugin<AppUpdaterPluginInterface>('AppUpdater');

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}
