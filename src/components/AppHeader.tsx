import React from 'react';
import { ArrowLeft, CheckSquare, Lightbulb, MessageCircle } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

export type AppTab = 'chat' | 'ideas' | 'board';

interface AppHeaderProps {
  inGroup: boolean;
  onBackToGroups: () => void;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  activeUserName: string;
  activeUserColor: string;
  level: number;
  onOpenMenu: () => void;
  overdueCount: number;
}

const TABS: {
  id: AppTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'chat', label: 'Chat', icon: MessageCircle },
  { id: 'ideas', label: 'Ideas', icon: Lightbulb },
  { id: 'board', label: 'To-Do', icon: CheckSquare },
];

export const AppHeader: React.FC<AppHeaderProps> = ({
  inGroup,
  onBackToGroups,
  activeTab,
  onSelectTab,
  activeUserName,
  activeUserColor,
  level,
  onOpenMenu,
  overdueCount,
}) => {
  const initial = activeUserName.trim()[0]?.toUpperCase() || 'U';

  return (
    <>
      {/* 3-Zone Bright Daylight Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-6 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 shrink-0 sm:gap-2.5">
            {inGroup && (
              <button
                type="button"
                onClick={onBackToGroups}
                aria-label="Back to groups list"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-700 transition-colors hover:bg-sky-50 hover:text-sky-700 whitespace-nowrap shrink-0 sm:min-h-[38px] sm:px-3"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Groups</span>
              </button>
            )}
            <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 sm:text-xl">
              Pact<span className="text-sky-500">Sync</span>
            </span>
          </div>

          {inGroup ? (
            <nav
              aria-label="Group tabs"
              className="hidden items-center gap-8 md:flex"
            >
              {TABS.map((tab) => {
                const active = activeTab === tab.id;
                const badge = tab.id === 'board' && overdueCount > 0 ? overdueCount : 0;

                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onSelectTab(tab.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`inline-flex items-center gap-1.5 border-b-2 py-1.5 font-display text-sm font-bold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                      active
                        ? 'border-sky-500 text-sky-600'
                        : 'border-transparent text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {badge > 0 && (
                      <span className="font-mono text-xs font-bold text-rose-600">
                        ({badge})
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          ) : (
            <div className="hidden font-display text-sm font-bold text-slate-500 md:block">
              Groups
            </div>
          )}

          <div className="flex items-center gap-1.5 shrink-0 sm:gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={onOpenMenu}
              aria-label={`Account and app options for ${activeUserName}`}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1 pr-2.5 text-xs font-bold text-slate-800 transition-colors hover:border-sky-300 hover:bg-sky-50 active:scale-95 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 sm:min-h-[40px] sm:gap-2 sm:pl-1.5 sm:pr-3"
            >
              <span
                className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white shadow-xs"
                style={{ backgroundColor: activeUserColor }}
              >
                {initial}
              </span>
              <span className="font-mono text-[11px] font-bold text-amber-600">
                LV.{level}
              </span>
              <span className={inGroup ? 'hidden sm:inline' : 'inline'}>
                {activeUserName.split(' ')[0]}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Dock (only inside a Group) */}
      {inGroup && (
        <nav
          aria-label="Mobile group tabs"
          className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-3 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            const badge = tab.id === 'board' && overdueCount > 0 ? overdueCount : 0;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 ${
                  active ? 'text-sky-600' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <div className="relative">
                  <Icon className="h-5 w-5" />
                  {badge > 0 && (
                    <span className="absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-extrabold text-white">
                      {badge}
                    </span>
                  )}
                </div>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </>
  );
};
