import { Capacitor, registerPlugin } from '@capacitor/core';

interface NativeNotificationsInterface {
  requestPermission(): Promise<{ granted: boolean }>;
  show(options: { id: string; title: string; body: string }): Promise<{ shown: boolean; reason?: string }>;
}

const NativeNotifications = registerPlugin<NativeNotificationsInterface>('NativeNotifications');

let permissionRequested = false;

export async function ensureNativeNotificationPermission(): Promise<void> {
  if (!Capacitor.isNativePlatform() || permissionRequested) return;
  permissionRequested = true;
  try {
    await NativeNotifications.requestPermission();
  } catch {
    // ignore if unavailable
  }
}

export async function showNativeNotification(item: { id: string; title: string; body: string }): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await NativeNotifications.show({
      id: item.id,
      title: item.title || 'DihadiMaro',
      body: item.body || '',
    });
  } catch {
    // ignore native notification errors
  }
}
