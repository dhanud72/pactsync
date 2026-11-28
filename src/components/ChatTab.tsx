import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  Reply,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { createLocalTask, sendLocalChatMessage } from '../sync/syncEngine';
import type {
  ChatMessageRow,
  PeerDatabaseState,
  SyncEvent,
  TaskStatus,
} from '../sync/types';
import type { RelayPeerInfo } from '../sync/wsRelay';
import { ChatToTaskSheet } from './ChatToTaskSheet';

interface ChatTabProps {
  peer: PeerDatabaseState;
  workspaceId: string;
  workspaceName: string;
  wsConnected: boolean;
  relayPeers: RelayPeerInfo[];
  typingPeers: string[];
  onTypingChange: (isTyping: boolean) => void;
  onMutate: (nextState: PeerDatabaseState, event: SyncEvent) => void;
  onConvertedToBoard: () => void;
}

type ChatFilter = 'all' | 'messages' | 'alerts';

export const ChatTab: React.FC<ChatTabProps> = ({
  peer,
  workspaceId,
  workspaceName,
  wsConnected,
  relayPeers,
  typingPeers,
  onTypingChange,
  onMutate,
  onConvertedToBoard,
}) => {
  const [messageText, setMessageText] = useState('');
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [replyTarget, setReplyTarget] = useState<ChatMessageRow | null>(null);
  const [convertingMessage, setConvertingMessage] = useState<ChatMessageRow | null>(null);

  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const roomMessages = peer.chatMessages.filter(
    (m) => m.workspaceId === workspaceId && !m.taskId,
  );
  const filteredMessages = roomMessages.filter((m) => {
    if (filter === 'messages') return m.messageType === 'user';
    if (filter === 'alerts') return m.messageType !== 'user';
    return true;
  });

  const members = peer.members.filter((m) => m.workspaceId === workspaceId);
  const byId = new Map(roomMessages.map((m) => [m.id, m]));

  useEffect(() => {
    const el = feedContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [filteredMessages.length, workspaceId]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, []);

  const getSender = (senderId: string) =>
    members.find((m) => m.id === senderId);

  const handleInputChange = (val: string) => {
    setMessageText(val);
    onTypingChange(val.trim().length > 0);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      onTypingChange(false);
    }, 1800);
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageText.trim()) return;
    onTypingChange(false);
    const res = sendLocalChatMessage(peer, {
      workspaceId,
      body: messageText,
      replyToMessageId: replyTarget?.id ?? null,
    });
    setMessageText('');
    setReplyTarget(null);
    onMutate(res.nextState, res.event);
  };

  const handleConfirmTaskConversion = (params: {
    title: string;
    status: TaskStatus;
    assigneeId: string | null;
    dueAtMs: number | null;
  }) => {
    if (!convertingMessage) return;
    const res = createLocalTask(peer, {
      workspaceId,
      title: params.title,
      status: params.status,
      assigneeId: params.assigneeId,
      dueAtMs: params.dueAtMs,
      sourceChatMessageId: convertingMessage.id,
    });
    setConvertingMessage(null);
    onMutate(res.nextState, res.event);
    onConvertedToBoard();
  };

  const insertMention = (displayName: string) => {
    const first = displayName.split(' ')[0];
    const prefix = messageText.trim() ? `${messageText.trimEnd()} ` : '';
    setMessageText(`${prefix}@${first} `);
  };

  return (
    <div className="system-panel flex flex-col overflow-hidden rounded-3xl">
      {/* Squad Chat Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5">
        <div>
          <h2 className="font-display text-lg font-extrabold text-slate-900">
            Group Chat
          </h2>
          <p className="text-xs font-medium text-slate-500">
            {!peer.isOnline
              ? 'Offline · queued until back online'
              : wsConnected
                ? `${Math.max(1, relayPeers.length)} online in ${workspaceName}`
                : `${members.length} members in ${workspaceName}`}
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter chat feed"
          className="inline-flex rounded-full border border-slate-200 bg-slate-100 p-1"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'messages', label: 'Chat' },
              { id: 'alerts', label: 'Alerts' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              aria-pressed={filter === item.id}
              className={`min-h-[34px] rounded-full px-3.5 py-1 text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                filter === item.id
                  ? 'bg-sky-500 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Messages Feed */}
      <div className="flex h-[350px] flex-col sm:h-[460px]">
        <div
          ref={feedContainerRef}
          className="flex-1 space-y-4 overflow-y-auto bg-[#F8FAFC] p-4 sm:p-5"
        >
          {filteredMessages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p className="font-display text-base font-bold text-slate-800">
                Start chatting in {workspaceName}
              </p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Drop a message below or turn any message into a To-Do quest.
              </p>
            </div>
          ) : (
            filteredMessages.map((msg) => {
              const isMine = msg.senderId === peer.memberId;
              const sender = getSender(msg.senderId);
              const isSystem = msg.messageType === 'system_accountability';
              const isNudge = msg.messageType === 'nudge';
              const timeLabel = new Date(msg.createdAtMs).toLocaleTimeString(
                undefined,
                { hour: '2-digit', minute: '2-digit' },
              );

              if (isSystem) {
                return (
                  <div
                    key={msg.id}
                    className="flex w-full min-w-0 items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-950"
                  >
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-xs font-bold text-rose-700">
                        <span>Reminder Alert</span>
                        <span className="shrink-0 font-mono text-[11px] font-medium text-rose-500">
                          {timeLabel}
                        </span>
                      </div>
                      <p className="mt-1 break-words text-sm text-rose-900">{msg.body}</p>
                    </div>
                  </div>
                );
              }

              if (isNudge) {
                return (
                  <div
                    key={msg.id}
                    className="flex w-full min-w-0 items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950"
                  >
                    <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-xs font-bold text-amber-700">
                        <span>Nudge · {sender?.displayName ?? 'Squad'}</span>
                        <span className="shrink-0 font-mono text-[11px] font-medium text-amber-600">
                          {timeLabel}
                        </span>
                      </div>
                      <p className="mt-1 break-words text-sm text-amber-950">{msg.body}</p>
                    </div>
                  </div>
                );
              }

              const repliedTo = msg.replyToMessageId
                ? byId.get(msg.replyToMessageId)
                : undefined;

              return (
                <div
                  key={msg.id}
                  className={`flex w-full min-w-0 flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                    {!isMine && sender && (
                      <span
                        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
                        style={{ backgroundColor: sender.avatarColorHex }}
                      >
                        {sender.displayName[0]}
                      </span>
                    )}
                    <span>{isMine ? 'You' : sender?.displayName ?? 'Friend'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] font-normal">
                      {timeLabel}
                    </span>
                  </div>

                  <div
                    className={`min-w-0 max-w-[85%] overflow-hidden rounded-3xl px-4 py-3 text-sm sm:max-w-md ${
                      isMine
                        ? 'rounded-tr-lg bg-sky-500 font-medium text-white shadow-sm'
                        : 'rounded-tl-lg border border-slate-200 bg-white text-slate-900 shadow-xs'
                    }`}
                  >
                    {repliedTo && (
                      <div
                        className={`mb-2 min-w-0 rounded-2xl px-3 py-1.5 text-xs ${
                          isMine
                            ? 'bg-sky-600/45 text-sky-50'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        <div className="font-bold">
                          {repliedTo.senderId === peer.memberId
                            ? 'You'
                            : getSender(repliedTo.senderId)?.displayName ?? 'Friend'}
                        </div>
                        <div className="truncate">{repliedTo.body}</div>
                      </div>
                    )}

                    <p className="break-words leading-relaxed">{msg.body}</p>
                  </div>

                  <div className="mt-1 flex items-center gap-3 px-1">
                    <button
                      type="button"
                      onClick={() => setReplyTarget(msg)}
                      className="inline-flex min-h-[28px] items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900"
                    >
                      <Reply className="h-3.5 w-3.5" />
                      <span>Reply</span>
                    </button>

                    {msg.convertedTaskId ? (
                      <button
                        type="button"
                        onClick={onConvertedToBoard}
                        className="inline-flex min-h-[28px] items-center gap-1 text-xs font-bold text-emerald-600 hover:underline"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>In To-Do</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConvertingMessage(msg)}
                        className="inline-flex min-h-[28px] items-center gap-1 text-xs font-bold text-sky-600 hover:text-sky-700 hover:underline"
                      >
                        <span>Make To-Do</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Typing Indicator */}
        {typingPeers.length > 0 && (
          <div className="border-t border-slate-200 bg-white px-5 py-1.5 text-xs font-medium text-sky-600">
            {typingPeers.join(', ')} {typingPeers.length === 1 ? 'is' : 'are'} typing...
          </div>
        )}

        {/* Reply Preview */}
        {replyTarget && (
          <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-sky-50 px-5 py-2 text-xs text-slate-700">
            <div className="min-w-0 truncate">
              <span className="font-bold text-sky-600">Replying: </span>
              <span>{replyTarget.body}</span>
            </div>
            <button
              type="button"
              aria-label="Cancel reply"
              onClick={() => setReplyTarget(null)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-sky-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Composer */}
        <div className="border-t border-slate-200 bg-white p-3.5 sm:p-4">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {members.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => insertMention(m.displayName)}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
              >
                @{m.displayName.split(' ')[0]}
              </button>
            ))}
          </div>

          <form onSubmit={handleSend} className="flex items-center gap-2">
            <label htmlFor="chat-room-input" className="sr-only">
              Message group chat
            </label>
            <input
              id="chat-room-input"
              type="text"
              value={messageText}
              onChange={(e) => handleInputChange(e.target.value)}
              placeholder={`Message ${workspaceName}...`}
              className="min-h-[46px] flex-1 rounded-full border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
            <button
              type="submit"
              aria-label="Send message"
              className="inline-flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full bg-sky-500 text-white shadow-sm transition-transform hover:bg-sky-600 active:scale-95 sm:w-auto sm:gap-1.5 sm:px-5"
            >
              <Send className="h-4 w-4" />
              <span className="hidden text-sm font-extrabold sm:inline">Send</span>
            </button>
          </form>
        </div>
      </div>

      {convertingMessage && (
        <ChatToTaskSheet
          message={convertingMessage}
          members={members}
          onClose={() => setConvertingMessage(null)}
          onConfirm={handleConfirmTaskConversion}
        />
      )}
    </div>
  );
};
