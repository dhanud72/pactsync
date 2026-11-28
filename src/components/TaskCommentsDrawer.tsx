import React, { useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { sendLocalChatMessage } from '../sync/syncEngine';
import type {
  MemberRow,
  PeerDatabaseState,
  SyncEvent,
  TaskRow,
} from '../sync/types';

interface TaskCommentsDrawerProps {
  task: TaskRow;
  peer: PeerDatabaseState;
  workspaceId: string;
  members: MemberRow[];
  simulatedNowMs: number;
  onClose: () => void;
  onMutate: (nextState: PeerDatabaseState, event: SyncEvent) => void;
}

export const TaskCommentsDrawer: React.FC<TaskCommentsDrawerProps> = ({
  task,
  peer,
  workspaceId,
  members,
  simulatedNowMs,
  onClose,
  onMutate,
}) => {
  const [commentText, setCommentText] = useState('');

  const comments = peer.chatMessages.filter(
    (m) => m.workspaceId === workspaceId && m.taskId === task.id,
  );

  const getSender = (senderId: string) =>
    members.find((m) => m.id === senderId);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    const res = sendLocalChatMessage(peer, {
      workspaceId,
      taskId: task.id,
      body: commentText,
      nowMs: simulatedNowMs,
    });
    setCommentText('');
    onMutate(res.nextState, res.event);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Comments for ${task.title}`}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="flex h-[78vh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:h-[560px] sm:rounded-3xl">
        <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-sky-600">
              <MessageCircle className="h-3.5 w-3.5" />
              <span>TO-DO THREAD</span>
            </div>
            <h2 className="mt-0.5 truncate font-display text-base font-extrabold text-slate-900">
              {task.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close task comments"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto bg-[#F8FAFC] p-5">
          {comments.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p className="font-display text-sm font-bold text-slate-800">
                No notes on this to-do yet
              </p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Leave a quick update for the group.
              </p>
            </div>
          ) : (
            comments.map((msg) => {
              const isMine = msg.senderId === peer.memberId;
              const sender = getSender(msg.senderId);
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div className="mb-1 text-[11px] font-semibold text-slate-500">
                    {isMine ? 'You' : sender?.displayName.split(' ')[0] ?? 'Player'}
                  </div>
                  <div
                    className={`max-w-[85%] rounded-3xl px-4 py-2.5 text-sm shadow-xs ${
                      isMine
                        ? 'rounded-tr-lg bg-sky-500 font-medium text-white'
                        : 'rounded-tl-lg border border-slate-200 bg-white text-slate-900'
                    }`}
                  >
                    {msg.body}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <form
          onSubmit={handleSend}
          className="flex items-center gap-2 border-t border-slate-200 bg-white p-4"
        >
          <label htmlFor="task-comment-input" className="sr-only">
            Comment on task
          </label>
          <input
            id="task-comment-input"
            type="text"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Add update..."
            className="min-h-[44px] flex-1 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Post task comment"
            className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-sky-500 text-white hover:bg-sky-600"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
