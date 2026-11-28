/// Hybrid Logical Clock (HLC) combining physical wall-clock milliseconds,
/// a bounded logical counter, and a unique node/device identifier for total
/// deterministic ordering across offline peers.
///
/// Canonical wire format (lexicographically sortable):
/// `<16-digit zero-padded wallMs>:<6-digit zero-padded counter>:<nodeId>`
class HlcTimestamp implements Comparable<HlcTimestamp> {
  const HlcTimestamp({
    required this.wallMs,
    required this.counter,
    required this.nodeId,
  });

  final int wallMs;
  final int counter;
  final String nodeId;

  static HlcTimestamp zero(String nodeId) =>
      HlcTimestamp(wallMs: 0, counter: 0, nodeId: nodeId);

  factory HlcTimestamp.parse(String raw) {
    final firstSep = raw.indexOf(':');
    final secondSep = raw.indexOf(':', firstSep + 1);
    if (firstSep <= 0 || secondSep <= firstSep + 1) {
      throw FormatException('Invalid HLC timestamp format: "$raw"');
    }

    final wallMs = int.parse(raw.substring(0, firstSep));
    final counter = int.parse(raw.substring(firstSep + 1, secondSep));
    final nodeId = raw.substring(secondSep + 1);

    if (nodeId.isEmpty) {
      throw FormatException('HLC nodeId cannot be empty: "$raw"');
    }

    return HlcTimestamp(wallMs: wallMs, counter: counter, nodeId: nodeId);
  }

  /// Generates a strictly monotonic local HLC timestamp for a new mutation.
  static HlcTimestamp tickLocal({
    required HlcTimestamp current,
    required int physicalNowMs,
    required String localNodeId,
  }) {
    if (physicalNowMs > current.wallMs) {
      return HlcTimestamp(
        wallMs: physicalNowMs,
        counter: 0,
        nodeId: localNodeId,
      );
    }
    return HlcTimestamp(
      wallMs: current.wallMs,
      counter: current.counter + 1,
      nodeId: localNodeId,
    );
  }

  /// Advances the local HLC upon receiving a remote SyncEvent packet.
  static HlcTimestamp receiveRemote({
    required HlcTimestamp current,
    required HlcTimestamp remote,
    required int physicalNowMs,
    required String localNodeId,
  }) {
    final maxWall = [physicalNowMs, current.wallMs, remote.wallMs]
        .reduce((a, b) => a > b ? a : b);

    if (maxWall == current.wallMs && maxWall == remote.wallMs) {
      final maxCounter =
          current.counter > remote.counter ? current.counter : remote.counter;
      return HlcTimestamp(
        wallMs: maxWall,
        counter: maxCounter + 1,
        nodeId: localNodeId,
      );
    } else if (maxWall == current.wallMs) {
      return HlcTimestamp(
        wallMs: maxWall,
        counter: current.counter + 1,
        nodeId: localNodeId,
      );
    } else if (maxWall == remote.wallMs) {
      return HlcTimestamp(
        wallMs: maxWall,
        counter: remote.counter + 1,
        nodeId: localNodeId,
      );
    } else {
      return HlcTimestamp(
        wallMs: maxWall,
        counter: 0,
        nodeId: localNodeId,
      );
    }
  }

  @override
  int compareTo(HlcTimestamp other) {
    final wallCmp = wallMs.compareTo(other.wallMs);
    if (wallCmp != 0) return wallCmp;

    final counterCmp = counter.compareTo(other.counter);
    if (counterCmp != 0) return counterCmp;

    return nodeId.compareTo(other.nodeId);
  }

  bool operator >(HlcTimestamp other) => compareTo(other) > 0;
  bool operator <(HlcTimestamp other) => compareTo(other) < 0;
  bool operator >=(HlcTimestamp other) => compareTo(other) >= 0;
  bool operator <=(HlcTimestamp other) => compareTo(other) <= 0;

  @override
  String toString() {
    final wallStr = wallMs.toString().padLeft(16, '0');
    final counterStr = counter.toString().padLeft(6, '0');
    return '$wallStr:$counterStr:$nodeId';
  }

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is HlcTimestamp &&
          runtimeType == other.runtimeType &&
          wallMs == other.wallMs &&
          counter == other.counter &&
          nodeId == other.nodeId;

  @override
  int get hashCode => Object.hash(wallMs, counter, nodeId);
}
