import type {
  ActivityLogEntry,
  Asset,
  BioTrackDatabaseBackup,
  BioTrackUser,
  BreakdownTicket,
  CalibrationRecord,
  ManufacturerCallLog,
  PartOrder,
  PreventiveMaintenance,
  ServiceContract,
} from '../types/biotrack';
import { exportDatabaseBackupJson } from '../utils/exporters';

export interface WorkstationSnapshot {
  assets: Asset[];
  pms: PreventiveMaintenance[];
  breakdowns: BreakdownTicket[];
  calibrations: CalibrationRecord[];
  contracts: ServiceContract[];
  partOrders: PartOrder[];
  manufacturerCalls: ManufacturerCallLog[];
  users: BioTrackUser[];
  activityLogs: ActivityLogEntry[];
  currentUserId: string;
  hospitalName?: string;
  updatedAt?: string;
}

export interface ServerWorkstationCapabilities {
  localDiskDb: boolean;
  desktopPackage: boolean;
  mode: string;
}

const IDB_NAME = 'biotrack-cmms-workstation';
const IDB_VERSION = 1;
const IDB_STORE = 'workspace';
const IDB_PRIMARY_KEY = 'primary';

export function isValidWorkstationSnapshot(candidate: unknown): candidate is WorkstationSnapshot {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Partial<WorkstationSnapshot>;
  return (
    Array.isArray(obj.assets) &&
    Array.isArray(obj.pms) &&
    Array.isArray(obj.breakdowns) &&
    Array.isArray(obj.calibrations) &&
    Array.isArray(obj.contracts) &&
    Array.isArray(obj.users) &&
    obj.users.length > 0
  );
}

export function normalizeWorkstationSnapshot(raw: WorkstationSnapshot): WorkstationSnapshot {
  return {
    assets: raw.assets,
    pms: raw.pms,
    breakdowns: raw.breakdowns,
    calibrations: raw.calibrations,
    contracts: raw.contracts,
    partOrders: Array.isArray(raw.partOrders) ? raw.partOrders : [],
    manufacturerCalls: Array.isArray(raw.manufacturerCalls) ? raw.manufacturerCalls : [],
    users: raw.users,
    activityLogs: Array.isArray(raw.activityLogs) ? raw.activityLogs : [],
    currentUserId: raw.currentUserId || raw.users[0].id,
    ...(typeof raw.hospitalName === 'string' && raw.hospitalName.trim()
      ? { hospitalName: raw.hospitalName.trim() }
      : {}),
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

function openWorkspaceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function readIndexedDbWorkspace(): Promise<WorkstationSnapshot | null> {
  try {
    const db = await openWorkspaceDb();
    try {
      const value = await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(IDB_PRIMARY_KEY);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return isValidWorkstationSnapshot(value) ? normalizeWorkstationSnapshot(value) : null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function writeIndexedDbWorkspace(snapshot: WorkstationSnapshot): Promise<boolean> {
  try {
    const db = await openWorkspaceDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.put(snapshot, IDB_PRIMARY_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return true;
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

export async function detectServerCapabilities(): Promise<ServerWorkstationCapabilities> {
  if (typeof window === 'undefined' || window.location.protocol === 'file:') {
    return { localDiskDb: false, desktopPackage: false, mode: 'portable-file' };
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3000);
    const res = await fetch('/api/health', {
      cache: 'no-store',
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) {
      return { localDiskDb: false, desktopPackage: false, mode: 'static' };
    }
    const ct = res.headers.get('content-type') ?? '';
    if (!ct.includes('application/json')) {
      return { localDiskDb: false, desktopPackage: false, mode: 'static' };
    }
    const json = (await res.json()) as {
      mode?: string;
      capabilities?: { localDiskDb?: boolean; desktopPackage?: boolean };
    };
    return {
      localDiskDb: Boolean(json.capabilities?.localDiskDb),
      desktopPackage: Boolean(json.capabilities?.desktopPackage),
      mode: json.mode || 'production',
    };
  } catch {
    return { localDiskDb: false, desktopPackage: false, mode: 'offline' };
  }
}

export async function loadServerWorkstationDb(): Promise<{
  exists: boolean;
  dbPath?: string;
  workspace: WorkstationSnapshot | null;
} | null> {
  try {
    const res = await fetch('/api/workstation-db', { cache: 'no-store' });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      exists?: boolean;
      dbPath?: string;
      workspace?: unknown;
    };
    return {
      exists: Boolean(json.exists),
      dbPath: json.dbPath,
      workspace: isValidWorkstationSnapshot(json.workspace)
        ? normalizeWorkstationSnapshot(json.workspace)
        : null,
    };
  } catch {
    return null;
  }
}

export async function saveServerWorkstationDb(snapshot: WorkstationSnapshot): Promise<boolean> {
  try {
    const res = await fetch('/api/workstation-db', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export type SaveBackupResult =
  | { status: 'saved'; fileName: string; method: 'filesystem' | 'download' }
  | { status: 'cancelled' };

interface SaveFilePickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<{
    name: string;
    createWritable: () => Promise<{
      write: (data: string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

export async function saveBackupFileToWorkstation(
  backup: BioTrackDatabaseBackup,
): Promise<SaveBackupResult> {
  const datePart = backup.exportedAt.slice(0, 10) || 'backup';
  const suggestedName = `BioTrack_Database_${datePart}.json`;
  const pickerWin = typeof window !== 'undefined' ? (window as SaveFilePickerWindow) : null;

  if (pickerWin && typeof pickerWin.showSaveFilePicker === 'function') {
    try {
      const handle = await pickerWin.showSaveFilePicker({
        suggestedName,
        types: [
          {
            description: 'BioTrack Workstation Database (.json)',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(JSON.stringify(backup, null, 2));
      await writable.close();
      return { status: 'saved', fileName: handle.name || suggestedName, method: 'filesystem' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { status: 'cancelled' };
      }
      // Fall back cleanly to Blob download if File System Access is blocked in an iframe
    }
  }

  const downloadedName = exportDatabaseBackupJson(backup);
  return { status: 'saved', fileName: downloadedName, method: 'download' };
}
