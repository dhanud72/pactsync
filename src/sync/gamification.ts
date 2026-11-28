import type { PeerDatabaseState } from './types';

export const XP_REWARDS = {
  STICKY_NOTE: 15,
  DOT_VOTE: 10,
  CHAT_MESSAGE: 10,
  NUDGE_SENT: 15,
  TASK_CREATED: 20,
  TASK_COMPLETED: 50,
} as const;

export interface LevelInfo {
  level: number;
  title: string;
  currentXp: number;
  levelFloorXp: number;
  nextLevelXp: number;
  progressPct: number;
}

export interface PlayerScore {
  memberId: string;
  displayName: string;
  avatarColorHex: string;
  xp: number;
  completedTasks: number;
  ideasDropped: number;
}

export interface BadgeInfo {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  tier: 'bronze' | 'silver' | 'gold';
}

export interface WeeklyGoalInfo {
  target: number;
  completed: number;
  progressPct: number;
}

export interface WorkspaceGamificationStats {
  squadXp: number;
  levelInfo: LevelInfo;
  completedCount: number;
  activeCount: number;
  totalTasks: number;
  completionRatePct: number;
  streakDays: number;
  weeklyGoal: WeeklyGoalInfo;
  badges: BadgeInfo[];
  leaderboard: PlayerScore[];
}

export interface RankInfo {
  tier: 'E' | 'D' | 'C' | 'B' | 'A' | 'S';
  label: string;
}

export interface PlayerAttributes {
  creativity: number;
  execution: number;
  teamwork: number;
  momentum: number;
}

const LEVEL_THRESHOLDS: { level: number; minXp: number; title: string }[] = [
  { level: 1, minXp: 0, title: 'Rookie Crew' },
  { level: 2, minXp: 120, title: 'Spark Squad' },
  { level: 3, minXp: 260, title: 'Momentum Crew' },
  { level: 4, minXp: 450, title: 'Velocity Pros' },
  { level: 5, minXp: 700, title: 'Ship Legends' },
  { level: 6, minXp: 1000, title: 'S-Rank Founders' },
];

export function getRankForLevel(level: number): RankInfo {
  if (level >= 6) return { tier: 'S', label: 'S-Rank' };
  if (level === 5) return { tier: 'A', label: 'A-Rank' };
  if (level === 4) return { tier: 'B', label: 'B-Rank' };
  if (level === 3) return { tier: 'C', label: 'C-Rank' };
  if (level === 2) return { tier: 'D', label: 'D-Rank' };
  return { tier: 'E', label: 'E-Rank' };
}

export function computeLevelInfo(xp: number): LevelInfo {
  const safeXp = Math.max(0, Math.floor(xp));
  let current = LEVEL_THRESHOLDS[0];
  let next = LEVEL_THRESHOLDS[1];

  for (let i = 0; i < LEVEL_THRESHOLDS.length; i += 1) {
    if (safeXp >= LEVEL_THRESHOLDS[i].minXp) {
      current = LEVEL_THRESHOLDS[i];
      next = LEVEL_THRESHOLDS[i + 1] ?? {
        level: current.level + 1,
        minXp: current.minXp + 350,
        title: 'Mythic Founders',
      };
    }
  }

  const span = Math.max(1, next.minXp - current.minXp);
  const progressPct = Math.min(
    100,
    Math.max(0, Math.round(((safeXp - current.minXp) / span) * 100)),
  );

  return {
    level: current.level,
    title: current.title,
    currentXp: safeXp,
    levelFloorXp: current.minXp,
    nextLevelXp: next.minXp,
    progressPct,
  };
}

export function computePlayerAttributes(
  peer: PeerDatabaseState,
  workspaceId: string,
  memberId: string,
): PlayerAttributes {
  const notes = peer.stickyNotes.filter(
    (n) => n.workspaceId === workspaceId && !n.isArchived && n.authorId === memberId,
  );
  const votes = peer.votes.filter(
    (v) => v.workspaceId === workspaceId && v.memberId === memberId,
  );
  const tasks = peer.tasks.filter(
    (t) => t.workspaceId === workspaceId && t.assigneeId === memberId,
  );
  const completedTasks = tasks.filter((t) => t.status === 'done');
  const messages = peer.chatMessages.filter(
    (m) => m.workspaceId === workspaceId && m.senderId === memberId,
  );

  const clampStat = (val: number) => Math.min(100, Math.max(12, Math.round(val)));

  return {
    creativity: clampStat(20 + notes.length * 22 + votes.length * 8),
    execution: clampStat(18 + completedTasks.length * 32 + tasks.length * 10),
    teamwork: clampStat(20 + messages.length * 14 + votes.length * 10),
    momentum: clampStat(
      16 + completedTasks.length * 26 + notes.length * 12 + messages.length * 8,
    ),
  };
}

