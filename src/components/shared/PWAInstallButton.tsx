import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWA.ts';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOS, setShowIOS] = useState(false);

  if (isInstalled || (!isInstallable && !isIOS)) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => (isInstallable ? void install() : setShowIOS(true))}
        className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition ${
          compact ? 'px-2.5 py-1.5 text-xs font-medium' : 'px-3.5 py-2 text-xs font-medium'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install app</span>
      </button>

      {showIOS && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Install Restaurant OS
              </h3>
              <button
                type="button"
                onClick={() => setShowIOS(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Tap the <strong className="text-zinc-900 dark:text-zinc-100">Share</strong> button in
              Safari, then choose{' '}
              <strong className="text-zinc-900 dark:text-zinc-100">Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOS(false)}
              className="mt-5 w-full rounded-lg bg-zinc-900 dark:bg-zinc-100 py-2.5 text-sm font-medium text-white dark:text-zinc-900"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
