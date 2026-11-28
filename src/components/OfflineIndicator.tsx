import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 z-40 flex items-center gap-2 rounded-full bg-amber-500 px-3.5 py-2 text-xs font-extrabold text-white shadow-lg md:bottom-4"
    >
      <WifiOff className="h-3.5 w-3.5" />
      <span>Offline Mode — Local data active</span>
    </div>
  );
};
