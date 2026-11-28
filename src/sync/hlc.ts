export interface HlcTimestamp {
  wallMs: number;
  counter: number;
  nodeId: string;
}

export function createZeroHlc(nodeId: string): HlcTimestamp {
  return { wallMs: 0, counter: 0, nodeId };
}

export function formatHlc(hlc: HlcTimestamp): string {
  const wallStr = String(hlc.wallMs).padStart(16, '0');
  const counterStr = String(hlc.counter).padStart(6, '0');
  return `${wallStr}:${counterStr}:${hlc.nodeId}`;
}

export function parseHlc(raw: string): HlcTimestamp {
  const firstSep = raw.indexOf(':');
  const secondSep = raw.indexOf(':', firstSep + 1);
  if (firstSep <= 0 || secondSep <= firstSep + 1) {
    throw new Error(`Invalid HLC timestamp format: "${raw}"`);
  }

  const wallMs = Number.parseInt(raw.slice(0, firstSep), 10);
  const counter = Number.parseInt(raw.slice(firstSep + 1, secondSep), 10);
  const nodeId = raw.slice(secondSep + 1);

  if (Number.isNaN(wallMs) || Number.isNaN(counter) || !nodeId) {
    throw new Error(`Invalid HLC timestamp components: "${raw}"`);
  }

  return { wallMs, counter, nodeId };
}

export function compareHlc(a: HlcTimestamp | string, b: HlcTimestamp | string): number {
  const ha = typeof a === 'string' ? parseHlc(a) : a;
  const hb = typeof b === 'string' ? parseHlc(b) : b;

  if (ha.wallMs !== hb.wallMs) {
    return ha.wallMs < hb.wallMs ? -1 : 1;
  }
  if (ha.counter !== hb.counter) {
    return ha.counter < hb.counter ? -1 : 1;
  }
  if (ha.nodeId !== hb.nodeId) {
    return ha.nodeId < hb.nodeId ? -1 : 1;
  }
  return 0;
}

export function tickLocalHlc(
  current: HlcTimestamp,
  physicalNowMs: number,
  localNodeId: string,
): HlcTimestamp {
  if (physicalNowMs > current.wallMs) {
    return { wallMs: physicalNowMs, counter: 0, nodeId: localNodeId };
  }
  return {
    wallMs: current.wallMs,
    counter: current.counter + 1,
    nodeId: localNodeId,
  };
}

export function receiveRemoteHlc(
  current: HlcTimestamp,
  remote: HlcTimestamp,
  physicalNowMs: number,
  localNodeId: string,
): HlcTimestamp {
  const maxWall = Math.max(physicalNowMs, current.wallMs, remote.wallMs);

  if (maxWall === current.wallMs && maxWall === remote.wallMs) {
    return {
      wallMs: maxWall,
      counter: Math.max(current.counter, remote.counter) + 1,
      nodeId: localNodeId,
    };
  }
  if (maxWall === current.wallMs) {
    return {
      wallMs: maxWall,
      counter: current.counter + 1,
      nodeId: localNodeId,
    };
  }
  if (maxWall === remote.wallMs) {
    return {
      wallMs: maxWall,
      counter: remote.counter + 1,
      nodeId: localNodeId,
    };
  }
  return {
    wallMs: maxWall,
    counter: 0,
    nodeId: localNodeId,
  };
}
