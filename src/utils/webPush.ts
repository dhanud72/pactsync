export interface WebPushAlertPayload {
  title: string;
  body: string;
  workspaceId: string;
  taskId?: string;
  tab: 'chat' | 'ideas' | 'board';
  tag: string;
  url: string;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const rawData =
    typeof atob === 'function'
      ? atob(base64)
      : Buffer.from(base64, 'base64').toString('binary');
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function buildWebPushPayload(params: {
  title: string;
  body: string;
  workspaceId: string;
  taskId?: string;
  tab?: 'chat' | 'ideas' | 'board';
}): WebPushAlertPayload {
  const tab = params.tab ?? (params.taskId ? 'board' : 'chat');
  return {
    title: params.title.trim() || 'PactSync Squad Alert',
    body: params.body.trim() || 'New activity in your squad!',
    workspaceId: params.workspaceId,
    taskId: params.taskId,
    tab,
    tag: `pactsync-${params.workspaceId}-${params.taskId ?? 'ping'}`,
    url: `/?ws=${encodeURIComponent(params.workspaceId)}&tab=${encodeURIComponent(tab)}`,
  };
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export async function subscribeToWebPush(params: {
  workspaceId: string;
  memberId: string;
}): Promise<{
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  endpoint: string | null;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      supported: false,
      permission: 'unsupported',
      subscribed: false,
      endpoint: null,
    };
  }

  const permission =
    Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();

  if (permission !== 'granted') {
    return {
      supported: isWebPushSupported(),
      permission,
      subscribed: false,
      endpoint: null,
    };
  }

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return {
      supported: false,
      permission,
      subscribed: false,
      endpoint: null,
    };
  }

  try {
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();

    if (!subscription) {
      const keyRes = await fetch('/api/push/vapid-public-key');
      if (!keyRes.ok) {
        return {
          supported: true,
          permission,
          subscribed: false,
          endpoint: null,
        };
      }
      const { publicKey } = (await keyRes.json()) as { publicKey: string };
      const applicationServerKey = urlBase64ToUint8Array(publicKey);
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey as unknown as BufferSource,
      });
    }

    await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: params.workspaceId,
        memberId: params.memberId,
        subscription: subscription.toJSON(),
      }),
    });

    return {
      supported: true,
      permission,
      subscribed: true,
      endpoint: subscription.endpoint,
    };
  } catch {
    return {
      supported: true,
      permission,
      subscribed: false,
      endpoint: null,
    };
  }
}

export async function unsubscribeFromWebPush(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    await fetch('/api/push/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    });
  } catch {
    // Ignore unsubscribe errors in restricted/offline states
  }
}

export async function dispatchLocalServiceWorkerNotification(
  payload: WebPushAlertPayload,
): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return false;
  }

  if ('serviceWorker' in navigator) {
    try {
      const registration = await navigator.serviceWorker.ready;
      const options: NotificationOptions & {
        actions?: Array<{ action: string; title: string }>;
        renotify?: boolean;
      } = {
        body: payload.body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: payload.tag,
        renotify: true,
        data: {
          url: payload.url,
          workspaceId: payload.workspaceId,
          taskId: payload.taskId ?? null,
          tab: payload.tab,
        },
        actions: payload.taskId
          ? [
              { action: 'start_now', title: 'Start Now' },
              { action: 'mark_done', title: 'Done (+50 XP)' },
            ]
          : [{ action: 'open_group', title: 'Open Squad' }],
      };
      await registration.showNotification(payload.title, options);
      return true;
    } catch {
      // Fallback below
    }
  }

  try {
    new Notification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      tag: payload.tag,
    });
    return true;
  } catch {
    return false;
  }
}

export async function broadcastWebPushAlert(
  payload: WebPushAlertPayload,
): Promise<void> {
  try {
    await fetch('/api/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Offline or relay unavailable; local SW notification already handles this device.
  }
}
