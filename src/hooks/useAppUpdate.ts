import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ALLOWED_APK_URL_PREFIX,
  AppUpdater,
  isAndroidNative,
  MIRROR_APK_URL_PREFIX,
  MIRROR_UPDATE_METADATA_URL,
  UPDATE_METADATA_URL,
  type AppVersionInfo,
} from '../lib/appUpdater';

function isDnsOrNetworkError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  return (
    msg.includes('unable to resolve host') ||
    msg.includes('unknownhostexception') ||
    msg.includes('no address associated with hostname') ||
    msg.includes('failed to connect') ||
    msg.includes('timeout') ||
    msg.includes('network')
  );
}

function formatUpdateError(error: unknown, fallback: string): string {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  if (isDnsOrNetworkError(error)) {
    return 'Network or DNS error while reaching the update server. Please check your internet connection or switch DNS/Wi-Fi and retry.';
  }
  return msg || fallback;
}

export interface RemoteReleaseInfo {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  sha256: string;
  releaseNotes: string;
}

export type UpdateStage =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'ready'
  | 'needs-permission'
  | 'up-to-date'
  | 'error';

export const AUTO_DOWNLOAD_PREF_KEY = 'lenschoose_auto_download_updates';

export function getAutoDownloadPref(): boolean {
  try {
    return window.localStorage.getItem(AUTO_DOWNLOAD_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAutoDownloadPref(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTO_DOWNLOAD_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

export function useAppUpdate() {
  const [currentVersion, setCurrentVersion] = useState<AppVersionInfo | null>(null);
  const [availableRelease, setAvailableRelease] = useState<RemoteReleaseInfo | null>(null);
  const [stage, setStage] = useState<UpdateStage>('idle');
  const [progress, setProgress] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const downloadedFileRef = useRef<string | null>(null);
  const isNative = isAndroidNative();

  const loadCurrentVersion = useCallback(async (): Promise<AppVersionInfo | null> => {
    if (!isNative) return null;
    try {
      const info = await AppUpdater.getAppVersion();
      setCurrentVersion(info);
      return info;
    } catch {
      return null;
    }
  }, [isNative]);

  const checkForUpdates = useCallback(
    async (manual = false) => {
      if (!isNative) return;
      setErrorMessage(null);
      if (manual) {
        setStage('checking');
      }

      try {
        const installed = currentVersion ?? (await loadCurrentVersion());
        if (!installed) {
          if (manual) {
            setStage('error');
            setErrorMessage('Unable to read installed application version.');
          }
          return;
        }

        let data: Partial<RemoteReleaseInfo>;
        try {
          data = (await AppUpdater.fetchUpdateMetadata({
            url: `${UPDATE_METADATA_URL}?t=${Date.now()}`,
          })) as Partial<RemoteReleaseInfo>;
        } catch (primaryErr) {
          if (!isDnsOrNetworkError(primaryErr)) throw primaryErr;
          data = (await AppUpdater.fetchUpdateMetadata({
            url: `${MIRROR_UPDATE_METADATA_URL}?t=${Date.now()}`,
          })) as Partial<RemoteReleaseInfo>;
        }

        if (
          typeof data.versionCode !== 'number' ||
          typeof data.versionName !== 'string' ||
          typeof data.apkUrl !== 'string' ||
          typeof data.sha256 !== 'string' ||
          !data.apkUrl.startsWith(ALLOWED_APK_URL_PREFIX) ||
          !/^[a-fA-F0-9]{64}$/.test(data.sha256)
        ) {
          throw new Error('Invalid update metadata format.');
        }

        if (data.versionCode > installed.versionCode) {
          const release: RemoteReleaseInfo = {
            versionCode: data.versionCode,
            versionName: data.versionName,
            apkUrl: data.apkUrl,
            sha256: data.sha256,
            releaseNotes: typeof data.releaseNotes === 'string' ? data.releaseNotes : '',
          };
          setAvailableRelease(release);
          setStage('available');
          setDialogOpen(true);
          if (getAutoDownloadPref()) {
            // Trigger verified download automatically; Android installer still requires user confirmation
            window.setTimeout(() => {
              void startUpdateForRelease(release);
            }, 0);
          }
        } else {
          setAvailableRelease(null);
          if (manual) {
            setStage('up-to-date');
          } else {
            setStage('idle');
          }
        }
      } catch (error) {
        if (manual) {
          setStage('error');
          if (error instanceof DOMException && error.name === 'AbortError') {
            setErrorMessage('Update check timed out. Please check your internet connection and try again.');
          } else if (error instanceof TypeError) {
            setErrorMessage('Unable to reach the update server. Please check your internet connection and try again.');
          } else {
            setErrorMessage(
              formatUpdateError(error, 'Unable to check for updates right now.'),
            );
          }
        }
      }
    },
    [currentVersion, isNative, loadCurrentVersion],
  );

  // Silent startup check on native Android
  useEffect(() => {
    if (!isNative) return;
    void loadCurrentVersion().then(() => {
      void checkForUpdates(false);
    });
    // Run once on startup
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNative]);

  const startUpdateForRelease = useCallback(
    async (release: RemoteReleaseInfo) => {
      if (!isNative) return;
      setErrorMessage(null);
      setProgress(0);
      setStage('downloading');

      const listener = await AppUpdater.addListener('downloadProgress', (ev) => {
        if (ev.percent >= 0) {
          setProgress(ev.percent);
        }
      });

      try {
        let result;
        const attemptDownload = async (url: string) =>
          AppUpdater.downloadAndVerifyApk({
            url,
            expectedSha256: release.sha256,
            expectedVersionCode: release.versionCode,
          });

        try {
          result = await attemptDownload(release.apkUrl);
        } catch (firstErr) {
          if (!isDnsOrNetworkError(firstErr)) throw firstErr;
          await new Promise((r) => window.setTimeout(r, 1200));
          try {
            result = await attemptDownload(release.apkUrl);
          } catch (retryErr) {
            if (!isDnsOrNetworkError(retryErr)) throw retryErr;
            const fileName = release.apkUrl.split('/').pop() || '';
            if (!/^LensChoose-v[0-9.]+\.apk$/.test(fileName)) throw retryErr;
            result = await attemptDownload(`${MIRROR_APK_URL_PREFIX}${fileName}`);
          }
        }

        downloadedFileRef.current = result.filePath;
        setProgress(100);
        setStage('verifying');

        const installRes = await AppUpdater.installApk({ filePath: result.filePath });
        if (installRes.needsPermission) {
          setStage('needs-permission');
        } else {
          setStage('ready');
        }
      } catch (error) {
        setStage('error');
        setErrorMessage(
          formatUpdateError(error, 'Update download or verification failed.'),
        );
      } finally {
        await listener.remove();
      }
    },
    [isNative],
  );

  const startUpdate = useCallback(async () => {
    if (!availableRelease) return;
    await startUpdateForRelease(availableRelease);
  }, [availableRelease, startUpdateForRelease]);

  const retryInstall = useCallback(async () => {
    if (!isNative || !downloadedFileRef.current) return;
    setErrorMessage(null);
    try {
      const installRes = await AppUpdater.installApk({ filePath: downloadedFileRef.current });
      if (installRes.needsPermission) {
        setStage('needs-permission');
      } else {
        setStage('ready');
      }
    } catch (error) {
      setStage('error');
      setErrorMessage(error instanceof Error ? error.message : 'Unable to open installer.');
    }
  }, [isNative]);

  const dismissDialog = useCallback(() => {
    if (stage === 'downloading' || stage === 'verifying') return;
    setDialogOpen(false);
    if (stage === 'error' || stage === 'ready' || stage === 'needs-permission') {
      setStage(availableRelease ? 'available' : 'idle');
    }
  }, [availableRelease, stage]);

  return {
    isNative,
    currentVersion,
    availableRelease,
    stage,
    progress,
    errorMessage,
    dialogOpen,
    checkForUpdates,
    startUpdate,
    retryInstall,
    dismissDialog,
  };
}
