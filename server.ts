import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { PushSubscription } from 'web-push';
import { WebSocket, WebSocketServer } from 'ws';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof import('web-push');

interface RoomPeerMeta {
  workspaceId: string;
  deviceId: string;
  memberId: string;
  displayName: string;
}

interface RelayEnvelope {
  kind: 'sync_event' | 'typing' | 'presence_ping';
  workspaceId: string;
  senderDeviceId: string;
  senderMemberId?: string;
  displayName?: string;
  isTyping?: boolean;
  event?: Record<string, unknown>;
}

interface PushSubscriptionRecord {
  workspaceId: string;
  memberId: string;
  subscription: PushSubscription;
  createdAtMs: number;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function resolveVapidKeys(): {
  publicKey: string;
  privateKey: string;
  subject: string;
  ephemeral: boolean;
} {
  const envPub = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:alerts@pactsync.local';

  if (envPub && envPriv) {
    return {
      publicKey: envPub,
      privateKey: envPriv,
      subject,
      ephemeral: false,
    };
  }

  const generated = webpush.generateVAPIDKeys();
  return {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject,
    ephemeral: true,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));
  const server = http.createServer(app);

  const vapid = resolveVapidKeys();
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  // Ephemeral in-memory room & push registries: zero cloud DB, zero persisted boards/tasks.
  const rooms = new Map<string, Set<WebSocket>>();
  const peerMeta = new WeakMap<WebSocket, RoomPeerMeta>();
  const pushSubscriptions = new Map<string, PushSubscriptionRecord>();

