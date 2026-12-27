import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from './AuthContext';
import type { NotificationRecord } from '../types/lenschoose';

export interface UserNotificationItem extends NotificationRecord {
  read: boolean;
  readAt?: unknown;
}

export interface NotificationPreferences {
  sound: boolean;
  vibration: boolean;
}

const NOTIF_PREFS_KEY = 'lenschoose_notif_prefs';

function loadNotifPrefs(): NotificationPreferences {
  try {
    const raw = window.localStorage.getItem(NOTIF_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
      return {
        sound: typeof parsed.sound === 'boolean' ? parsed.sound : true,
        vibration: typeof parsed.vibration === 'boolean' ? parsed.vibration : true,
      };
    }
  } catch {
    // Ignore storage read errors
  }
  return { sound: true, vibration: true };
}

function playNotificationChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(784, now); // G5
    osc.frequency.setValueAtTime(1046.5, now + 0.09); // C6

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 450);
  } catch {
    // Ignore autoplay/audio restrictions
  }
}

function triggerNotificationVibration() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([120, 60, 120]);
    }
  } catch {
    // Ignore unsupported vibrate calls
  }
}

interface NotificationContextValue {
  notifications: UserNotificationItem[];
  unreadCount: number;
  loading: boolean;
  selectedNotificationId: string | null;
  setSelectedNotificationId: (id: string | null) => void;
  activeBanner: UserNotificationItem | null;
  dismissBanner: () => void;
  preferences: NotificationPreferences;
  setPreferences: (next: Partial<NotificationPreferences>) => void;
  markAsRead: (notificationId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  cleanupCurrentDeviceToken: () => Promise<void>;
}

export const NotificationContext = createContext<NotificationContextValue | null>(null);

function toTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return (ts as { seconds: number }).seconds * 1000;
  }
  if (ts instanceof Date) return ts.getTime();
  return 0;
}

