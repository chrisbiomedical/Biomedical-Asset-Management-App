import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  Laptop,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import type { SoftwareDownloadPlan } from '../utils/biotrackLogic';

interface DownloadSoftwareModalProps {
  open: boolean;
  plan: SoftwareDownloadPlan;
  isInstallable: boolean;
  isInstalled: boolean;
  assetsCount: number;
  onClose: () => void;
  onInstallApp: () => Promise<boolean>;
  onDownloadOfflineBackup: () => void;
}

export function DownloadSoftwareModal({
  open,
  plan,
  isInstallable,
  isInstalled,
  assetsCount,
  onClose,
  onInstallApp,
  onDownloadOfflineBackup,
}: DownloadSoftwareModalProps) {
  const [installing, setInstalling] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const directAppUrl = typeof window !== 'undefined' ? window.location.origin : '/';

  const handleInstallClick = async () => {
    setInstalling(true);
    try {
      const accepted = await onInstallApp();
      if (accepted) {
        onClose();
      }
    } finally {
      setInstalling(false);
    }
  };

  const handleCopyUrl = async () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(directAppUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Clipboard blocked in restricted browser contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-software-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white shrink-0">
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                aria-hidden="true"
              >
                <path
                  d="M3 12h4l2.5-6 4 12 2.5-6H21"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div className="min-w-0">
              <h2 id="download-software-title" className="text-base font-semibold text-slate-900">
                Download &amp; Install BioTrack
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Detected platform: {plan.platformLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close download software modal"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Primary Native / PWA Application Install */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 border border-teal-200 text-teal-700 shrink-0">
                {plan.mode === 'ios-safari' ? (
                  <Smartphone className="h-4.5 w-4.5" aria-hidden="true" />
                ) : (
                  <Laptop className="h-4.5 w-4.5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  Standalone Desktop &amp; Mobile Application
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                  Install BioTrack as dedicated hospital engineering software with its own desktop shortcut, offline cache, and full-screen workspace.
                </p>
              </div>
            </div>

            {isInstalled ? (
              <div className="rounded-md bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800">
                BioTrack is already installed and running as a standalone application.
              </div>
            ) : isInstallable ? (
              <button
                type="button"
                disabled={installing}
                onClick={handleInstallClick}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {installing ? 'Preparing Installer...' : 'Install BioTrack Software'}
              </button>
            ) : plan.mode === 'ios-safari' ? (
              <div className="rounded-md border border-slate-200 bg-white p-3 space-y-2 text-xs text-slate-700">
                <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Share className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  Install on iPhone or iPad (Safari)
                </p>
                <ol className="list-decimal list-inside space-y-1 text-slate-600">
                  <li>Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</li>
                  <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                  <li>Tap <strong>Add</strong> to install the BioTrack app icon.</li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-md border border-slate-200 bg-white p-3 space-y-1.5 text-xs text-slate-700">
                  <p className="font-semibold text-slate-900">
                    {plan.mode === 'embedded-preview'
                      ? 'Open Standalone Window to Install'
                      : 'Install via Browser Menu'}
                  </p>
                  <p className="text-slate-600 leading-relaxed">
                    {plan.mode === 'embedded-preview'
                      ? 'Browser security disables 1-click app installation inside embedded frames. Open BioTrack directly in a new tab, then click the Install icon in the address bar.'
                      : 'Click the Install Software icon in your browser address bar, or open the Browser Menu (⋮) and select Save and share / Apps → Install BioTrack.'}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <a
                    href={directAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Open Standalone Window
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        Link Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        Copy App Link
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Portable Local Data Snapshot Download */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Database className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
                Portable Offline Database Backup
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Download all <span className="font-mono font-medium text-slate-700 tabular-nums">{assetsCount}</span> equipment records, PMs, breakdowns, calibrations, and contracts as a local JSON archive.
              </p>
            </div>
            <button
              type="button"
              onClick={onDownloadOfflineBackup}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              Download Backup (.json)
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between px-6 py-3 border-t border-slate-200 bg-slate-50 text-xs text-slate-500">
          <span>Offline Service Worker &amp; Workbox Precaching Ready</span>
          <button
            type="button"
            onClick={onClose}
            className="font-medium text-slate-700 hover:text-slate-900"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