  const broadcastPresence = (workspaceId: string) => {
    const sockets = rooms.get(workspaceId);
    if (!sockets) return;

    const peers: Array<{ deviceId: string; memberId: string; displayName: string }> = [];
    for (const sock of sockets) {
      if (sock.readyState !== WebSocket.OPEN) continue;
      const meta = peerMeta.get(sock);
      if (meta) {
        peers.push({
          deviceId: meta.deviceId,
          memberId: meta.memberId,
          displayName: meta.displayName,
        });
      }
    }

    const frame = JSON.stringify({
      kind: 'presence_state',
      workspaceId,
      peers,
    });

    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(frame);
      }
    }
  };

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      if (reqUrl.pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, req) => {
    const reqUrl = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
    const workspaceId = reqUrl.searchParams.get('workspaceId') || 'ws-startup';
    const deviceId = reqUrl.searchParams.get('deviceId') || `web-${Date.now()}`;
    const memberId = reqUrl.searchParams.get('memberId') || 'mem-guest';
    const displayName = reqUrl.searchParams.get('displayName') || 'Teammate';

    peerMeta.set(ws, { workspaceId, deviceId, memberId, displayName });
    let room = rooms.get(workspaceId);
    if (!room) {
      room = new Set<WebSocket>();
      rooms.set(workspaceId, room);
    }
    room.add(ws);
    broadcastPresence(workspaceId);

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(String(raw)) as RelayEnvelope;
        if (!parsed || typeof parsed !== 'object') return;

        const targetWorkspaceId = parsed.workspaceId || workspaceId;
        if (targetWorkspaceId !== workspaceId) {
          const oldRoom = rooms.get(workspaceId);
          oldRoom?.delete(ws);
        }

        const sockets = rooms.get(targetWorkspaceId);
        if (!sockets) return;

        const out = JSON.stringify(parsed);
        for (const peerSock of sockets) {
          if (peerSock !== ws && peerSock.readyState === WebSocket.OPEN) {
            peerSock.send(out);
          }
        }
      } catch {
        // Ignore malformed packets on ephemeral relay.
      }
    });

    ws.on('close', () => {
      const currentRoom = rooms.get(workspaceId);
      if (currentRoom) {
        currentRoom.delete(ws);
        if (currentRoom.size === 0) {
          rooms.delete(workspaceId);
        } else {
          broadcastPresence(workspaceId);
        }
      }
    });
  });

  app.get('/api/health', (_req, res) => {
    let activeConnections = 0;
    for (const set of rooms.values()) {
      activeConnections += set.size;
    }
    res.json({
      ok: true,
      mode: 'ephemeral-relay',
      activeRooms: rooms.size,
      activeConnections,
      activePushSubscribers: pushSubscriptions.size,
      pushEphemeralVapid: vapid.ephemeral,
    });
  });

  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.json({
      publicKey: vapid.publicKey,
      ephemeral: vapid.ephemeral,
    });
  });

  app.post('/api/push/subscribe', (req, res) => {
    const body = req.body as {
      workspaceId?: unknown;
      memberId?: unknown;
      subscription?: PushSubscription;
    };
    const sub = body?.subscription;
    if (
      !sub ||
      typeof sub.endpoint !== 'string' ||
      !sub.endpoint.startsWith('https://') && !sub.endpoint.startsWith('http://') ||
      !sub.keys?.p256dh ||
      !sub.keys?.auth
    ) {
      res.status(400).json({ ok: false, error: 'Invalid PushSubscription payload' });
      return;
    }

    const workspaceId =
      typeof body.workspaceId === 'string' && body.workspaceId.trim()
        ? body.workspaceId.trim()
        : 'ws-startup';
    const memberId =
      typeof body.memberId === 'string' && body.memberId.trim()
        ? body.memberId.trim()
        : 'mem-guest';

    pushSubscriptions.set(sub.endpoint, {
      workspaceId,
      memberId,
      subscription: sub,
      createdAtMs: Date.now(),
    });

    res.json({
      ok: true,
      subscribedCount: pushSubscriptions.size,
    });
  });

  app.post('/api/push/unsubscribe', (req, res) => {
    const endpoint = (req.body as { endpoint?: unknown })?.endpoint;
    if (typeof endpoint === 'string' && endpoint) {
      pushSubscriptions.delete(endpoint);
    }
    res.json({
      ok: true,
      subscribedCount: pushSubscriptions.size,
    });
  });

  app.post('/api/push/send', async (req, res) => {
    const body = req.body as {
      workspaceId?: unknown;
      excludeEndpoint?: unknown;
      title?: unknown;
      body?: unknown;
      taskId?: unknown;
      tab?: unknown;
      tag?: unknown;
      url?: unknown;
    };

    const workspaceId =
      typeof body?.workspaceId === 'string' && body.workspaceId.trim()
        ? body.workspaceId.trim()
        : 'ws-startup';
    const excludeEndpoint =
      typeof body?.excludeEndpoint === 'string' ? body.excludeEndpoint : null;

    const payload = JSON.stringify({
      title:
        typeof body?.title === 'string' && body.title.trim()
          ? body.title.trim()
          : 'PactSync Squad Alert',
      body:
        typeof body?.body === 'string' && body.body.trim()
          ? body.body.trim()
          : 'Your squad has a new update!',
      workspaceId,
      taskId: typeof body?.taskId === 'string' ? body.taskId : undefined,
      tab:
        body?.tab === 'ideas' || body?.tab === 'board' || body?.tab === 'chat'
          ? body.tab
          : 'board',
      tag: typeof body?.tag === 'string' ? body.tag : undefined,
      url: typeof body?.url === 'string' ? body.url : undefined,
    });

    const targets = Array.from(pushSubscriptions.values()).filter(
      (entry) =>
        entry.workspaceId === workspaceId &&
        entry.subscription.endpoint !== excludeEndpoint,
    );

    let sent = 0;
    let failed = 0;
    let pruned = 0;

    await Promise.all(
      targets.map(async (entry) => {
        try {
          await webpush.sendNotification(entry.subscription, payload, {
            TTL: 3600,
          });
          sent += 1;
        } catch (err: unknown) {
          failed += 1;
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode: unknown }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            pushSubscriptions.delete(entry.subscription.endpoint);
            pruned += 1;
          }
        }
      }),
    );

    res.json({
      ok: true,
      targeted: targets.length,
      sent,
      failed,
      pruned,
    });
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const viteModule = await import('vite');
    const vite = await viteModule.createServer({
      server: {
        middlewareMode: true,
        hmr: !disableHmr,
        ws: { server, path: '/vite-hmr' },
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PactSync ephemeral relay & app listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