async function hashTokenId(token: string): Promise<string> {
  const data = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface NotificationTapTarget {
  type: 'notification' | 'feedback' | 'feedback_update' | 'app_update';
  notificationId?: string;
  feedbackId?: string;
}

export function NotificationProvider({
  children,
  onNavigateToNotifications,
}: {
  children: React.ReactNode;
  onNavigateToNotifications?: (target: NotificationTapTarget) => void;
}) {
  const { user, authReady, isActualAdmin, approvalStatus } = useAuth();
  const [rawNotifications, setRawNotifications] = useState<NotificationRecord[]>([]);
  const [receiptsMap, setReceiptsMap] = useState<Record<string, { read: boolean; readAt?: unknown }>>({});
  const [loading, setLoading] = useState(true);
  const [selectedNotificationId, setSelectedNotificationId] = useState<string | null>(null);
  const [activeBanner, setActiveBanner] = useState<UserNotificationItem | null>(null);
  const [preferences, setPreferencesState] = useState<NotificationPreferences>(loadNotifPrefs);
  const currentTokenIdRef = useRef<string | null>(null);
  const initialLoadedRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const bannerTimerRef = useRef<number | null>(null);
  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;
  const onNavRef = useRef(onNavigateToNotifications);
  onNavRef.current = onNavigateToNotifications;

  const setPreferences = useCallback((next: Partial<NotificationPreferences>) => {
    setPreferencesState((prev) => {
      const updated = { ...prev, ...next };
      try {
        window.localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(updated));
      } catch {
        // Ignore storage write errors
      }
      return updated;
    });
  }, []);

  const dismissBanner = useCallback(() => {
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
    setActiveBanner(null);
  }, []);

  const isApproved = Boolean(
    authReady && user && user.emailVerified && (isActualAdmin || approvalStatus === 'approved'),
  );

  // Listen to notifications targeted at this approved user
  useEffect(() => {
    if (!isApproved || !user) {
      setRawNotifications([]);
      setReceiptsMap({});
      setActiveBanner(null);
      initialLoadedRef.current = false;
      seenIdsRef.current.clear();
      setLoading(false);
      return;
    }

    setLoading(true);
    initialLoadedRef.current = false;
    seenIdsRef.current.clear();
    const q = query(
      collection(db, 'notifications'),
      where('recipientUids', 'array-contains', user.uid),
    );

    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const list: NotificationRecord[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title ?? ''),
            message: String(data.message ?? ''),
            senderUid: String(data.senderUid ?? ''),
            senderName: String(data.senderName ?? 'Admin'),
            senderEmail: String(data.senderEmail ?? ''),
            targetType: data.targetType === 'selected' ? 'selected' : 'all',
            recipientUids: Array.isArray(data.recipientUids) ? data.recipientUids.map(String) : [],
            recipientCount: Number(data.recipientCount ?? 0),
            type: typeof data.type === 'string' ? data.type : undefined,
            feedbackId: typeof data.feedbackId === 'string' ? data.feedbackId : undefined,
            createdAt: data.createdAt,
          };
        });
        list.sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));

        if (!initialLoadedRef.current) {
          list.forEach((n) => seenIdsRef.current.add(n.id));
          initialLoadedRef.current = true;
        } else {
          const newlyArrived = list.filter((n) => !seenIdsRef.current.has(n.id));
          list.forEach((n) => seenIdsRef.current.add(n.id));
          if (newlyArrived.length > 0) {
            const newest = newlyArrived[0];
            setActiveBanner({ ...newest, read: false });
            if (prefsRef.current.sound) {
              playNotificationChime();
            }
            if (prefsRef.current.vibration) {
              triggerNotificationVibration();
            }
            if (bannerTimerRef.current !== null) {
              window.clearTimeout(bannerTimerRef.current);
            }
            bannerTimerRef.current = window.setTimeout(() => {
              setActiveBanner(null);
              bannerTimerRef.current = null;
            }, 6500);
          }
        }

        setRawNotifications(list);
        setLoading(false);
      },
      (err) => {
        console.error('Notifications listener error:', err);
        setLoading(false);
      },
    );

    return () => unsub();
  }, [isApproved, user]);

  // Listen to the user's own read-receipt docs for each notification
  useEffect(() => {
    if (!isApproved || !user || rawNotifications.length === 0) {
      return;
    }

    const unsubs = rawNotifications.map((n) =>
      onSnapshot(
        doc(db, 'notifications', n.id, 'recipients', user.uid),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          setReceiptsMap((prev) => ({
            ...prev,
            [n.id]: {
              read: Boolean(data.read),
              readAt: data.readAt,
            },
          }));
        },
        () => {
          // Ignore individual receipt read errors
        },
      ),
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [isApproved, user, rawNotifications]);

  const saveFcmToken = useCallback(
    async (tokenValue: string) => {
      if (!user || !isApproved || !tokenValue) return;
      try {
        const tokenId = await hashTokenId(tokenValue);
        currentTokenIdRef.current = tokenId;
        await setDoc(
          doc(db, 'users', user.uid, 'fcmTokens', tokenId),
          {
            token: tokenValue,
            platform: Capacitor.getPlatform(),
            appVersionCode: __APP_BUILD__,
            appVersionName: __APP_VERSION__,
            invalid: false,
            invalidatedAt: null,
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      } catch (err) {
        console.warn('Failed to save FCM token:', err);
      }
    },
    [isApproved, user],
  );

  // Native Android FCM setup when background worker is configured
  useEffect(() => {
    const workerUrl = import.meta.env.VITE_FCM_WORKER_URL as string | undefined;
    if (!workerUrl || !isApproved || !Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
      return;
    }

    let active = true;
    const listeners: { remove: () => Promise<void> }[] = [];

    const setupPush = async () => {
      try {
        let perm = await PushNotifications.checkPermissions();
        if (perm.receive === 'prompt') {
          perm = await PushNotifications.requestPermissions();
        }
        if (!active) return;

        const regListener = await PushNotifications.addListener('registration', (token) => {
          void saveFcmToken(token.value);
        });
        listeners.push(regListener);

        const tapListener = await PushNotifications.addListener(
          'pushNotificationActionPerformed',
          (action) => {
            const data = (action.notification?.data ?? {}) as Record<string, string | undefined>;
            const notifId = data.notificationId;
            const feedbackId = data.feedbackId;
            const tapType = data.type;

            if (notifId) {
              setSelectedNotificationId(notifId);
            }
            if (tapType === 'feedback' && feedbackId) {
              onNavRef.current?.({ type: 'feedback', feedbackId, notificationId: notifId });
            } else if (tapType === 'feedback_update' && feedbackId) {
              onNavRef.current?.({ type: 'feedback_update', feedbackId, notificationId: notifId });
            } else if (tapType === 'app_update') {
              onNavRef.current?.({ type: 'app_update', notificationId: notifId });
            } else {
              onNavRef.current?.({ type: 'notification', notificationId: notifId });
            }
          },
        );
        listeners.push(tapListener);

        if (perm.receive === 'granted') {
          await PushNotifications.register();
        }
      } catch (err) {
        console.warn('PushNotifications setup error:', err);
      }
    };

    void setupPush();

    return () => {
      active = false;
      listeners.forEach((l) => {
        void l.remove();
      });
    };
  }, [isApproved, saveFcmToken]);

  const cleanupCurrentDeviceToken = useCallback(async () => {
    if (!user || !currentTokenIdRef.current) return;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'fcmTokens', currentTokenIdRef.current));
      currentTokenIdRef.current = null;
    } catch (err) {
      console.warn('Failed to remove device FCM token:', err);
    }
  }, [user]);

  const markAsRead = useCallback(
    async (notificationId: string) => {
      if (!user || !isApproved) return;
      const existing = receiptsMap[notificationId];
      if (existing?.read) return;
      await updateDoc(doc(db, 'notifications', notificationId, 'recipients', user.uid), {
        read: true,
        readAt: serverTimestamp(),
      });
    },
    [isApproved, receiptsMap, user],
  );

  const notifications = useMemo<UserNotificationItem[]>(
    () =>
      rawNotifications.map((n) => ({
        ...n,
        read: receiptsMap[n.id]?.read ?? false,
        readAt: receiptsMap[n.id]?.readAt,
      })),
    [rawNotifications, receiptsMap],
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const markAllAsRead = useCallback(async () => {
    if (!user || !isApproved) return;
    const unread = notifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    const batch = writeBatch(db);
    for (const item of unread) {
      batch.update(doc(db, 'notifications', item.id, 'recipients', user.uid), {
        read: true,
        readAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }, [isApproved, notifications, user]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        loading,
        selectedNotificationId,
        setSelectedNotificationId,
        activeBanner,
        dismissBanner,
        preferences,
        setPreferences,
        markAsRead,
        markAllAsRead,
        cleanupCurrentDeviceToken,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside NotificationProvider');
  }
  return ctx;
}
