import React, { useState } from 'react';
import { Check, Copy, Link2, UserPlus, Users, X } from 'lucide-react';
import { addLocalMember, renameLocalWorkspace } from '../sync/syncEngine';
import type { MemberRow, PeerDatabaseState, SyncEvent, WorkspaceRow } from '../sync/types';

interface GroupInfoModalProps {
  peer: PeerDatabaseState;
  workspace: WorkspaceRow;
  members: MemberRow[];
  onClose: () => void;
  onMutate: (nextState: PeerDatabaseState, event: SyncEvent) => void;
}

export const GroupInfoModal: React.FC<GroupInfoModalProps> = ({
  peer,
  workspace,
  members,
  onClose,
  onMutate,
}) => {
  const [groupName, setGroupName] = useState(workspace.name);
  const [newMemberName, setNewMemberName] = useState('');
  const [copied, setCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(workspace.inviteSecretKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusMessage('Copy link manually from the invite box.');
    }
  };

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = groupName.trim();
    if (!trimmed) {
      setError('Group name cannot be empty.');
      return;
    }
    if (trimmed === workspace.name) return;
    const res = renameLocalWorkspace(peer, workspace.id, trimmed);
    onMutate(res.nextState, res.event);
    setStatusMessage('Group name updated.');
  };

  const handleAddMemberSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = newMemberName.trim();
    if (!trimmed) {
      setError('Enter a teammate name to add.');
      return;
    }
    const res = addLocalMember(peer, {
      workspaceId: workspace.id,
      displayName: trimmed,
    });
    setNewMemberName('');
    onMutate(res.nextState, res.event);
    setStatusMessage(`${trimmed} added to group!`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Invite and settings for ${workspace.name}`}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl sm:rounded-3xl">
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <div className="font-mono text-[11px] font-bold tracking-wider text-sky-600">
              GROUP INVITE &amp; PLAYERS
            </div>
            <h2 className="mt-1 font-display text-lg font-extrabold text-slate-900">
              {workspace.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close group info"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-5">
          {/* Invite Link */}
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-600">
              <Link2 className="h-3.5 w-3.5 text-sky-500" />
              <span>Invite link / Secret key</span>
            </div>
            <div className="flex items-center gap-2 rounded-2xl border border-sky-200 bg-sky-50/70 p-2 pl-3.5">
              <code className="min-w-0 flex-1 truncate font-mono text-xs font-bold text-sky-900">
                {workspace.inviteSecretKey}
              </code>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-sky-500 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-xs hover:bg-sky-600 whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {/* Rename Group */}
          <form onSubmit={handleRenameSubmit} className="space-y-2">
            <label
              htmlFor="rename-group-input"
              className="block text-xs font-bold text-slate-600"
            >
              Group name
            </label>
            <div className="flex items-center gap-2">
              <input
                id="rename-group-input"
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                className="min-h-[42px] min-w-0 flex-1 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              />
              <button
                type="submit"
                className="min-h-[42px] rounded-full border border-slate-200 bg-slate-100 px-4 text-xs font-extrabold text-slate-800 hover:bg-slate-200 whitespace-nowrap shrink-0"
              >
                Save
              </button>
            </div>
          </form>

          {/* Members List + Add Member */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-sky-500" />
                <span>Players ({members.length})</span>
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {members.map((m) => (
                <span
                  key={m.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1.5 pr-3 text-xs font-bold text-slate-800"
                >
                  <span
                    className="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
                    style={{ backgroundColor: m.avatarColorHex }}
                  >
                    {m.displayName[0]}
                  </span>
                  <span>{m.displayName}</span>
                </span>
              ))}
            </div>

            <form onSubmit={handleAddMemberSubmit} className="flex items-center gap-2 pt-1">
              <label htmlFor="add-member-input" className="sr-only">
                Add teammate name
              </label>
              <input
                id="add-member-input"
                type="text"
                value={newMemberName}
                onChange={(e) => {
                  setNewMemberName(e.target.value);
                  setError(null);
                }}
                placeholder="Add teammate name..."
                className="min-h-[42px] min-w-0 flex-1 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              />
              <button
                type="submit"
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-amber-400 px-4 text-xs font-extrabold text-slate-950 hover:bg-amber-300 whitespace-nowrap shrink-0"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </form>
          </div>

          {statusMessage && (
            <p role="status" className="text-xs font-bold text-emerald-700">
              {statusMessage}
            </p>
          )}
          {error && (
            <p role="alert" className="text-xs font-bold text-rose-600">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
