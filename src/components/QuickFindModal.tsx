import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  FileCheck2,
  Gauge,
  Package,
  QrCode,
  Search,
  X,
} from 'lucide-react';
import type {
  Asset,
  BreakdownTicket,
  CalibrationRecord,
  GlobalSearchHit,
  PartOrder,
  ServiceContract,
} from '../types/biotrack';
import { searchGlobalEntities } from '../utils/biotrackLogic';

interface QuickFindModalProps {
  open: boolean;
  assets: Asset[];
  breakdowns: BreakdownTicket[];
  calibrations: CalibrationRecord[];
  contracts?: ServiceContract[];
  partOrders?: PartOrder[];
  onClose: () => void;
  onSelectAsset: (
    assetId: string,
    tab?: 'overview' | 'breakdowns' | 'calibration' | 'contracts' | 'parts',
  ) => void;
  onOpenQR: (asset: Asset) => void;
}

export function QuickFindModal({
  open,
  assets,
  breakdowns,
  calibrations,
  contracts = [],
  partOrders = [],
  onClose,
  onSelectAsset,
  onOpenQR,
}: QuickFindModalProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQuery('');
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const results = useMemo(
    () => searchGlobalEntities(query, { assets, breakdowns, calibrations, contracts, partOrders }),
    [query, assets, breakdowns, calibrations, contracts, partOrders],
  );

  if (!open) return null;

  const handlePickHit = (hit: GlobalSearchHit) => {
    setQuery('');
    onClose();
    const targetTab =
      hit.entityType === 'breakdown'
        ? 'breakdowns'
        : hit.entityType === 'calibration'
          ? 'calibration'
          : hit.entityType === 'contract'
            ? 'contracts'
            : hit.entityType === 'partOrder'
              ? 'parts'
              : 'overview';
    onSelectAsset(hit.assetId, targetTab);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (results.length > 0) {
      handlePickHit(results[0]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/50 p-4 pt-16 sm:pt-24 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-find-title"
    >
      <div className="w-full max-w-2xl rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <h2 id="quick-find-title" className="text-sm font-semibold text-slate-900">
              Global CMMS Search &amp; QR Asset Lookup
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              onClose();
            }}
            aria-label="Close global search modal"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 border-b border-slate-200 bg-slate-50/70">
          <label htmlFor="global-quick-find-input" className="sr-only">
            Search Asset ID, equipment name, serial number, breakdown ticket, calibration certificate, contract, or part order
          </label>
          <div className="relative">
            <Search
              className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              id="global-quick-find-input"
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Asset ID (BIO-1001), Serial #, Ticket, Cert ID, Contract, or Part Order..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none focus:ring-1 focus:ring-teal-700"
            />
          </div>
        </form>

        <div className="max-h-[55vh] overflow-y-auto divide-y divide-slate-100">
          {results.map((hit) => {
            const matchedAsset = assets.find((a) => a.id === hit.assetId);
            const typeIcon =
              hit.entityType === 'breakdown' ? (
                <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" aria-hidden="true" />
              ) : hit.entityType === 'calibration' ? (
                <Gauge className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
              ) : hit.entityType === 'contract' ? (
                <FileCheck2 className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
              ) : hit.entityType === 'partOrder' ? (
                <Package className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />
              ) : (
                <Activity className="h-4 w-4 text-slate-600 shrink-0" aria-hidden="true" />
              );

            return (
              <div
                key={hit.id}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => handlePickHit(hit)}
                  className="flex items-start gap-3 text-left min-w-0 flex-1"
                >
                  <span className="mt-0.5">{typeIcon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-teal-800">
                        {hit.code}
                      </span>
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {hit.title}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 truncate mt-0.5">{hit.subtitle}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{hit.department}</p>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-medium text-slate-600 hidden sm:inline">
                    {hit.badgeText}
                  </span>
                  {matchedAsset && hit.entityType === 'asset' && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        onClose();
                        onOpenQR(matchedAsset);
                      }}
                      title={`Print QR tag for ${matchedAsset.assetCode}`}
                      aria-label={`Open QR code for ${matchedAsset.assetCode}`}
                      className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handlePickHit(hit)}
                    aria-label={`Open record ${hit.code}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100"
                  >
                    Open
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}

          {results.length === 0 && (
            <div className="py-10 px-6 text-center text-sm text-slate-500">
              No equipment, tickets, certificates, contracts, or part orders match &ldquo;{query.trim()}&rdquo;.
            </div>
          )}
        </div>

        <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>
            Searching <strong className="font-mono text-slate-700">{assets.length}</strong> assets,{' '}
            <strong className="font-mono text-slate-700">{breakdowns.length}</strong> tickets,{' '}
            <strong className="font-mono text-slate-700">{calibrations.length}</strong> certs,{' '}
            <strong className="font-mono text-slate-700">{contracts.length}</strong> contracts,{' '}
            <strong className="font-mono text-slate-700">{partOrders.length}</strong> parts
          </span>
          <span className="hidden sm:inline font-mono">Enter to open · Esc to close</span>
        </div>
      </div>
    </div>
  );
}
