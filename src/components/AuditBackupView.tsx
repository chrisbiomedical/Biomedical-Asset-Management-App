import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Cloud,
  Database,
  Download,
  FileSpreadsheet,
  HardDrive,
  History,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { getTodayISO } from '../data/mockData';
import type {
  ActivityActionType,
  ActivityLogEntry,
  Asset,
  BioTrackBackupCollections,
  BioTrackDatabaseBackup,
  BioTrackUser,
  BreakdownTicket,
  CalibrationRecord,
  CsvAssetImportResult,
  ManufacturerCallLog,
  PartOrder,
  PreventiveMaintenance,
  ServiceContract,
  UserRole,
} from '../types/biotrack';
import {
  buildDatabaseBackupPayload,
  filterActivityLogs,
  hasPermission,
  parseAssetsCsvImport,
  parseDatabaseBackupPayload,
} from '../utils/biotrackLogic';
import { saveBackupFileToWorkstation } from '../services/localDatabase';
import { downloadAssetCsvTemplate } from '../utils/exporters';

interface AuditBackupViewProps {
  assets: Asset[];
  pms: PreventiveMaintenance[];
  breakdowns: BreakdownTicket[];
  calibrations: CalibrationRecord[];
  contracts: ServiceContract[];
  partOrders: PartOrder[];
  manufacturerCalls: ManufacturerCallLog[];
  activityLogs: ActivityLogEntry[];
  users: BioTrackUser[];
  currentUser: BioTrackUser;
  userRole: UserRole;
  hospitalName?: string;
  onUpdateHospitalName?: (name: string) => void;
  onClearWorkspaceData?: () => void;
  isCloudAuthenticated: boolean;
  cloudEmail?: string | null;
  isDiskDbActive?: boolean;
  diskDbPath?: string | null;
  onSelectAsset: (assetId: string) => void;
  onRestoreBackup: (backup: BioTrackDatabaseBackup) => void;
  onBulkImportAssets: (importedAssets: Asset[]) => void;
  onNotify: (tone: 'success' | 'info' | 'error', title: string, detail?: string) => void;
}

const ACTION_TYPES: Array<'All' | ActivityActionType> = [
  'All',
  'Asset Registered',
  'Engineer Assigned',
  'Status Changed',
  'Equipment Updated',
  'PM Scheduled',
  'PM Completed',
  'Breakdown Reported',
  'Breakdown Updated',
  'Breakdown Resolved',
  'Calibration Logged',
  'Contract Added',
  'Part Ordered',
  'Part Status Updated',
  'Manufacturer Called',
];

