import React, { useState } from 'react';
import { CheckCircle2, Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'menu';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'menu') {
      return (
        <div className="flex min-h-[44px] w-full items-center justify-between rounded-2xl bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <span className="inline-flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>Installed as App</span>
          </span>
          <span className="text-xs font-bold text-emerald-700">Active</span>
        </div>
      );
    }
    return null;
  }

  if (isInstallable) {
    if (variant === 'menu') {
      return (
        <button
          type="button"
          onClick={() => {
            void install();
          }}
          className="flex min-h-[44px] w-full items-center justify-between rounded-2xl bg-sky-50 px-4 py-2.5 text-sm font-semibold text-sky-900 ring-1 ring-sky-200 hover:bg-sky-100"
        >
          <span className="inline-flex items-center gap-2.5">
            <Download className="h-4 w-4 text-sky-600" />
            <span>Install App</span>
          </span>
          <span className="text-xs font-bold text-sky-600">Home Screen</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        aria-label="Install App"
        className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-sky-500 px-2.5 py-1.5 font-display text-xs font-extrabold text-white shadow-xs transition-all hover:bg-sky-600 active:scale-95 whitespace-nowrap shrink-0 sm:gap-1.5 sm:px-3"
      >
        <Download className="h-3.5 w-3.5" />
        <span className="sm:hidden">Install</span>
        <span className="hidden sm:inline">Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'menu'
              ? 'flex min-h-[44px] w-full items-center justify-between rounded-2xl bg-sky-50 px-4 py-2.5 text-sm font-semibold text-sky-900 ring-1 ring-sky-200 hover:bg-sky-100'
              : 'inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 font-display text-xs font-extrabold text-sky-700 hover:bg-sky-100 whitespace-nowrap shrink-0'
          }
        >
          <span className="inline-flex items-center gap-1.5">
            <Share className="h-3.5 w-3.5 text-sky-600" />
            <span>Install on iOS</span>
          </span>
          {variant === 'menu' && (
            <span className="text-xs font-bold text-sky-600">Guide</span>
          )}
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install PactSync on iPhone or iPad"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
          >
            <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-extrabold text-slate-900">
                  Install on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close iOS install instructions"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-slate-600">
                <li>
                  1. Tap the <strong className="text-slate-900">Share</strong>{' '}
                  button in Safari&apos;s toolbar.
                </li>
                <li>
                  2. Scroll down and tap{' '}
                  <strong className="text-slate-900">Add to Home Screen</strong>.
                </li>
                <li>
                  3. Open PactSync from your home screen for full-screen mode &amp; alerts.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-full bg-sky-500 py-2.5 font-display text-sm font-extrabold text-white hover:bg-sky-600"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
