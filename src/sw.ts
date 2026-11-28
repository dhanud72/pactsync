import { clientsClaim } from 'workbox-core';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';

declare global {
  interface Window {
    __WB_MANIFEST?: Array<{ url: string; revision: string | null } | string>;
  }
}

interface SWNotificationAction {
  action: string;
  title: string;
}

interface SWNotificationOptions extends NotificationOptions {
  actions?: SWNotificationAction[];
  renotify?: boolean;
}

interface SWRegistration {
  showNotification: (
    title: string,
    options?: SWNotificationOptions,
  ) => Promise<void>;
}

interface SWClient {
  url: string;
  focus?: () => Promise<SWClient>;
  postMessage: (message: unknown) => void;
}

interface SWClients {
  matchAll: (options?: {
    type?: 'window' | 'worker' | 'sharedworker' | 'all';
    includeUncontrolled?: boolean;
  }) => Promise<SWClient[]>;
  openWindow?: (url: string) => Promise<SWClient | null>;
}

interface SWPushEvent extends Event {
  data?: {
    json: () => unknown;
    text: () => string;
  } | null;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWNotificationEvent extends Event {
  action: string;
  notification: Notification & {
    data?: Record<string, unknown>;
    close: () => void;
  };
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWExtendableEvent extends Event {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SWGlobalScope {
  skipWaiting: () => Promise<void>;
  registration: SWRegistration;
  clients: SWClients;
  addEventListener: (
    type: string,
    listener: (event: Event) => void,
  ) => void;
}

const sw = self as unknown as SWGlobalScope;

// Auto-activate updated service worker cleanly
sw.addEventListener('install', (event) => {
  (event as SWExtendableEvent).waitUntil(sw.skipWaiting());
});

clientsClaim();
cleanupOutdatedCaches();

const manifestEntries = self.__WB_MANIFEST ?? [];
precacheAndRoute(manifestEntries);

if (manifestEntries.length > 0) {
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL('/index.html'), {
      denylist: [/^\/api\//, /^\/ws/],
    }),
  );
}

registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  }),
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  }),
);

interface PushPayload {
  title?: string;
  body?: string;
  workspaceId?: string;
  taskId?: string;
  tab?: 'chat' | 'ideas' | 'board';
  tag?: string;
  url?: string;
}

sw.addEventListener('push', (rawEvent) => {
  const event = rawEvent as SWPushEvent;
  let data: PushPayload = {};

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        data = parsed as PushPayload;
      }
    } catch {
      const text = event.data.text();
      data = { body: text };
    }
  }

  const title = data.title || 'PactSync Squad Alert';
  const body = data.body || 'New activity in your squad!';
  const workspaceId = data.workspaceId || 'ws-startup';
  const tab = data.tab || (data.taskId ? 'board' : 'chat');
  const targetUrl =
    data.url ||
    `/?ws=${encodeURIComponent(workspaceId)}&tab=${encodeURIComponent(tab)}`;

  const actions: SWNotificationAction[] = data.taskId
    ? [
        { action: 'start_now', title: 'Start Now' },
        { action: 'mark_done', title: 'Done (+50 XP)' },
      ]
    : [{ action: 'open_group', title: 'Open Squad' }];

  event.waitUntil(
    sw.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: data.tag || `pactsync-${workspaceId}-${data.taskId ?? 'ping'}`,
      renotify: true,
      data: {
        url: targetUrl,
        workspaceId,
        taskId: data.taskId ?? null,
        tab,
      },
      actions,
    }),
  );
});

sw.addEventListener('notificationclick', (rawEvent) => {
  const event = rawEvent as SWNotificationEvent;
  event.notification.close();

  const notifData = event.notification.data ?? {};
  const workspaceId =
    typeof notifData.workspaceId === 'string'
      ? notifData.workspaceId
      : 'ws-startup';
  const taskId =
    typeof notifData.taskId === 'string' ? notifData.taskId : null;
  const tab = typeof notifData.tab === 'string' ? notifData.tab : 'chat';
  const targetUrl =
    typeof notifData.url === 'string'
      ? notifData.url
      : `/?ws=${encodeURIComponent(workspaceId)}&tab=${encodeURIComponent(tab)}`;

  event.waitUntil(
    sw.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clientList) => {
        const message = {
          type: 'PACTSYNC_NOTIF_ACTION',
          action: event.action || 'open',
          workspaceId,
          taskId,
          tab,
        };

        for (const client of clientList) {
          client.postMessage(message);
        }

        if (clientList.length > 0 && clientList[0].focus) {
          await clientList[0].focus();
          return;
        }
        if (sw.clients.openWindow) {
          await sw.clients.openWindow(targetUrl);
        }
      }),
  );
});
