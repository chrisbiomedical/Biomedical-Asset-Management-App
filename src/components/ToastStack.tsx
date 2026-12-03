import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { AppToast } from '../types/biotrack';

interface ToastStackProps {
  toasts: AppToast[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Application notifications"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0 no-print"
    >
      {toasts.map((toast) => {
        const icon =
          toast.tone === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
          ) : toast.tone === 'error' ? (
            <AlertCircle className="h-4 w-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <Info className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
          );

        const borderClass =
          toast.tone === 'error'
            ? 'border-red-200 bg-red-50'
            : toast.tone === 'success'
              ? 'border-emerald-200 bg-white'
              : 'border-slate-200 bg-white';

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto rounded-lg border ${borderClass} shadow-lg px-4 py-3 flex items-start justify-between gap-3`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {icon}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">{toast.title}</p>
                {toast.detail && (
                  <p className="text-xs text-slate-600 mt-0.5 leading-snug">{toast.detail}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label={`Dismiss notification: ${toast.title}`}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
