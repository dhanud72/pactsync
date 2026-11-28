import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWebPushPayload, urlBase64ToUint8Array } from './webPush';

test('urlBase64ToUint8Array decodes URL-safe VAPID base64 into exact bytes', () => {
  // Base64url for ASCII "Hello" -> "SGVsbG8"
  const bytes = urlBase64ToUint8Array('SGVsbG8');
  assert.deepEqual(Array.from(bytes), [72, 101, 108, 108, 111]);

  // Verify '-' and '_' URL-safe characters decode properly
  const urlSafe = urlBase64ToUint8Array('-_8');
  assert.deepEqual(Array.from(urlSafe), [251, 255]);
});

test('buildWebPushPayload formats task alerts with board route and deterministic tag', () => {
  const payload = buildWebPushPayload({
    title: '  Task Overdue  ',
    body: '  Ship landing page ASAP! ',
    workspaceId: 'ws-startup',
    taskId: 'task-42',
  });

  assert.equal(payload.title, 'Task Overdue');
  assert.equal(payload.body, 'Ship landing page ASAP!');
  assert.equal(payload.tab, 'board');
  assert.equal(payload.tag, 'pactsync-ws-startup-task-42');
  assert.equal(payload.url, '/?ws=ws-startup&tab=board');
});

test('buildWebPushPayload defaults non-task squad alerts to chat route', () => {
  const payload = buildWebPushPayload({
    title: 'Squad Check-In',
    body: 'Maya dropped a new idea',
    workspaceId: 'ws-family',
  });

  assert.equal(payload.tab, 'chat');
  assert.equal(payload.url, '/?ws=ws-family&tab=chat');
  assert.equal(payload.tag, 'pactsync-ws-family-ping');
});