export function AuditBackupView({
  assets,
  pms,
  breakdowns,
  calibrations,
  contracts,
  partOrders,
  manufacturerCalls,
  activityLogs,
  users,
  currentUser,
  userRole,
  hospitalName = 'BioTrack Clinical Engineering',
  onUpdateHospitalName,
  onClearWorkspaceData,
  isCloudAuthenticated,
  cloudEmail,
  isDiskDbActive = false,
  diskDbPath = null,
  onSelectAsset,
  onRestoreBackup,
  onBulkImportAssets,
  onNotify,
}: AuditBackupViewProps) {
  const [logQuery, setLogQuery] = useState('');
  const [actionFilter, setActionFilter] = useState<'All' | ActivityActionType>('All');
  const [csvPreview, setCsvPreview] = useState<CsvAssetImportResult | null>(null);
  const [backupPreview, setBackupPreview] = useState<BioTrackDatabaseBackup | null>(null);
  const [facilityDraft, setFacilityDraft] = useState(hospitalName);

  useEffect(() => {
    setFacilityDraft(hospitalName);
  }, [hospitalName]);

  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const canManageAssets = hasPermission(userRole, 'manage_assets');
  const canExport = hasPermission(userRole, 'export_reports');
  const isAdmin = userRole === 'Administrator';
  const operationalRecordCount =
    assets.length +
    pms.length +
    breakdowns.length +
    calibrations.length +
    contracts.length +
    partOrders.length +
    manufacturerCalls.length +
    activityLogs.length;

  const collectionsSnapshot: BioTrackBackupCollections = useMemo(
    () => ({
      assets,
      pms,
      breakdowns,
      calibrations,
      contracts,
      partOrders,
      manufacturerCalls,
      activityLogs,
      users,
    }),
    [
      assets,
      pms,
      breakdowns,
      calibrations,
      contracts,
      partOrders,
      manufacturerCalls,
      activityLogs,
      users,
    ],
  );

  const collectionStats = [
    { label: 'Equipment Assets', count: assets.length, path: 'assets' },
    { label: 'PM Schedules', count: pms.length, path: 'pms' },
    { label: 'Breakdown Tickets', count: breakdowns.length, path: 'breakdowns' },
    { label: 'Calibrations', count: calibrations.length, path: 'calibrations' },
    { label: 'Warranty & AMC', count: contracts.length, path: 'contracts' },
    { label: 'Spare Part Orders', count: partOrders.length, path: 'partOrders' },
    { label: 'OEM Support Calls', count: manufacturerCalls.length, path: 'manufacturerCalls' },
    { label: 'Audit Trail Logs', count: activityLogs.length, path: 'activityLogs' },
    { label: 'System Users', count: users.length, path: 'staffProfiles' },
  ];

  const totalRecords = collectionStats.reduce((sum, item) => sum + item.count, 0);

  const filteredLogs = useMemo(
    () => filterActivityLogs(activityLogs, logQuery, actionFilter),
    [activityLogs, logQuery, actionFilter],
  );

  const handleExportJsonBackup = async () => {
    const payload = buildDatabaseBackupPayload({
      collections: collectionsSnapshot,
      hospitalName,
      storageMode: isCloudAuthenticated ? 'Cloud Firestore' : 'Local Workstation Database',
      exportedBy: `${currentUser.name} (${currentUser.role})`,
    });
    const result = await saveBackupFileToWorkstation(payload);
    if (result.status === 'saved') {
      onNotify(
        'success',
        result.method === 'filesystem' ? 'Saved Database File to Disk' : 'Full JSON Backup Exported',
        `${result.fileName} (${totalRecords} total records)`,
      );
    }
  };

  const handleJsonFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseDatabaseBackupPayload(text);
      setBackupPreview(parsed);
      setCsvPreview(null);
    } catch (err) {
      onNotify(
        'error',
        'Invalid Backup File',
        err instanceof Error ? err.message : 'Unable to parse JSON backup.',
      );
    }
  };

  const handleCsvFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = parseAssetsCsvImport(text, assets, currentUser.name, getTodayISO());
      setCsvPreview(result);
      setBackupPreview(null);
      if (result.importedAssets.length === 0) {
        onNotify(
          'info',
          'No Valid Rows Found in CSV',
          result.skippedRows[0]?.reason ?? 'Review CSV formatting and try again.',
        );
      }
    } catch (err) {
      onNotify(
        'error',
        'Unable to Read CSV File',
        err instanceof Error ? err.message : 'Please select a valid UTF-8 CSV file.',
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Storage Architecture & Collection Overview */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
              {isCloudAuthenticated ? (
                <Cloud className="h-5 w-5 text-teal-700" aria-hidden="true" />
              ) : (
                <HardDrive className="h-5 w-5 text-slate-700" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Database Storage &amp; Collection Health
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {isCloudAuthenticated ? (
                  <>
                    Synchronized live with <strong className="text-slate-900">Cloud Firestore</strong>{' '}
                    ({cloudEmail ?? currentUser.email}) with IndexedDB offline cache — organization{' '}
                    <span className="font-mono text-teal-800">biotrack-main</span>.
                  </>
                ) : isDiskDbActive ? (
                  <>
                    Saving directly to <strong className="text-slate-900">Standalone Disk Database</strong>{' '}
                    {diskDbPath ? (
                      <span className="font-mono text-teal-800">{diskDbPath}</span>
                    ) : (
                      'on this computer'
                    )}
                    . Offline Service Worker &amp; IndexedDB mirror active.
                  </>
                ) : (
                  <>
                    Operating offline-ready on{' '}
                    <strong className="text-slate-900">IndexedDB Workstation Database</strong>. Sign in
                    with Google from the sidebar to sync with Cloud Firestore.
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-xs text-slate-500">Total Structured Records</div>
            <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {totalRecords}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {collectionStats.map((stat) => (
            <div
              key={stat.path}
              className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5"
            >
              <div className="text-xs text-slate-500 truncate">{stat.label}</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {stat.count}
                </span>
                <span className="font-mono text-[11px] text-slate-400 truncate">/{stat.path}</span>
              </div>
            </div>
          ))}
        </div>

        {(onUpdateHospitalName || (isAdmin && onClearWorkspaceData)) && (
          <div className="pt-4 border-t border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {onUpdateHospitalName && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const cleaned = facilityDraft.trim();
                  if (cleaned) onUpdateHospitalName(cleaned);
                }}
                className="flex flex-wrap items-center gap-2.5"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <Building2 className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  Hospital / Facility Name:
                </span>
                <input
                  type="text"
                  aria-label="Hospital or Facility Name"
                  value={facilityDraft}
                  onChange={(e) => setFacilityDraft(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:border-teal-700 focus:outline-none w-60"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 whitespace-nowrap"
                >
                  Update Facility Name
                </button>
              </form>
            )}

            {isAdmin && onClearWorkspaceData && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={operationalRecordCount === 0}
                  onClick={onClearWorkspaceData}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear All Workspace Records ({operationalRecordCount})
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* JSON Backup, Restore & Bulk CSV Asset Import */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Database Backup & Restore */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-start gap-2.5">
            <Database className="h-4 w-4 text-teal-700 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Full JSON Database Backup &amp; Restore
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Download a complete snapshot of all 9 BioTrack collections as structured JSON or restore records into the workspace.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canExport && (
              <button
                type="button"
                onClick={handleExportJsonBackup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export JSON Backup
              </button>
            )}

            {isAdmin && (
              <>
                <input
                  ref={jsonInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleJsonFileSelected}
                  className="sr-only"
                  aria-label="Upload BioTrack JSON database backup"
                />
                <button
                  type="button"
                  onClick={() => jsonInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  Restore from JSON
                </button>
              </>
            )}

            {!isAdmin && (
              <span className="text-xs text-slate-400">
                Administrator role required to restore backups.
              </span>
            )}
          </div>

          {backupPreview && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-amber-900">
                Ready to Restore Backup ({backupPreview.exportedAt.slice(0, 10)})
              </div>
              <p className="text-xs text-amber-800">
                Contains{' '}
                <strong className="font-mono">{backupPreview.counts.assets}</strong> assets,{' '}
                <strong className="font-mono">{backupPreview.counts.pms}</strong> PMs,{' '}
                <strong className="font-mono">{backupPreview.counts.breakdowns}</strong> breakdowns,{' '}
                <strong className="font-mono">{backupPreview.counts.calibrations}</strong> calibrations, and{' '}
                <strong className="font-mono">{backupPreview.counts.contracts}</strong> contracts.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onRestoreBackup(backupPreview);
                    setBackupPreview(null);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-amber-700 rounded-md hover:bg-amber-800"
                >
                  Apply Backup Now
                </button>
                <button
                  type="button"
                  onClick={() => setBackupPreview(null)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Discard
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Bulk CSV Equipment Import */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-start gap-2.5">
            <FileSpreadsheet className="h-4 w-4 text-teal-700 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Bulk CSV Equipment Onboarding
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Import multiple medical devices at once using our standard spreadsheet template. Duplicate serials or asset IDs are skipped automatically.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                const fileName = downloadAssetCsvTemplate();
                onNotify('info', 'CSV Template Downloaded', fileName);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              Download CSV Template
            </button>

            {canManageAssets && (
              <>
                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvFileSelected}
                  className="sr-only"
                  aria-label="Upload equipment CSV file"
                />
                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-800 rounded-lg hover:bg-slate-900 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Import Equipment (.csv)
                </button>
              </>
            )}
          </div>

          {csvPreview && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">
                  CSV Validation: {csvPreview.importedAssets.length} ready ·{' '}
                  {csvPreview.skippedRows.length} skipped
                </span>
              </div>
              {csvPreview.importedAssets.length > 0 && (
                <ul className="text-xs text-slate-700 space-y-1 max-h-24 overflow-y-auto">
                  {csvPreview.importedAssets.slice(0, 5).map((a) => (
                    <li key={a.id} className="truncate">
                      <span className="font-mono font-semibold text-teal-800">{a.assetCode}</span>{' '}
                      — {a.name} ({a.department})
                    </li>
                  ))}
                  {csvPreview.importedAssets.length > 5 && (
                    <li className="text-slate-500">
                      + {csvPreview.importedAssets.length - 5} more equipment rows
                    </li>
                  )}
                </ul>
              )}
              {csvPreview.skippedRows.length > 0 && (
                <ul className="text-xs text-amber-800 space-y-0.5 max-h-20 overflow-y-auto">
                  {csvPreview.skippedRows.slice(0, 3).map((row) => (
                    <li key={`${row.rowNumber}-${row.reason}`}>
                      Row {row.rowNumber}: {row.reason}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center gap-2 pt-1">
                {csvPreview.importedAssets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onBulkImportAssets(csvPreview.importedAssets);
                      setCsvPreview(null);
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 rounded-md hover:bg-teal-800"
                  >
                    Confirm Import ({csvPreview.importedAssets.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCsvPreview(null)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Close Preview
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Immutable System Activity Audit Trail */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                System Activity Audit Trail
              </h2>
              <p className="text-xs text-slate-500">
                Chronological compliance history across equipment edits, PM completions, repairs, calibrations, and parts
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative min-w-[220px]">
              <Search
                className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={logQuery}
                onChange={(e) => setLogQuery(e.target.value)}
                placeholder="Filter by Asset ID, user, or summary..."
                aria-label="Search system activity audit log"
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              />
            </div>

            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value as 'All' | ActivityActionType)}
              aria-label="Filter audit logs by action type"
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              {ACTION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type === 'All' ? 'All Actions' : type}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4 whitespace-nowrap">Timestamp</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Asset ID</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Action</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Actor</th>
                <th className="py-2.5 px-4">Summary &amp; Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredLogs.map((entry) => {
                const assetExists = assets.some((a) => a.id === entry.assetId);
                return (
                  <tr key={entry.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {entry.timestamp}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {assetExists ? (
                        <button
                          type="button"
                          onClick={() => onSelectAsset(entry.assetId)}
                          className="font-mono text-xs font-semibold text-teal-800 hover:underline"
                        >
                          {entry.assetCode}
                        </button>
                      ) : (
                        <span className="font-mono text-xs text-slate-500">{entry.assetCode}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-semibold text-slate-800 whitespace-nowrap">
                      {entry.actionType}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="text-xs font-medium text-slate-900">{entry.actorName}</div>
                      <div className="text-[11px] text-slate-500">{entry.actorRole}</div>
                    </td>
                    <td className="py-2.5 px-4 max-w-lg">
                      <div className="text-xs text-slate-800 font-medium">{entry.summary}</div>
                      {entry.details && (
                        <div className="text-xs text-slate-500 mt-0.5">{entry.details}</div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredLogs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 px-4 text-center text-sm text-slate-500">
                    No activity audit entries match the selected filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