export function computeWorkspaceGamification(
  peer: PeerDatabaseState,
  workspaceId: string,
): WorkspaceGamificationStats {
  const members = peer.members.filter((m) => m.workspaceId === workspaceId);
  const notes = peer.stickyNotes.filter(
    (n) => n.workspaceId === workspaceId && !n.isArchived,
  );
  const votes = peer.votes.filter((v) => v.workspaceId === workspaceId);
  const tasks = peer.tasks.filter((t) => t.workspaceId === workspaceId);
  const messages = peer.chatMessages.filter((m) => m.workspaceId === workspaceId);

  const xpByMember = new Map<string, number>();
  const completedByMember = new Map<string, number>();
  const ideasByMember = new Map<string, number>();

  for (const m of members) {
    xpByMember.set(m.id, 0);
    completedByMember.set(m.id, 0);
    ideasByMember.set(m.id, 0);
  }

  const addXp = (memberId: string | null, amount: number) => {
    if (!memberId) return;
    xpByMember.set(memberId, (xpByMember.get(memberId) ?? 0) + amount);
  };

  for (const note of notes) {
    addXp(note.authorId, XP_REWARDS.STICKY_NOTE);
    ideasByMember.set(note.authorId, (ideasByMember.get(note.authorId) ?? 0) + 1);
  }

  for (const vote of votes) {
    addXp(vote.memberId, XP_REWARDS.DOT_VOTE);
  }

  for (const msg of messages) {
    if (msg.messageType === 'nudge') {
      addXp(msg.senderId, XP_REWARDS.NUDGE_SENT);
    } else if (msg.messageType === 'user') {
      addXp(msg.senderId, XP_REWARDS.CHAT_MESSAGE);
    }
  }

  let completedCount = 0;
  for (const task of tasks) {
    if (task.assigneeId) {
      addXp(task.assigneeId, XP_REWARDS.TASK_CREATED);
    }
    if (task.status === 'done') {
      completedCount += 1;
      const earner = task.assigneeId ?? members[0]?.id ?? null;
      addXp(earner, XP_REWARDS.TASK_COMPLETED);
      if (earner) {
        completedByMember.set(earner, (completedByMember.get(earner) ?? 0) + 1);
      }
    }
  }

  const leaderboard: PlayerScore[] = members
    .map((m) => ({
      memberId: m.id,
      displayName: m.displayName,
      avatarColorHex: m.avatarColorHex,
      xp: xpByMember.get(m.id) ?? 0,
      completedTasks: completedByMember.get(m.id) ?? 0,
      ideasDropped: ideasByMember.get(m.id) ?? 0,
    }))
    .sort((a, b) => b.xp - a.xp || a.displayName.localeCompare(b.displayName));

  const squadXp = leaderboard.reduce((sum, p) => sum + p.xp, 0);
  const totalTasks = tasks.length;
  const activeCount = totalTasks - completedCount;
  const completionRatePct =
    totalTasks > 0 ? Math.round((completedCount / totalTasks) * 100) : 0;

  // Compute active activity streak from distinct calendar days + completed quests bonus
  const activityDays = new Set<string>();
  for (const n of notes) activityDays.add(new Date(n.createdAtMs).toDateString());
  for (const m of messages) activityDays.add(new Date(m.createdAtMs).toDateString());
  for (const t of tasks) activityDays.add(new Date(t.updatedAtMs).toDateString());
  const streakDays = Math.max(
    activityDays.size > 0 ? 1 : 0,
    activityDays.size + (completedCount > 0 ? 1 : 0),
  );

  const weeklyTarget = Math.max(3, totalTasks);
  const weeklyGoal: WeeklyGoalInfo = {
    target: weeklyTarget,
    completed: completedCount,
    progressPct: Math.min(100, Math.round((completedCount / weeklyTarget) * 100)),
  };

  const badges: BadgeInfo[] = [
    {
      id: 'first_spark',
      title: 'Idea Spark',
      description: 'Drop 2+ ideas on the group map',
      unlocked: notes.length >= 2,
      tier: 'bronze',
    },
    {
      id: 'quest_clearer',
      title: 'Quest Clearer',
      description: 'Complete at least 1 To-Do quest',
      unlocked: completedCount >= 1,
      tier: 'silver',
    },
    {
      id: 'party_comms',
      title: 'Squad Vibes',
      description: 'Share 3+ messages or nudges in Chat',
      unlocked: messages.length >= 3,
      tier: 'bronze',
    },
    {
      id: 'power_voter',
      title: 'Decider',
      description: 'Cast at least 1 heart vote on Ideas',
      unlocked: votes.length >= 1,
      tier: 'silver',
    },
    {
      id: 'level_up',
      title: 'Level 2+ Crew',
      description: 'Reach 120+ total Squad XP',
      unlocked: squadXp >= 120,
      tier: 'gold',
    },
    {
      id: 'weekly_champ',
      title: 'Weekly Hero',
      description: 'Hit the group weekly quest goal',
      unlocked: completedCount >= weeklyTarget,
      tier: 'gold',
    },
  ];

  return {
    squadXp,
    levelInfo: computeLevelInfo(squadXp),
    completedCount,
    activeCount,
    totalTasks,
    completionRatePct,
    streakDays,
    weeklyGoal,
    badges,
    leaderboard,
  };
}
