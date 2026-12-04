import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  Laptop,
  PackageCheck,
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
  hasDesktopPackageEndpoint?: boolean;
  isDiskDbActive?: boolean;
  onClose: () => void;
  onInstallApp: () => Promise<boolean>;
  onDownloadOfflineBackup: () => void | Promise<void>;
  onDesktopPackageDownloaded?: (fileName: string) => void;
  onDesktopPackageError?: (message: string) => void;
}

export function DownloadSoftwareModal({
  open,
  plan,
  isInstallable,
  isInstalled,
  assetsCount,
  hasDesktopPackageEndpoint = true,
  isDiskDbActive = false,
  onClose,
  onInstallApp,
  onDownloadOfflineBackup,
  onDesktopPackageDownloaded,
  onDesktopPackageError,
}: DownloadSoftwareModalProps) {
  const [installing, setInstalling] = useState(false);
  const [downloadingPackage, setDownloadingPackage] = useState(false);
  const [packageError, setPackageError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPackageError(null);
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

  const handleDownloadDesktopPackage = async () => {
    setDownloadingPackage(true);
    setPackageError(null);
    try {
      const res = await fetch('/api/download/desktop-package', { cache: 'no-store' });
      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok || !contentType.includes('application/zip')) {
        throw new Error(
          'Portable desktop package download is unavailable in static-only preview. Use Open Standalone Window or Install App instead.',
        );
      }
      const blob = await res.blob();
      const fileName = 'BioTrack-Desktop-Standalone.zip';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      onDesktopPackageDownloaded?.(fileName);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to package standalone desktop software.';
      setPackageError(msg);
      onDesktopPackageError?.(msg);
    } finally {
      setDownloadingPackage(false);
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
      <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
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
                Download &amp; Install BioTrack Software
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

        <div className="p-6 space-y-4 overflow-y-auto">
          {/* Option 1: Portable Standalone Desktop Package (.zip) */}
          {isDiskDbActive ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3">
              <HardDrive className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-emerald-900 leading-relaxed">
                <p className="font-semibold">Standalone Workstation Server Active</p>
                <p className="mt-0.5 text-emerald-800">
                  BioTrack is running directly from your local standalone executable with hard-drive database persistence enabled.
                </p>
              </div>
            </div>
          ) : hasDesktopPackageEndpoint ? (
            <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white shrink-0">
                  <PackageCheck className="h-4.5 w-4.5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Offline Desktop Software Package (.zip)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                    Download the self-contained Windows, macOS &amp; Linux workstation package. Double-click <span className="font-mono text-slate-800">Start-BioTrack.bat</span> or <span className="font-mono text-slate-800">Start-BioTrack.command</span> to launch BioTrack in a dedicated desktop window with local hard-drive storage.
                  </p>
                </div>
              </div>

              {packageError && (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {packageError}
                </p>
              )}

              <button
                type="button"
                disabled={downloadingPackage}
                onClick={handleDownloadDesktopPackage}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                {downloadingPackage
                  ? 'Packaging Standalone Software...'
                  : 'Download Standalone Package (.zip)'}
              </button>
            </div>
          ) : null}

          {/* Option 2: Native / PWA Application Install */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white border border-slate-200 text-teal-700 shrink-0">
                {plan.mode === 'ios-safari' ? (
                  <Smartphone className="h-4.5 w-4.5" aria-hidden="true" />
                ) : (
                  <Laptop className="h-4.5 w-4.5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  Direct Browser App Install (PWA)
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                  Install BioTrack directly through Chrome, Edge, or Safari with a desktop shortcut, offline cache, and full-screen app window.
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
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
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
                      : 'Install via Browser Address Bar'}
                  </p>
                  <p className="text-slate-600 leading-relaxed">
                    {plan.mode === 'embedded-preview'
                      ? 'Browser security disables 1-click PWA install inside embedded frames. Open BioTrack in a dedicated window, then click the Install icon in the address bar.'
                      : 'Click the Install icon in your browser address bar, or open the Browser Menu and choose Apps -> Install BioTrack.'}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <a
                    href={directAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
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

          {/* Option 3: Portable Local Data Snapshot Download */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Database className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
                Save Workstation Database (.json)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Save all <span className="font-mono font-medium text-slate-700 tabular-nums">{assetsCount}</span> equipment records, PMs, breakdowns, calibrations, and contracts to disk.
              </p>
            </div>
            <button
              type="button"
              onClick={onDownloadOfflineBackup}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              Save Backup (.json)
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between px-6 py-3 border-t border-slate-200 bg-slate-50 text-xs text-slate-500 shrink-0">
          <span>Offline Service Worker &amp; IndexedDB Ready</span>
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
