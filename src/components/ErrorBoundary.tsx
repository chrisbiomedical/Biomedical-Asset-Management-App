import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { FirestoreErrorInfo } from '../firebase';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function parseFirestoreError(err: Error): FirestoreErrorInfo | null {
  try {
    const parsed = JSON.parse(err.message) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string' && typeof parsed.operationType === 'string') {
      return parsed as FirestoreErrorInfo;
    }
  } catch {
    // Standard runtime error
  }
  return null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('BioTrack ErrorBoundary caught error:', error, info);
  }

  render() {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    const fsInfo = parseFirestoreError(error);
    const headline = fsInfo
      ? 'Cloud Database Permission or Access Error'
      : 'Unexpected Application Error';
    const detailMessage = fsInfo ? fsInfo.error : error.message;

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl shadow-sm p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-50 text-red-700 shrink-0">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-base font-semibold text-slate-900">{headline}</h1>
              <p className="mt-1 text-sm text-slate-600">{detailMessage}</p>
            </div>
          </div>

          {fsInfo && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-1">
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Operation</span>
                <span className="font-mono font-medium uppercase">{fsInfo.operationType}</span>
              </div>
              {fsInfo.path && (
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">Path</span>
                  <span className="font-mono">{fsInfo.path}</span>
                </div>
              )}
              {fsInfo.authInfo?.email && (
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500">Signed-In Account</span>
                  <span className="font-mono">{fsInfo.authInfo.email}</span>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                this.setState({ error: null });
                window.location.reload();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reload Application
            </button>
          </div>
        </div>
      </div>
    );
  }
}
