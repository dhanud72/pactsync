import React, { useState } from 'react';
import { Check, Copy, FileCode2, X } from 'lucide-react';
import { FLUTTER_PHASE1_FILES } from '../data/flutterPhase1Files';
import type { ConflictLogEntry, PeerDatabaseState } from '../sync/types';

interface FlutterSourceDrawerProps {
  onClose: () => void;
  activePeer: PeerDatabaseState;
  conflictLogs: ConflictLogEntry[];
}

export const FlutterSourceDrawer: React.FC<FlutterSourceDrawerProps> = ({
  onClose,
  activePeer,
  conflictLogs,
}) => {
  const [section, setSection] = useState<'code' | 'sync'>('code');
  const [phaseFilter, setPhaseFilter] = useState<'all' | 1 | 2 | 3>(3);
  const [selectedPath, setSelectedPath] = useState(
    FLUTTER_PHASE1_FILES[0].path,
  );
  const [copied, setCopied] = useState(false);

  const filteredFiles = FLUTTER_PHASE1_FILES.filter((f) =>
    phaseFilter === 'all' ? true : f.phase === phaseFilter,
  );
  const activeFile =
    filteredFiles.find((f) => f.path === selectedPath) ??
    filteredFiles[0] ??
    FLUTTER_PHASE1_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Flutter Source & Sync Diagnostics"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-6"
    >
      <div className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-base font-extrabold text-slate-900">
              Flutter Phase 1–3 Source
            </h2>
            <div className="inline-flex rounded-full border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={() => setSection('code')}
                className={`rounded-full px-3.5 py-1 font-display text-xs font-bold ${
                  section === 'code'
                    ? 'bg-sky-500 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Dart Files ({FLUTTER_PHASE1_FILES.length})
              </button>
              <button
                type="button"
                onClick={() => setSection('sync')}
                className={`rounded-full px-3.5 py-1 font-display text-xs font-bold ${
                  section === 'sync'
                    ? 'bg-sky-500 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                SyncOutbox &amp; HLC ({activePeer.outbox.length})
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Flutter Source"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {section === 'code' ? (
          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-12">
            <aside className="overflow-y-auto border-b border-slate-200 bg-slate-50 p-3 md:col-span-4 md:border-b-0 md:border-r lg:col-span-3">
              <div className="mb-3 flex gap-1 rounded-full border border-slate-200 bg-white p-1">
                {([3, 2, 1, 'all'] as const).map((p) => (
                  <button
                    key={String(p)}
                    type="button"
                    onClick={() => setPhaseFilter(p)}
                    className={`flex-1 rounded-full py-1 font-display text-[11px] font-bold ${
                      phaseFilter === p
                        ? 'bg-sky-500 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    {p === 'all' ? 'All' : `P${p}`}
                  </button>
                ))}
              </div>
              <div className="space-y-1">
                {filteredFiles.map((file) => {
                  const active = file.path === activeFile.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-mono ${
                        active
                          ? 'bg-sky-100 font-bold text-sky-700'
                          : 'text-slate-600 hover:bg-slate-200/70'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{file.fileName}</span>
                    </button>
                  );
                })}
              </div>
            </aside>

            <div className="flex min-h-0 flex-col md:col-span-8 lg:col-span-9">
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
                <div className="min-w-0">
                  <div className="truncate font-mono text-xs font-bold text-slate-900">
                    {activeFile.path}
                  </div>
                  <div className="truncate text-xs text-slate-500">
                    {activeFile.role}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 font-display text-xs font-bold text-slate-700 hover:border-sky-400 shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-slate-500" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="min-h-0 flex-1 overflow-auto bg-[#0F172A] p-4 font-mono text-xs leading-relaxed text-slate-100">
                {activeFile.content}
              </pre>
            </div>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 md:grid-cols-2">
            <div>
              <h3 className="mb-2 font-display text-sm font-bold text-slate-900">
                {activePeer.deviceLabel} Outbox ({activePeer.outbox.length})
              </h3>
              <div className="space-y-2">
                {activePeer.outbox.length === 0 ? (
                  <p className="text-xs text-slate-500">No packets emitted yet.</p>
                ) : (
                  activePeer.outbox
                    .slice()
                    .reverse()
                    .map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs"
                      >
                        <div className="flex justify-between font-mono font-semibold text-slate-800">
                          <span>{entry.event.eventType}</span>
                          <span
                            className={
                              entry.status === 'acked'
                                ? 'text-emerald-600'
                                : 'text-amber-600'
                            }
                          >
                            {entry.status.toUpperCase()}
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-slate-500">
                          {entry.event.hlcTimestamp}
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>

            <div>
              <h3 className="mb-2 font-display text-sm font-bold text-slate-900">
                Peer Sync &amp; LWW Merge Log ({conflictLogs.length})
              </h3>
              <div className="space-y-2">
                {conflictLogs.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Make edits offline and sync to view deterministic LWW resolutions.
                  </p>
                ) : (
                  conflictLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs"
                    >
                      <div className="flex justify-between font-mono font-semibold">
                        <span className="text-slate-800">
                          {log.senderDeviceId} → {log.receiverDeviceId}
                        </span>
                        <span className="text-sky-600">
                          {log.resolution.toUpperCase()}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600">{log.detail}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
