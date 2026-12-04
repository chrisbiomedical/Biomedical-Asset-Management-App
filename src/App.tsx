import { useEffect, useMemo, useRef, useState } from 'react';
import { Cloud, Download, LogIn, LogOut, Menu, QrCode, Search, X } from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { AssetDetailModal, type AssetDetailTab } from './components/AssetDetailModal';
import { AssetsView } from './components/AssetsView';
import { AuditBackupView } from './components/AuditBackupView';
import { BreakdownsView } from './components/BreakdownsView';
import { CalibrationView } from './components/CalibrationView';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ContractsView } from './components/ContractsView';
import { DashboardView } from './components/DashboardView';
import { DepartmentFloorMapView } from './components/DepartmentFloorMapView';
import { DownloadSoftwareModal } from './components/DownloadSoftwareModal';
import { MaintenanceCalendarView } from './components/MaintenanceCalendarView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PartsOrdersView } from './components/PartsOrdersView';
import { PMView } from './components/PMView';
import { QRCodeModal } from './components/QRCodeModal';
import { QuickFindModal } from './components/QuickFindModal';
import { ReportsView } from './components/ReportsView';
import { Sidebar } from './components/Sidebar';
import { ToastStack } from './components/ToastStack';
import { UsersView } from './components/UsersView';
import { usePWAInstall } from './hooks/usePWAInstall';
import {
  DEFAULT_CLEAN_ADMIN,
  DEFAULT_HOSPITAL_NAME,
  getTodayISO,
} from './data/mockData';
import { auth, googleProvider, testConnection } from './firebase';
import {
  cloudAddAsset,
  cloudAddCalibration,
  cloudAddContract,
  cloudAddUser,
  cloudAssignEngineer,
  cloudBulkAssignEngineer,
  cloudClearWorkspaceData,
  cloudCompletePM,
  cloudDeleteAsset,
  cloudDeleteBreakdown,
  cloudDeleteCalibration,
  cloudDeleteContract,
  cloudDeleteManufacturerCall,
  cloudDeletePartOrder,
  cloudDeletePM,
  cloudDeleteStaffProfile,
  cloudImportAssetsBatch,
  cloudLogManufacturerCall,
  cloudOrderPart,
  cloudReassignBreakdown,
  cloudReassignPM,
  cloudReportBreakdown,
  cloudResolveBreakdown,
  cloudRestoreBackupBatch,
  cloudSchedulePM,
  cloudToggleUserActive,
  cloudUpdateAsset,
  cloudUpdateCalibration,
  cloudUpdateContract,
  cloudUpdateManufacturerCall,
  cloudUpdatePartOrderStatus,
  cloudUpdatePM,
  cloudUpdateStaffProfile,
  cloudUpdateUserRole,
  ensureUserAndSeedCloud,
  subscribeToBioTrackCloud,
  type BioTrackCloudSnapshot,
  type CloudUserSession,
} from './services/firestoreSync';
import type {
  ActivityLogEntry,
  AppToast,
  Asset,
  BioTrackDatabaseBackup,
  BioTrackUser,
  BreakdownStatus,
  BreakdownTicket,
  CalibrationRecord,
  ConfirmDialogConfig,
  ManufacturerCallLog,
  NavSection,
  PartOrder,
  PartOrderStatus,
  PreventiveMaintenance,
  ServiceContract,
  ToastTone,
  UserRole,
} from './types/biotrack';
import {
  buildAssetUpdateAuditEntries,
  buildDatabaseBackupPayload,
  completePMTransition,
  computeDashboardMetrics,
  createActivityLogEntry,
  hasPermission,
  resolveBreakdownTransition,
} from './utils/biotrackLogic';
import {
  detectServerCapabilities,
  loadServerWorkstationDb,
  readIndexedDbWorkspace,
  saveBackupFileToWorkstation,
  saveServerWorkstationDb,
  writeIndexedDbWorkspace,
  type ServerWorkstationCapabilities,
  type WorkstationSnapshot,
} from './services/localDatabase';

const STORAGE_KEY = 'biotrack_cmms_workspace_v3';
const FACILITY_STORAGE_KEY = 'biotrack_facility_settings_v1';

interface PersistedState {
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
}

function loadHospitalName(): string {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(FACILITY_STORAGE_KEY);
      if (saved && saved.trim().length > 0) {
        return saved.trim();
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return DEFAULT_HOSPITAL_NAME;
}

function loadInitialState(): PersistedState {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (
          Array.isArray(parsed.assets) &&
          Array.isArray(parsed.pms) &&
          Array.isArray(parsed.breakdowns) &&
          Array.isArray(parsed.calibrations) &&
          Array.isArray(parsed.contracts) &&
          Array.isArray(parsed.users) &&
          parsed.users.length > 0
        ) {
          return {
            assets: parsed.assets,
            pms: parsed.pms,
            breakdowns: parsed.breakdowns,
            calibrations: parsed.calibrations,
            contracts: parsed.contracts,
            partOrders: Array.isArray(parsed.partOrders) ? parsed.partOrders : [],
            manufacturerCalls: Array.isArray(parsed.manufacturerCalls)
              ? parsed.manufacturerCalls
              : [],
            users: parsed.users,
            activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [],
            currentUserId: parsed.currentUserId ?? parsed.users[0].id,
          };
        }
      }
    } catch {
      // Fall back to clean initialized workstation workspace
    }
  }
  return {
    assets: [],
    pms: [],
    breakdowns: [],
    calibrations: [],
    contracts: [],
    partOrders: [],
    manufacturerCalls: [],
    users: [DEFAULT_CLEAN_ADMIN],
    activityLogs: [],
    currentUserId: DEFAULT_CLEAN_ADMIN.id,
  };
}

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  assets: 'Asset Inventory',
  floormap: 'Department Floor Plan',
  pm: 'Preventive Maintenance',
  calendar: 'Maintenance Calendar',
  breakdowns: 'Breakdown Management',
  calibration: 'Calibration Records',
  contracts: 'Warranty & AMC/CMC',
  parts: 'Spare Parts & OEM Support',
  reports: 'Reports & Exports',
  audit: 'Audit Trail & Database',
  users: 'User Management',
};

export default function App() {
  const [state, setState] = useState<PersistedState>(loadInitialState);
  const [hospitalName, setHospitalName] = useState<string>(loadHospitalName);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [autoOpenRegister, setAutoOpenRegister] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [selectedAssetTab, setSelectedAssetTab] = useState<AssetDetailTab>('overview');
  const [quickQrAsset, setQuickQrAsset] = useState<Asset | null>(null);
  const [quickFindOpen, setQuickFindOpen] = useState(false);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [toasts, setToasts] = useState<AppToast[]>([]);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogConfig | null>(null);
  const pwa = usePWAInstall();

  // Firebase Auth + Firestore real-time synchronization state
  const [cloudSession, setCloudSession] = useState<CloudUserSession | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [fatalFirestoreError, setFatalFirestoreError] = useState<Error | null>(null);
  const [serverCapabilities, setServerCapabilities] = useState<ServerWorkstationCapabilities>({
    localDiskDb: false,
    desktopPackage: true,
    mode: 'unknown',
  });
  const [diskDbPath, setDiskDbPath] = useState<string | null>(null);
  const localHydratedRef = useRef(false);
  const diskSyncTimerRef = useRef<number | null>(null);

  const cloudRosterRef = useRef<{
    staffProfiles: BioTrackUser[];
    userAccounts: Array<BioTrackUser & { profileId?: string }>;
  }>({ staffProfiles: [], userAccounts: [] });

  const openAssetModal = (assetId: string, tab: AssetDetailTab = 'overview') => {
    setSelectedAssetTab(tab);
    setSelectedAssetId(assetId);
  };

  // Validate Firestore server connectivity and detect standalone desktop capabilities once on boot
  useEffect(() => {
    void testConnection();
    let cancelled = false;

    const hydrateLocalPersistence = async () => {
      const caps = await detectServerCapabilities();
      if (cancelled) return;
      setServerCapabilities(caps);

      let hydratedSnapshot: WorkstationSnapshot | null = null;
      if (caps.localDiskDb) {
        const diskPayload = await loadServerWorkstationDb();
        if (cancelled) return;
        if (diskPayload?.dbPath) {
          setDiskDbPath(diskPayload.dbPath);
        }
        if (diskPayload?.exists && diskPayload.workspace) {
          hydratedSnapshot = diskPayload.workspace;
        }
      }

      if (!hydratedSnapshot) {
        const idbSnapshot = await readIndexedDbWorkspace();
        if (cancelled) return;
        if (idbSnapshot) {
          // Prefer IndexedDB when localStorage is empty or has fewer records
          const currentLocal = loadInitialState();
          const currentCount =
            currentLocal.assets.length +
            currentLocal.pms.length +
            currentLocal.breakdowns.length +
            currentLocal.calibrations.length;
          const idbCount =
            idbSnapshot.assets.length +
            idbSnapshot.pms.length +
            idbSnapshot.breakdowns.length +
            idbSnapshot.calibrations.length;
          if (idbCount > currentCount) {
            hydratedSnapshot = idbSnapshot;
          }
        }
      }

      localHydratedRef.current = true;
      if (hydratedSnapshot && !auth.currentUser) {
        setState({
          assets: hydratedSnapshot.assets,
          pms: hydratedSnapshot.pms,
          breakdowns: hydratedSnapshot.breakdowns,
          calibrations: hydratedSnapshot.calibrations,
          contracts: hydratedSnapshot.contracts,
          partOrders: hydratedSnapshot.partOrders,
          manufacturerCalls: hydratedSnapshot.manufacturerCalls,
          users: hydratedSnapshot.users,
          activityLogs: hydratedSnapshot.activityLogs,
          currentUserId: hydratedSnapshot.currentUserId,
        });
        if (hydratedSnapshot.hospitalName) {
          setHospitalName(hydratedSnapshot.hospitalName);
        }
      }
    };

    void hydrateLocalPersistence();

    return () => {
      cancelled = true;
    };
  }, []);

  // Keyboard shortcut Cmd/Ctrl+K for Quick Find and Escape to close open overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickFindOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        if (confirmDialog) {
          setConfirmDialog(null);
        } else if (quickQrAsset) {
          setQuickQrAsset(null);
        } else if (selectedAssetId) {
          setSelectedAssetId(null);
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmDialog, quickQrAsset, selectedAssetId, mobileMenuOpen]);

  // Persist local workstation state to localStorage + IndexedDB + standalone disk DB when signed out
  useEffect(() => {
    if (cloudSession) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors (IndexedDB handles unlimited capacity)
    }

    if (!localHydratedRef.current) return;

    const snapshot: WorkstationSnapshot = {
      ...state,
      hospitalName,
    };
    void writeIndexedDbWorkspace(snapshot);

    if (serverCapabilities.localDiskDb) {
      if (diskSyncTimerRef.current) {
        window.clearTimeout(diskSyncTimerRef.current);
      }
      diskSyncTimerRef.current = window.setTimeout(() => {
        void saveServerWorkstationDb(snapshot);
      }, 250);
    }

    return () => {
      if (diskSyncTimerRef.current) {
        window.clearTimeout(diskSyncTimerRef.current);
      }
    };
  }, [state, hospitalName, cloudSession, serverCapabilities.localDiskDb]);

  useEffect(() => {
    try {
      window.localStorage.setItem(FACILITY_STORAGE_KEY, hospitalName);
    } catch {
      // Ignore storage quota errors
    }
  }, [hospitalName]);

  // Listen to Firebase Auth state & attach Firestore listeners ONLY when authenticated
  useEffect(() => {
    let cloudUnsubscribe: (() => void) | null = null;
    let cancelled = false;

    const authUnsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (cloudUnsubscribe) {
        cloudUnsubscribe();
        cloudUnsubscribe = null;
      }
      cloudRosterRef.current = { staffProfiles: [], userAccounts: [] };

      if (!firebaseUser) {
        if (!cancelled) {
          setCloudSession(null);
          setAuthReady(true);
          setAuthBusy(false);
          setState(loadInitialState());
        }
        return;
      }

      setAuthBusy(true);
      setAuthNotice(null);
      try {
        const session = await ensureUserAndSeedCloud(firebaseUser);
        if (cancelled) return;
        setCloudSession(session);
        setAuthReady(true);
        setAuthBusy(false);

        setState((prev) => ({
          ...prev,
          currentUserId: session.uid,
        }));

        cloudUnsubscribe = subscribeToBioTrackCloud({
          uid: session.uid,
          isAdmin: session.isAdmin,
          onUpdate: (patch: BioTrackCloudSnapshot) => {
            if (cancelled) return;
            if (patch.staffProfiles) {
              cloudRosterRef.current.staffProfiles = patch.staffProfiles;
            }
            if (patch.userAccounts) {
              cloudRosterRef.current.userAccounts = patch.userAccounts;
            }

            setState((prev) => {
              let nextUsers = prev.users;
              if (patch.staffProfiles || patch.userAccounts) {
                const mergedMap = new Map<string, BioTrackUser>();
                for (const sp of cloudRosterRef.current.staffProfiles) {
                  mergedMap.set(sp.id, sp);
                }
                for (const ua of cloudRosterRef.current.userAccounts) {
                  mergedMap.set(ua.id, {
                    id: ua.id,
                    name: ua.name,
                    email: ua.email,
                    role: ua.role,
                    department: ua.department,
                    specialty: ua.specialty,
                    active: ua.active,
                  });
                }
                if (mergedMap.size > 0) {
                  nextUsers = Array.from(mergedMap.values());
                }
              }

              return {
                ...prev,
                assets: patch.assets ?? prev.assets,
                pms: patch.pms ?? prev.pms,
                breakdowns: patch.breakdowns ?? prev.breakdowns,
                calibrations: patch.calibrations ?? prev.calibrations,
                contracts: patch.contracts ?? prev.contracts,
                partOrders: patch.partOrders ?? prev.partOrders,
                manufacturerCalls: patch.manufacturerCalls ?? prev.manufacturerCalls,
                activityLogs: patch.activityLogs ?? prev.activityLogs,
                users: nextUsers,
              };
            });
          },
          onError: (err) => {
            if (!cancelled) {
              setFatalFirestoreError(err);
            }
          },
        });
      } catch (err) {
        if (!cancelled) {
          setAuthBusy(false);
          setAuthReady(true);
          setFatalFirestoreError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    });

    return () => {
      cancelled = true;
      authUnsub();
      if (cloudUnsubscribe) {
        cloudUnsubscribe();
      }
    };
  }, []);

  // Support QR deep-link query param: ?asset=BIO-1001
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const assetParam = params.get('asset');
    if (assetParam) {
      const found = state.assets.find(
        (a) => a.assetCode.toLowerCase() === assetParam.trim().toLowerCase(),
      );
      if (found) {
        setActiveSection('assets');
        setSelectedAssetId(found.id);
      }
    }
  }, [state.assets]);

  if (fatalFirestoreError) {
    throw fatalFirestoreError;
  }

  const fallbackCloudUser: BioTrackUser | undefined = cloudSession
    ? {
        id: cloudSession.uid,
        name: cloudSession.name,
        email: cloudSession.email,
        role: cloudSession.role,
        department: cloudSession.department,
        specialty: cloudSession.specialty,
        active: cloudSession.active,
      }
    : undefined;

  const currentUser =
    state.users.find((u) => u.id === state.currentUserId && u.active) ??
    (cloudSession
      ? state.users.find((u) => u.id === cloudSession.uid && u.active) ?? fallbackCloudUser
      : undefined) ??
    state.users[0] ??
    DEFAULT_CLEAN_ADMIN;

  const todayISO = getTodayISO();

  const metrics = useMemo(
    () =>
      computeDashboardMetrics(
        state.assets,
        state.pms,
        state.breakdowns,
        state.calibrations,
        state.contracts,
        todayISO,
      ),
    [state.assets, state.pms, state.breakdowns, state.calibrations, state.contracts, todayISO],
  );

  const selectedAsset = useMemo(
    () => state.assets.find((a) => a.id === selectedAssetId) ?? null,
    [state.assets, selectedAssetId],
  );

  const notify = (tone: ToastTone, title: string, detail?: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, title, detail }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const reportAsyncCloudError = (err: unknown) => {
    setFatalFirestoreError(err instanceof Error ? err : new Error(String(err)));
  };

  const handleUpdateHospitalName = (nextName: string) => {
    const trimmed = nextName.trim();
    if (!trimmed) return;
    setHospitalName(trimmed);
    notify('success', 'Facility Profile Updated', trimmed);
  };

  const handleRegisterFirstEquipment = () => {
    setActiveSection('assets');
    setAutoOpenRegister(true);
  };

  const handleSignInGoogle = async () => {
    setAuthBusy(true);
    setAuthNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthNotice('Google sign-in was cancelled. Records continue saving locally on this workstation.');
      } else {
        setAuthNotice(
          err instanceof Error ? err.message : 'Unable to complete Google sign-in.',
        );
      }
      setAuthBusy(false);
    }
  };

  const handleSignOutGoogle = async () => {
    setAuthBusy(true);
    setAuthNotice(null);
    try {
      await signOut(auth);
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Failed to sign out.');
      setAuthBusy(false);
    }
  };

  const handleAddAsset = (asset: Asset) => {
    const entry = createActivityLogEntry({
      assetId: asset.id,
      assetCode: asset.assetCode,
      actor: currentUser,
      actionType: 'Asset Registered',
      summary: `Registered ${asset.name} (${asset.status})`,
      details: `${asset.manufacturer} ${asset.model} · S/N ${asset.serialNumber} · ${asset.department} (${asset.location})`,
    });
    setState((prev) => ({
      ...prev,
      assets: [asset, ...prev.assets],
      activityLogs: [entry, ...prev.activityLogs],
    }));
    notify('success', `Equipment ${asset.assetCode} Registered`, asset.name);
    if (cloudSession) {
      void cloudAddAsset(asset, entry, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleUpdateAsset = (updated: Asset) => {
    const existing = state.assets.find((a) => a.id === updated.id);
    const diffLogs = existing
      ? buildAssetUpdateAuditEntries(existing, updated, currentUser)
      : [];
    setState((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => (a.id === updated.id ? updated : a)),
      activityLogs: [...diffLogs, ...prev.activityLogs],
    }));
    if (cloudSession) {
      const canReassign = hasPermission(cloudSession.role, 'assign_engineer');
      void cloudUpdateAsset(updated, diffLogs, cloudSession.uid, canReassign).catch(
        reportAsyncCloudError,
      );
    }
  };

  const handleAssignEngineer = (assetId: string, engineerName: string) => {
    const target = state.assets.find((a) => a.id === assetId);
    if (!target || target.assignedEngineer === engineerName) return;
    const entry = createActivityLogEntry({
      assetId: target.id,
      assetCode: target.assetCode,
      actor: currentUser,
      actionType: 'Engineer Assigned',
      summary: `Assigned machine from ${target.assignedEngineer || 'Unassigned'} to ${engineerName}`,
      details: `${target.department} (${target.location})`,
    });
    setState((prev) => ({
      ...prev,
      assets: prev.assets.map((a) =>
        a.id === assetId ? { ...a, assignedEngineer: engineerName } : a,
      ),
      activityLogs: [entry, ...prev.activityLogs],
    }));
    if (cloudSession) {
      void cloudAssignEngineer(assetId, engineerName, entry, cloudSession.uid).catch(
        reportAsyncCloudError,
      );
    }
  };

  const handleBulkAssignEngineer = (assetIds: string[], engineerName: string) => {
    const selectedSet = new Set(assetIds);
    const targets = state.assets.filter(
      (a) => selectedSet.has(a.id) && a.assignedEngineer !== engineerName,
    );
    if (targets.length === 0) {
      notify('info', 'No Reassignment Needed', `Selected equipment is already assigned to ${engineerName}.`);
      return;
    }
    const updates = targets.map((target) => ({
      assetId: target.id,
      engineerName,
      logEntry: createActivityLogEntry({
        assetId: target.id,
        assetCode: target.assetCode,
        actor: currentUser,
        actionType: 'Engineer Assigned',
        summary: `Assigned machine from ${target.assignedEngineer || 'Unassigned'} to ${engineerName}`,
        details: `Bulk assignment · ${target.department} (${target.location})`,
      }),
    }));
    const changedSet = new Set(updates.map((u) => u.assetId));
    setState((prev) => ({
      ...prev,
      assets: prev.assets.map((a) =>
        changedSet.has(a.id) ? { ...a, assignedEngineer: engineerName } : a,
      ),
      activityLogs: [...updates.map((u) => u.logEntry), ...prev.activityLogs],
    }));
    notify(
      'success',
      `Assigned ${updates.length} Equipment Record${updates.length === 1 ? '' : 's'}`,
      engineerName,
    );
    if (cloudSession) {
      void cloudBulkAssignEngineer(updates, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleReassignPM = (pmId: string, engineerName: string) => {
    const targetPm = state.pms.find((p) => p.id === pmId);
    if (!targetPm || targetPm.assignedEngineer === engineerName) return;
    const entry = createActivityLogEntry({
      assetId: targetPm.assetId,
      assetCode: targetPm.assetCode,
      actor: currentUser,
      actionType: 'Engineer Assigned',
      summary: `Reassigned ${targetPm.frequency} PM (${targetPm.scheduledDate}) from ${targetPm.assignedEngineer} to ${engineerName}`,
      details: `${targetPm.assetName} · ${targetPm.department}`,
    });
    setState((prev) => ({
      ...prev,
      pms: prev.pms.map((p) =>
        p.id === pmId ? { ...p, assignedEngineer: engineerName } : p,
      ),
      activityLogs: [entry, ...prev.activityLogs],
    }));
    if (cloudSession) {
      void cloudReassignPM(pmId, engineerName, entry, cloudSession.uid).catch(
        reportAsyncCloudError,
      );
    }
  };

  const handleReassignBreakdown = (ticketId: string, engineerName: string) => {
    const targetTicket = state.breakdowns.find((b) => b.id === ticketId);
    if (!targetTicket || targetTicket.assignedEngineer === engineerName) return;
    const entry = createActivityLogEntry({
      assetId: targetTicket.assetId,
      assetCode: targetTicket.assetCode,
      actor: currentUser,
      actionType: 'Engineer Assigned',
      summary: `Reassigned breakdown ${targetTicket.ticketNumber} from ${targetTicket.assignedEngineer} to ${engineerName}`,
      details: `${targetTicket.assetName} · ${targetTicket.department}`,
    });
    setState((prev) => ({
      ...prev,
      breakdowns: prev.breakdowns.map((b) =>
        b.id === ticketId ? { ...b, assignedEngineer: engineerName } : b,
      ),
      activityLogs: [entry, ...prev.activityLogs],
    }));
    if (cloudSession) {
      void cloudReassignBreakdown(ticketId, engineerName, entry, cloudSession.uid).catch(
        reportAsyncCloudError,
      );
    }
  };

  const executeDeleteAsset = (assetId: string) => {
    const deleted = state.assets.find((a) => a.id === assetId);
    const relatedIds = {
      pmIds: state.pms.filter((p) => p.assetId === assetId).map((p) => p.id),
      breakdownIds: state.breakdowns.filter((b) => b.assetId === assetId).map((b) => b.id),
      calibrationIds: state.calibrations.filter((c) => c.assetId === assetId).map((c) => c.id),
      contractIds: state.contracts.filter((c) => c.assetId === assetId).map((c) => c.id),
      partOrderIds: state.partOrders.filter((o) => o.assetId === assetId).map((o) => o.id),
      callIds: state.manufacturerCalls.filter((c) => c.assetId === assetId).map((c) => c.id),
      logIds: state.activityLogs.filter((l) => l.assetId === assetId).map((l) => l.id),
    };
    setState((prev) => ({
      ...prev,
      assets: prev.assets.filter((a) => a.id !== assetId),
      pms: prev.pms.filter((p) => p.assetId !== assetId),
      breakdowns: prev.breakdowns.filter((b) => b.assetId !== assetId),
      calibrations: prev.calibrations.filter((c) => c.assetId !== assetId),
      contracts: prev.contracts.filter((c) => c.assetId !== assetId),
      partOrders: prev.partOrders.filter((o) => o.assetId !== assetId),
      manufacturerCalls: prev.manufacturerCalls.filter((c) => c.assetId !== assetId),
      activityLogs: prev.activityLogs.filter((l) => l.assetId !== assetId),
    }));
    if (selectedAssetId === assetId) {
      setSelectedAssetId(null);
    }
    notify('info', `Deleted Equipment ${deleted?.assetCode ?? assetId}`, deleted?.name);
    if (cloudSession) {
      void cloudDeleteAsset(assetId, relatedIds).catch(reportAsyncCloudError);
    }
  };

  const handleDeleteAsset = (assetId: string) => {
    const target = state.assets.find((a) => a.id === assetId);
    if (!target) return;
    setConfirmDialog({
      title: `Delete Equipment ${target.assetCode}?`,
      message: `This will permanently remove "${target.name}" and its linked PM schedules, breakdown tickets, calibration certificates, contracts, and audit history.`,
      confirmLabel: 'Delete Equipment',
      tone: 'danger',
      onConfirm: () => executeDeleteAsset(assetId),
    });
  };

  const handleSchedulePM = (pm: PreventiveMaintenance) => {
    const entry = createActivityLogEntry({
      assetId: pm.assetId,
      assetCode: pm.assetCode,
      actor: currentUser,
      actionType: 'PM Scheduled',
      summary: `Scheduled ${pm.frequency} PM for ${pm.scheduledDate}`,
      details: `Assigned to ${pm.assignedEngineer}${pm.remarks ? ` · ${pm.remarks}` : ''}`,
    });
    setState((prev) => ({
      ...prev,
      pms: [pm, ...prev.pms],
      activityLogs: [entry, ...prev.activityLogs],
    }));
    notify('success', `PM Scheduled for ${pm.assetCode}`, `${pm.scheduledDate} · ${pm.assignedEngineer}`);
    if (cloudSession) {
      void cloudSchedulePM(pm, entry, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleUpdatePM = (updatedPm: PreventiveMaintenance) => {
    const entry = createActivityLogEntry({
      assetId: updatedPm.assetId,
      assetCode: updatedPm.assetCode,
      actor: currentUser,
      actionType: 'PM Scheduled',
      summary: `Rescheduled ${updatedPm.frequency} PM to ${updatedPm.scheduledDate}`,
      details: `Assigned to ${updatedPm.assignedEngineer} · Status ${updatedPm.status}`,
    });
    setState((prev) => ({
      ...prev,
      pms: prev.pms.map((p) => (p.id === updatedPm.id ? updatedPm : p)),
      activityLogs: [entry, ...prev.activityLogs],
    }));
    notify('success', `PM Schedule Updated (${updatedPm.assetCode})`, `${updatedPm.scheduledDate} · ${updatedPm.assignedEngineer}`);
    if (cloudSession) {
      void cloudUpdatePM(updatedPm, entry, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleDeletePM = (pmId: string) => {
    const target = state.pms.find((p) => p.id === pmId);
    if (!target) return;
    setConfirmDialog({
      title: `Delete PM Schedule for ${target.assetCode}?`,
      message: `Remove the ${target.frequency} preventive maintenance task scheduled on ${target.scheduledDate} for "${target.assetName}"?`,
      confirmLabel: 'Delete PM',
      tone: 'danger',
      onConfirm: () => {
        setState((prev) => ({
          ...prev,
          pms: prev.pms.filter((p) => p.id !== pmId),
        }));
        notify('info', `PM Schedule Removed (${target.assetCode})`);
        if (cloudSession) {
          void cloudDeletePM(pmId).catch(reportAsyncCloudError);
        }
      },
    });
  };

  const handleCompletePM = (
    pmId: string,
    completionData: {
      completedDate: string;
      remarks: string;
      partsReplaced: string;
      checklist: PreventiveMaintenance['checklist'];
    },
  ) => {
    const targetPm = state.pms.find((p) => p.id === pmId);
    if (!targetPm) return;
    const targetAsset = state.assets.find((a) => a.id === targetPm.assetId);
    const { updatedPm, updatedAsset } = completePMTransition(
      targetPm,
      targetAsset,
      completionData,
    );
    const passedCount = completionData.checklist.filter((c) => c.checked).length;
    const statusSuffix =
      targetAsset && updatedAsset && targetAsset.status !== updatedAsset.status
        ? ` · Status ${targetAsset.status} -> ${updatedAsset.status}`
        : '';
    const entry = createActivityLogEntry({
      assetId: targetPm.assetId,
      assetCode: targetPm.assetCode,
      actor: currentUser,
      actionType: 'PM Completed',
      summary: `Completed ${targetPm.frequency} PM (${passedCount}/${completionData.checklist.length} checks passed)${statusSuffix}`,
      details: `Parts: ${completionData.partsReplaced || 'None'} · Next PM: ${updatedAsset?.nextPmDate ?? 'N/A'} · ${completionData.remarks}`,
    });
    setState((prev) => ({
      ...prev,
      pms: prev.pms.map((p) => (p.id === pmId ? updatedPm : p)),
      assets: updatedAsset
        ? prev.assets.map((a) => (a.id === updatedAsset.id ? updatedAsset : a))
        : prev.assets,
      activityLogs: [entry, ...prev.activityLogs],
    }));
    if (cloudSession) {
      void cloudCompletePM(updatedPm, updatedAsset, entry, cloudSession.uid).catch(
        reportAsyncCloudError,
      );
    }
  };

  const handleReportBreakdown = (ticket: BreakdownTicket) => {
    const prevAsset = state.assets.find((a) => a.id === ticket.assetId);
    const statusTransition =
      prevAsset && prevAsset.status !== 'Under Repair'
        ? ` — ${prevAsset.status} -> Under Repair`
        : '';
    const entry = createActivityLogEntry({
      assetId: ticket.assetId,
      assetCode: ticket.assetCode,
      actor: currentUser,
      actionType: 'Breakdown Reported',
      summary: `Ticket ${ticket.ticketNumber} (${ticket.priority})${statusTransition}`,
      details: `Assigned to ${ticket.assignedEngineer} · ${ticket.faultDescription}`,
    });
    setState((prev) => ({
      ...prev,
      breakdowns: [ticket, ...prev.breakdowns],
      assets: prev.assets.map((a) =>
        a.id === ticket.assetId ? { ...a, status: 'Under Repair' } : a,
      ),
      activityLogs: [entry, ...prev.activityLogs],
    }));
    if (cloudSession) {
      void cloudReportBreakdown(ticket, entry, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleResolveBreakdown = (
    ticketId: string,
    update: {
      status: BreakdownStatus;
      diagnosis: string;
      correctiveAction: string;
      downtimeHours: number;
      assignedEngineer: string;
      resolvedDate?: string;
    },
  ) => {
    const targetTicket = state.breakdowns.find((b) => b.id === ticketId);
    if (!targetTicket) return;
    const targetAsset = state.assets.find((a) => a.id === targetTicket.assetId);
    const { updatedTicket, updatedAsset } = resolveBreakdownTransition(
      targetTicket,
      targetAsset,
      update,
    );
    const isResolved = update.status === 'Resolved';
    const statusChangeText =
      targetAsset && updatedAsset && targetAsset.status !== updatedAsset.status
        ? ` — Status restored to ${updatedAsset.status}`
        : '';
    const entry = createActivityLogEntry({
      assetId: targetTicket.assetId,
      assetCode: targetTicket.assetCode,
      actor: currentUser,
      actionType: isResolved ? 'Breakdown Resolved' : 'Breakdown Updated',
      summary: isResolved
        ? `Ticket ${targetTicket.ticketNumber} resolved (${update.downtimeHours.toFixed(1)}h downtime)${statusChangeText}`
        : `Ticket ${targetTicket.ticketNumber} updated to ${update.status} (${update.downtimeHours.toFixed(1)}h downtime)`,
      details:
        [
          update.diagnosis ? `Diagnosis: ${update.diagnosis}` : '',
          update.correctiveAction ? `Action: ${update.correctiveAction}` : '',
        ]
          .filter(Boolean)
          .join(' · ') || undefined,
    });
    setState((prev) => ({
      ...prev,
      breakdowns: prev.breakdowns.map((b) => (b.id === ticketId ? updatedTicket : b)),
      assets: updatedAsset
        ? prev.assets.map((a) => (a.id === updatedAsset.id ? updatedAsset : a))
        : prev.assets,
      activityLogs: [entry, ...prev.activityLogs],
    }));
    if (cloudSession) {
      const canReassign = hasPermission(cloudSession.role, 'assign_engineer');
      void cloudResolveBreakdown(
        updatedTicket,
        updatedAsset,
        entry,
        cloudSession.uid,
        canReassign,
      ).catch(reportAsyncCloudError);
    }
  };

  const handleDeleteBreakdown = (ticketId: string) => {
    const target = state.breakdowns.find((b) => b.id === ticketId);
    if (!target) return;
    setConfirmDialog({
      title: `Delete Breakdown Ticket ${target.ticketNumber}?`,
      message: `Permanently delete ticket ${target.ticketNumber} for ${target.assetCode} (${target.assetName})?`,
      confirmLabel: 'Delete Ticket',
      tone: 'danger',
      onConfirm: () => {
        setState((prev) => ({
          ...prev,
          breakdowns: prev.breakdowns.filter((b) => b.id !== ticketId),
        }));
        notify('info', `Breakdown Ticket ${target.ticketNumber} Deleted`);
        if (cloudSession) {
          void cloudDeleteBreakdown(ticketId).catch(reportAsyncCloudError);
        }
      },
    });
  };

  const handleAddCalibration = (record: CalibrationRecord) => {
    const prevAsset = state.assets.find((a) => a.id === record.assetId);
    const restored =
      prevAsset && record.result === 'Pass' && prevAsset.status === 'Calibration Due'
        ? ' · Status Calibration Due -> Operational'
        : '';
    const nextStatus =
      prevAsset && record.result === 'Pass' && prevAsset.status === 'Calibration Due'
        ? ('Operational' as const)
        : undefined;
    const entry = createActivityLogEntry({
      assetId: record.assetId,
      assetCode: record.assetCode,
      actor: currentUser,
      actionType: 'Calibration Logged',
      summary: `Calibration ${record.result} (${record.certificateId})${restored}`,
      details: `${record.standardUsed} · Next due ${record.dueDate} · ${record.deviationNotes}`,
    });
    setState((prev) => ({
      ...prev,
      calibrations: [record, ...prev.calibrations],
      assets: prev.assets.map((a) =>
        a.id === record.assetId
          ? {
              ...a,
              nextCalibrationDate: record.dueDate,
              status: nextStatus ?? a.status,
            }
          : a,
      ),
      activityLogs: [entry, ...prev.activityLogs],
    }));
    notify('success', `Calibration Logged (${record.certificateId})`, `${record.assetCode} · ${record.result}`);
    if (cloudSession) {
      void cloudAddCalibration(record, nextStatus, entry, cloudSession.uid).catch(
        reportAsyncCloudError,
      );
    }
  };

  const handleUpdateCalibration = (record: CalibrationRecord) => {
    const entry = createActivityLogEntry({
      assetId: record.assetId,
      assetCode: record.assetCode,
      actor: currentUser,
      actionType: 'Calibration Logged',
      summary: `Updated calibration ${record.certificateId} (${record.result})`,
      details: `${record.standardUsed} · Next due ${record.dueDate} · ${record.deviationNotes}`,
    });
    setState((prev) => ({
      ...prev,
      calibrations: prev.calibrations.map((c) => (c.id === record.id ? record : c)),
      activityLogs: [entry, ...prev.activityLogs],
    }));
    notify('success', `Calibration ${record.certificateId} Updated`, `${record.assetCode} · ${record.result}`);
    if (cloudSession) {
      void cloudUpdateCalibration(record, entry, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleDeleteCalibration = (calibrationId: string) => {
    const target = state.calibrations.find((c) => c.id === calibrationId);
    if (!target) return;
    setConfirmDialog({
      title: `Delete Calibration ${target.certificateId}?`,
      message: `Remove calibration certificate ${target.certificateId} for ${target.assetCode} (${target.assetName})?`,
      confirmLabel: 'Delete Record',
      tone: 'danger',
      onConfirm: () => {
        setState((prev) => ({
          ...prev,
          calibrations: prev.calibrations.filter((c) => c.id !== calibrationId),
        }));
        notify('info', `Calibration ${target.certificateId} Deleted`);
        if (cloudSession) {
          void cloudDeleteCalibration(calibrationId).catch(reportAsyncCloudError);
        }
      },
    });
  };

  const handleAddContract = (contract: ServiceContract) => {
    const entry = createActivityLogEntry({
      assetId: contract.assetId,
      assetCode: contract.assetCode,
      actor: currentUser,
      actionType: 'Contract Added',
      summary: `${contract.contractType} ${contract.contractNumber} added (${contract.vendor})`,
      details: `Valid ${contract.startDate} to ${contract.endDate} · $${contract.annualCost.toLocaleString()}/yr`,
    });
    setState((prev) => ({
      ...prev,
      contracts: [contract, ...prev.contracts],
      activityLogs: [entry, ...prev.activityLogs],
    }));
    notify('success', `Contract ${contract.contractNumber} Saved`, contract.vendor);
    if (cloudSession) {
      void cloudAddContract(contract, entry, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleUpdateContract = (contract: ServiceContract) => {
    const entry = createActivityLogEntry({
      assetId: contract.assetId,
      assetCode: contract.assetCode,
      actor: currentUser,
      actionType: 'Contract Added',
      summary: `Updated / Renewed ${contract.contractType} ${contract.contractNumber} (${contract.vendor})`,
      details: `Valid ${contract.startDate} to ${contract.endDate} · $${contract.annualCost.toLocaleString()}/yr`,
    });
    setState((prev) => ({
      ...prev,
      contracts: prev.contracts.map((c) => (c.id === contract.id ? contract : c)),
      activityLogs: [entry, ...prev.activityLogs],
    }));
    notify('success', `Contract ${contract.contractNumber} Updated`, `Expires ${contract.endDate}`);
    if (cloudSession) {
      void cloudUpdateContract(contract, entry, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleDeleteContract = (contractId: string) => {
    const target = state.contracts.find((c) => c.id === contractId);
    if (!target) return;
    setConfirmDialog({
      title: `Delete Contract ${target.contractNumber}?`,
      message: `Remove ${target.contractType} (${target.vendor}) linked to ${target.assetCode}?`,
      confirmLabel: 'Delete Contract',
      tone: 'danger',
      onConfirm: () => {
        setState((prev) => ({
          ...prev,
          contracts: prev.contracts.filter((c) => c.id !== contractId),
        }));
        notify('info', `Contract ${target.contractNumber} Deleted`);
        if (cloudSession) {
          void cloudDeleteContract(contractId).catch(reportAsyncCloudError);
        }
      },
    });
  };

  const handleBulkImportAssets = (importedAssets: Asset[]) => {
    if (importedAssets.length === 0) return;
    const logEntries = importedAssets.map((asset) =>
      createActivityLogEntry({
        assetId: asset.id,
        assetCode: asset.assetCode,
        actor: currentUser,
        actionType: 'Asset Registered',
        summary: `Bulk CSV imported ${asset.name} (${asset.status})`,
        details: `${asset.manufacturer} ${asset.model} · S/N ${asset.serialNumber} · ${asset.department} (${asset.location})`,
      }),
    );
    setState((prev) => ({
      ...prev,
      assets: [...importedAssets, ...prev.assets],
      activityLogs: [...logEntries, ...prev.activityLogs],
    }));
    notify(
      'success',
      `Imported ${importedAssets.length} Equipment Records`,
      cloudSession ? 'Synchronized to Cloud Firestore.' : 'Saved to Local Storage.',
    );
    if (cloudSession) {
      void cloudImportAssetsBatch(importedAssets, logEntries, cloudSession.uid).catch(
        reportAsyncCloudError,
      );
    }
  };

  const handleRequestRestoreBackup = (backup: BioTrackDatabaseBackup) => {
    setConfirmDialog({
      title: 'Restore BioTrack Database Backup?',
      message: `Apply snapshot exported ${backup.exportedAt.slice(0, 10)} (${backup.counts.assets} assets, ${backup.counts.pms} PMs, ${backup.counts.breakdowns} breakdowns, ${backup.counts.calibrations} calibrations)?`,
      confirmLabel: 'Restore Database',
      tone: 'warning',
      onConfirm: () => {
        const existingIds = {
          assetIds: new Set(state.assets.map((a) => a.id)),
          pmIds: new Set(state.pms.map((p) => p.id)),
          breakdownIds: new Set(state.breakdowns.map((b) => b.id)),
          calibrationIds: new Set(state.calibrations.map((c) => c.id)),
          contractIds: new Set(state.contracts.map((c) => c.id)),
          partOrderIds: new Set(state.partOrders.map((o) => o.id)),
          callIds: new Set(state.manufacturerCalls.map((c) => c.id)),
          logIds: new Set(state.activityLogs.map((l) => l.id)),
        };

        setState((prev) => ({
          ...prev,
          assets: backup.collections.assets,
          pms: backup.collections.pms,
          breakdowns: backup.collections.breakdowns,
          calibrations: backup.collections.calibrations,
          contracts: backup.collections.contracts,
          partOrders: backup.collections.partOrders,
          manufacturerCalls: backup.collections.manufacturerCalls,
          activityLogs:
            backup.collections.activityLogs.length > 0
              ? backup.collections.activityLogs
              : prev.activityLogs,
          users:
            backup.collections.users.length > 0 && !cloudSession
              ? backup.collections.users
              : prev.users,
        }));
        if (backup.hospitalName?.trim()) {
          setHospitalName(backup.hospitalName.trim());
        }
        notify(
          'success',
          'Database Backup Applied',
          `${backup.counts.assets} equipment records restored.`,
        );
        if (cloudSession) {
          void cloudRestoreBackupBatch(backup.collections, existingIds, cloudSession.uid).catch(
            reportAsyncCloudError,
          );
        }
      },
    });
  };

  const handleClearWorkspaceData = () => {
    const totalRecords =
      state.assets.length +
      state.pms.length +
      state.breakdowns.length +
      state.calibrations.length +
      state.contracts.length +
      state.partOrders.length +
      state.manufacturerCalls.length +
      state.activityLogs.length;

    if (totalRecords === 0) {
      notify('info', 'Workspace Already Clean', 'There are zero operational records to clear.');
      return;
    }

    setConfirmDialog({
      title: 'Clear All Operational Workspace Records?',
      message: `Permanently remove ${state.assets.length} equipment assets, ${state.pms.length} PM schedules, ${state.breakdowns.length} breakdown tickets, ${state.calibrations.length} calibration logs, ${state.contracts.length} contracts, and audit history. Your hospital profile and staff roster will be preserved.`,
      confirmLabel: 'Clear Workspace Records',
      tone: 'danger',
      onConfirm: () => {
        const snapshotIds = {
          assetIds: state.assets.map((a) => a.id),
          pmIds: state.pms.map((p) => p.id),
          breakdownIds: state.breakdowns.map((b) => b.id),
          calibrationIds: state.calibrations.map((c) => c.id),
          contractIds: state.contracts.map((c) => c.id),
          partOrderIds: state.partOrders.map((o) => o.id),
          callIds: state.manufacturerCalls.map((c) => c.id),
          logIds: state.activityLogs.map((l) => l.id),
        };

        setState((prev) => ({
          ...prev,
          assets: [],
          pms: [],
          breakdowns: [],
          calibrations: [],
          contracts: [],
          partOrders: [],
          manufacturerCalls: [],
          activityLogs: [],
        }));
        setSelectedAssetId(null);
        setQuickQrAsset(null);
        notify('info', 'Workspace Records Cleared', `${hospitalName} is ready for fresh records.`);
        if (cloudSession?.isAdmin) {
          void cloudClearWorkspaceData(snapshotIds).catch(reportAsyncCloudError);
        }
      },
    });
  };

  const handleOrderPart = (order: PartOrder) => {
    const entry = createActivityLogEntry({
      assetId: order.assetId,
      assetCode: order.assetCode,
      actor: currentUser,
      actionType: 'Part Ordered',
      summary: `Ordered ${order.quantity}× ${order.partName} (${order.orderNumber}) from ${order.manufacturer}`,
      details: `Part # ${order.partNumber} · Total $${(order.quantity * order.unitCost).toLocaleString()} · Expected delivery ${order.expectedDeliveryDate}${order.notes ? ` · ${order.notes}` : ''}`,
    });
    setState((prev) => ({
      ...prev,
      partOrders: [order, ...prev.partOrders],
      activityLogs: [entry, ...prev.activityLogs],
    }));
    if (cloudSession) {
      void cloudOrderPart(order, entry, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleUpdatePartOrderStatus = (orderId: string, status: PartOrderStatus) => {
    const target = state.partOrders.find((o) => o.id === orderId);
    if (!target || target.status === status) return;
    const entry = createActivityLogEntry({
      assetId: target.assetId,
      assetCode: target.assetCode,
      actor: currentUser,
      actionType: 'Part Status Updated',
      summary: `Part order ${target.orderNumber} (${target.partName}) updated: ${target.status} -> ${status}`,
      details: `Manufacturer: ${target.manufacturer} · Ordered by ${target.orderedBy}`,
    });
    setState((prev) => ({
      ...prev,
      partOrders: prev.partOrders.map((o) => (o.id === orderId ? { ...o, status } : o)),
      activityLogs: [entry, ...prev.activityLogs],
    }));
    if (cloudSession) {
      void cloudUpdatePartOrderStatus(orderId, status, entry, cloudSession.uid).catch(
        reportAsyncCloudError,
      );
    }
  };

  const handleLogManufacturerCall = (call: ManufacturerCallLog) => {
    const entry = createActivityLogEntry({
      assetId: call.assetId,
      assetCode: call.assetCode,
      actor: currentUser,
      actionType: 'Manufacturer Called',
      summary: `Called ${call.manufacturer} OEM Support (${call.supportPhone}) · Ref ${call.oemReferenceId}`,
      details: `${call.reason} · ${call.outcomeNotes}`,
    });
    setState((prev) => ({
      ...prev,
      manufacturerCalls: [call, ...prev.manufacturerCalls],
      activityLogs: [entry, ...prev.activityLogs],
    }));
    if (cloudSession) {
      void cloudLogManufacturerCall(call, entry, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleDeletePartOrder = (orderId: string) => {
    const target = state.partOrders.find((o) => o.id === orderId);
    if (!target) return;
    setConfirmDialog({
      title: `Delete Part Order ${target.orderNumber}?`,
      message: `Remove spare part order "${target.partName}" (${target.orderNumber}) for ${target.assetCode}?`,
      confirmLabel: 'Delete Order',
      tone: 'danger',
      onConfirm: () => {
        setState((prev) => ({
          ...prev,
          partOrders: prev.partOrders.filter((o) => o.id !== orderId),
        }));
        notify('info', `Part Order ${target.orderNumber} Deleted`);
        if (cloudSession) {
          void cloudDeletePartOrder(orderId).catch(reportAsyncCloudError);
        }
      },
    });
  };

  const handleUpdateManufacturerCall = (updatedCall: ManufacturerCallLog) => {
    setState((prev) => ({
      ...prev,
      manufacturerCalls: prev.manufacturerCalls.map((c) =>
        c.id === updatedCall.id ? updatedCall : c,
      ),
    }));
    notify('success', `OEM Call Log Updated (${updatedCall.assetCode})`, updatedCall.oemReferenceId);
    if (cloudSession) {
      void cloudUpdateManufacturerCall(updatedCall, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleDeleteManufacturerCall = (callId: string) => {
    const target = state.manufacturerCalls.find((c) => c.id === callId);
    if (!target) return;
    setConfirmDialog({
      title: `Delete OEM Call Log (${target.oemReferenceId})?`,
      message: `Remove ${target.manufacturer} support call record for ${target.assetCode} (${target.assetName})?`,
      confirmLabel: 'Delete Call Log',
      tone: 'danger',
      onConfirm: () => {
        setState((prev) => ({
          ...prev,
          manufacturerCalls: prev.manufacturerCalls.filter((c) => c.id !== callId),
        }));
        notify('info', `OEM Call Log Deleted (${target.assetCode})`);
        if (cloudSession) {
          void cloudDeleteManufacturerCall(callId).catch(reportAsyncCloudError);
        }
      },
    });
  };

  const handleAddUser = (user: BioTrackUser) => {
    setState((prev) => ({
      ...prev,
      users: [...prev.users, user],
    }));
    if (cloudSession) {
      void cloudAddUser(user, cloudSession.uid).catch(reportAsyncCloudError);
    }
  };

  const handleToggleUserActive = (userId: string) => {
    const target = state.users.find((u) => u.id === userId);
    if (!target) return;
    const nextActive = !target.active;
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === userId ? { ...u, active: nextActive } : u)),
    }));
    if (cloudSession) {
      const accountMatch = cloudRosterRef.current.userAccounts.find((ua) => ua.id === userId);
      void cloudToggleUserActive(userId, nextActive, accountMatch?.profileId).catch(
        reportAsyncCloudError,
      );
    }
  };

  const handleUpdateUserRole = (userId: string, nextRole: UserRole) => {
    const target = state.users.find((u) => u.id === userId);
    if (!target || target.role === nextRole) return;
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === userId ? { ...u, role: nextRole } : u)),
    }));
    if (cloudSession) {
      const accountMatch = cloudRosterRef.current.userAccounts.find((ua) => ua.id === userId);
      void cloudUpdateUserRole(userId, nextRole, accountMatch?.profileId).catch(
        reportAsyncCloudError,
      );
    }
  };

  const handleUpdateUserProfile = (updatedUser: BioTrackUser) => {
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === updatedUser.id ? updatedUser : u)),
    }));
    notify('success', `Staff Profile Updated`, `${updatedUser.name} · ${updatedUser.role}`);
    if (cloudSession) {
      const accountMatch = cloudRosterRef.current.userAccounts.find(
        (ua) => ua.id === updatedUser.id,
      );
      void cloudUpdateStaffProfile(
        updatedUser,
        cloudSession.uid,
        accountMatch?.profileId,
      ).catch(reportAsyncCloudError);
    }
  };

  const handleDeleteUser = (userId: string) => {
    if (userId === currentUser.id || (cloudSession && userId === cloudSession.uid)) {
      notify('info', 'Active Account Protected', 'Cannot remove the currently signed-in user.');
      return;
    }
    const target = state.users.find((u) => u.id === userId);
    if (!target) return;
    setConfirmDialog({
      title: `Remove ${target.name}?`,
      message: `Permanently remove ${target.name} (${target.role}) from the BioTrack staff roster?`,
      confirmLabel: 'Remove User',
      tone: 'danger',
      onConfirm: () => {
        setState((prev) => ({
          ...prev,
          users: prev.users.filter((u) => u.id !== userId),
        }));
        notify('info', `Removed ${target.name} from roster`);
        if (cloudSession) {
          const accountMatch = cloudRosterRef.current.userAccounts.find((ua) => ua.id === userId);
          void cloudDeleteStaffProfile(userId, accountMatch?.profileId).catch(
            reportAsyncCloudError,
          );
        }
      },
    });
  };

  const handleSwitchUser = (userId: string) => {
    setState((prev) => ({
      ...prev,
      currentUserId: userId,
    }));
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        hospitalName={hospitalName}
        currentUser={currentUser}
        openAlertsCount={metrics.openBreakdownsCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        isCloudAuthenticated={Boolean(cloudSession)}
        cloudEmail={cloudSession?.email ?? null}
        authBusy={authBusy}
        onSignInGoogle={handleSignInGoogle}
        onSignOutGoogle={handleSignOutGoogle}
        showDownloadSoftware={!pwa.isInstalled}
        onOpenDownloadSoftware={() => setDownloadModalOpen(true)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header Contract */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-md p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline">BioTrack</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {SECTION_TITLES[activeSection]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {!pwa.isInstalled && (
              <button
                type="button"
                onClick={() => setDownloadModalOpen(true)}
                aria-label="Download BioTrack Software"
                title="Download or install BioTrack software"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                <span className="hidden md:inline">Download App</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setQuickFindOpen(true)}
              aria-label="Quick Find or QR Lookup"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Search className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
              <span className="hidden sm:inline">Quick Find / QR</span>
              <span className="sm:hidden">Find</span>
              <QrCode className="h-3.5 w-3.5 text-slate-400 hidden sm:inline" aria-hidden="true" />
            </button>

            {authReady && (
              cloudSession ? (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleSignOutGoogle}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                  title={`Connected to Cloud Firestore as ${cloudSession.email}`}
                >
                  <Cloud className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                  <span className="hidden sm:inline">{cloudSession.name}</span>
                  <LogOut className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleSignInGoogle}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">
                    {authBusy ? 'Connecting...' : 'Sign in with Google'}
                  </span>
                  <span className="sm:hidden">{authBusy ? '...' : 'Sign in'}</span>
                </button>
              )
            )}
          </div>
        </header>

        {/* Main Content Viewport */}
        <main
          className={`flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-5 ${
            selectedAsset || quickQrAsset ? 'no-print' : ''
          }`}
        >
          {authNotice && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900 no-print">
              <span>{authNotice}</span>
              <button
                type="button"
                onClick={() => setAuthNotice(null)}
                aria-label="Dismiss notification"
                className="p-1 text-amber-700 hover:text-amber-900 rounded"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {activeSection === 'dashboard' && (
            <DashboardView
              metrics={metrics}
              assets={state.assets}
              pms={state.pms}
              breakdowns={state.breakdowns}
              calibrations={state.calibrations}
              contracts={state.contracts}
              partOrders={state.partOrders}
              users={state.users}
              userRole={currentUser.role}
              hospitalName={hospitalName}
              onUpdateHospitalName={handleUpdateHospitalName}
              onRegisterFirstEquipment={handleRegisterFirstEquipment}
              isCloudAuthenticated={Boolean(cloudSession)}
              onSignInGoogle={handleSignInGoogle}
              authBusy={authBusy}
              onReassignPM={handleReassignPM}
              onReassignBreakdown={handleReassignBreakdown}
              onNavigate={setActiveSection}
              onSelectAsset={(id) => openAssetModal(id, 'overview')}
              onSelectAssetTab={(id, tab) => openAssetModal(id, tab)}
              onOpenQuickQR={setQuickQrAsset}
            />
          )}

          {activeSection === 'assets' && (
            <AssetsView
              assets={state.assets}
              users={state.users}
              pms={state.pms}
              breakdowns={state.breakdowns}
              calibrations={state.calibrations}
              contracts={state.contracts}
              activityLogs={state.activityLogs}
              userRole={currentUser.role}
              onAddAsset={handleAddAsset}
              onUpdateAsset={handleUpdateAsset}
              onAssignEngineer={handleAssignEngineer}
              onBulkAssignEngineer={handleBulkAssignEngineer}
              onDeleteAsset={handleDeleteAsset}
              onSelectAsset={(id) => openAssetModal(id, 'overview')}
              onOpenQR={setQuickQrAsset}
              autoOpenRegister={autoOpenRegister}
              onConsumedAutoOpenRegister={() => setAutoOpenRegister(false)}
            />
          )}

          {activeSection === 'floormap' && (
            <DepartmentFloorMapView
              assets={state.assets}
              breakdowns={state.breakdowns}
              onSelectAsset={(id) => openAssetModal(id, 'overview')}
              onNavigate={setActiveSection}
            />
          )}

          {activeSection === 'pm' && (
            <PMView
              pms={state.pms}
              assets={state.assets}
              users={state.users}
              userRole={currentUser.role}
              onSchedulePM={handleSchedulePM}
              onUpdatePM={handleUpdatePM}
              onDeletePM={handleDeletePM}
              onCompletePM={handleCompletePM}
              onSelectAsset={(id) => openAssetModal(id, 'overview')}
            />
          )}

          {activeSection === 'calendar' && (
            <MaintenanceCalendarView
              assets={state.assets}
              pms={state.pms}
              users={state.users}
              onSelectAsset={(id) => openAssetModal(id, 'overview')}
              onNavigate={setActiveSection}
            />
          )}

          {activeSection === 'breakdowns' && (
            <BreakdownsView
              breakdowns={state.breakdowns}
              assets={state.assets}
              users={state.users}
              currentUser={currentUser}
              userRole={currentUser.role}
              onReportBreakdown={handleReportBreakdown}
              onResolveBreakdown={handleResolveBreakdown}
              onDeleteBreakdown={handleDeleteBreakdown}
              onSelectAsset={(id) => openAssetModal(id, 'overview')}
              onOpenPartsOrCallOem={(id) => openAssetModal(id, 'parts')}
            />
          )}

          {activeSection === 'calibration' && (
            <CalibrationView
              calibrations={state.calibrations}
              assets={state.assets}
              users={state.users}
              userRole={currentUser.role}
              onAddCalibration={handleAddCalibration}
              onUpdateCalibration={handleUpdateCalibration}
              onDeleteCalibration={handleDeleteCalibration}
              onSelectAsset={(id) => openAssetModal(id, 'overview')}
            />
          )}

          {activeSection === 'contracts' && (
            <ContractsView
              contracts={state.contracts}
              assets={state.assets}
              userRole={currentUser.role}
              onAddContract={handleAddContract}
              onUpdateContract={handleUpdateContract}
              onDeleteContract={handleDeleteContract}
              onSelectAsset={(id) => openAssetModal(id, 'overview')}
            />
          )}

          {activeSection === 'parts' && (
            <PartsOrdersView
              partOrders={state.partOrders}
              manufacturerCalls={state.manufacturerCalls}
              assets={state.assets}
              users={state.users}
              breakdowns={state.breakdowns}
              currentUser={currentUser}
              userRole={currentUser.role}
              onOrderPart={handleOrderPart}
              onUpdatePartOrderStatus={handleUpdatePartOrderStatus}
              onDeletePartOrder={handleDeletePartOrder}
              onLogManufacturerCall={handleLogManufacturerCall}
              onUpdateManufacturerCall={handleUpdateManufacturerCall}
              onDeleteManufacturerCall={handleDeleteManufacturerCall}
              onSelectAsset={(id) => openAssetModal(id, 'parts')}
            />
          )}

          {activeSection === 'reports' && (
            <ReportsView
              assets={state.assets}
              pms={state.pms}
              breakdowns={state.breakdowns}
              calibrations={state.calibrations}
              contracts={state.contracts}
              activityLogs={state.activityLogs}
              userRole={currentUser.role}
              hospitalName={hospitalName}
            />
          )}

          {activeSection === 'audit' && (
            <AuditBackupView
              assets={state.assets}
              pms={state.pms}
              breakdowns={state.breakdowns}
              calibrations={state.calibrations}
              contracts={state.contracts}
              partOrders={state.partOrders}
              manufacturerCalls={state.manufacturerCalls}
              activityLogs={state.activityLogs}
              users={state.users}
              currentUser={currentUser}
              userRole={currentUser.role}
              hospitalName={hospitalName}
              onUpdateHospitalName={handleUpdateHospitalName}
              onClearWorkspaceData={handleClearWorkspaceData}
              isCloudAuthenticated={Boolean(cloudSession)}
              cloudEmail={cloudSession?.email ?? null}
              isDiskDbActive={serverCapabilities.localDiskDb}
              diskDbPath={diskDbPath}
              onSelectAsset={(id) => openAssetModal(id, 'overview')}
              onRestoreBackup={handleRequestRestoreBackup}
              onBulkImportAssets={handleBulkImportAssets}
              onNotify={notify}
            />
          )}

          {activeSection === 'users' && (
            <UsersView
              users={state.users}
              currentUser={currentUser}
              isCloudAuthenticated={Boolean(cloudSession)}
              onSwitchUser={handleSwitchUser}
              onAddUser={handleAddUser}
              onToggleUserActive={handleToggleUserActive}
              onUpdateUserRole={handleUpdateUserRole}
              onUpdateUserProfile={handleUpdateUserProfile}
              onDeleteUser={handleDeleteUser}
            />
          )}
        </main>
      </div>

      {/* Asset 360 Detail Modal */}
      <AssetDetailModal
        asset={selectedAsset}
        initialTab={selectedAssetTab}
        pms={state.pms}
        breakdowns={state.breakdowns}
        calibrations={state.calibrations}
        contracts={state.contracts}
        partOrders={state.partOrders}
        allPartOrders={state.partOrders}
        manufacturerCalls={state.manufacturerCalls}
        activityLogs={state.activityLogs}
        users={state.users}
        currentUser={currentUser}
        userRole={currentUser.role}
        onAssignEngineer={handleAssignEngineer}
        onUpdateAsset={handleUpdateAsset}
        onOrderPart={handleOrderPart}
        onUpdatePartOrderStatus={handleUpdatePartOrderStatus}
        onLogManufacturerCall={handleLogManufacturerCall}
        onClose={() => setSelectedAssetId(null)}
      />

      {/* Quick QR Tag Modal */}
      <QRCodeModal
        asset={quickQrAsset}
        onClose={() => setQuickQrAsset(null)}
        onOpenAssetRecord={(id) => openAssetModal(id, 'overview')}
      />

      {/* Unified Global Search & QR Asset Lookup Modal */}
      <QuickFindModal
        open={quickFindOpen}
        assets={state.assets}
        breakdowns={state.breakdowns}
        calibrations={state.calibrations}
        contracts={state.contracts}
        partOrders={state.partOrders}
        onClose={() => setQuickFindOpen(false)}
        onSelectAsset={(id, tab = 'overview') => openAssetModal(id, tab)}
        onOpenQR={setQuickQrAsset}
      />

      {/* Download / Install BioTrack Software Modal */}
      <DownloadSoftwareModal
        open={downloadModalOpen}
        plan={pwa.plan}
        isInstallable={pwa.isInstallable}
        isInstalled={pwa.isInstalled}
        assetsCount={state.assets.length}
        hasDesktopPackageEndpoint={serverCapabilities.desktopPackage}
        isDiskDbActive={serverCapabilities.localDiskDb}
        onClose={() => setDownloadModalOpen(false)}
        onInstallApp={async () => {
          const accepted = await pwa.install();
          if (accepted) {
            notify('success', 'BioTrack Software Installed', 'Launch anytime from your desktop or home screen.');
          }
          return accepted;
        }}
        onDownloadOfflineBackup={async () => {
          const payload = buildDatabaseBackupPayload({
            collections: {
              assets: state.assets,
              pms: state.pms,
              breakdowns: state.breakdowns,
              calibrations: state.calibrations,
              contracts: state.contracts,
              partOrders: state.partOrders,
              manufacturerCalls: state.manufacturerCalls,
              activityLogs: state.activityLogs,
              users: state.users,
            },
            storageMode: cloudSession ? 'Cloud Firestore' : 'Local Workstation Database',
            hospitalName,
            exportedBy: currentUser.name,
          });
          const result = await saveBackupFileToWorkstation(payload);
          if (result.status === 'saved') {
            notify(
              'success',
              result.method === 'filesystem' ? 'Database Saved to Disk' : 'Offline Backup Downloaded',
              result.fileName,
            );
          }
        }}
        onDesktopPackageDownloaded={(fileName) => {
          notify(
            'success',
            'Standalone Desktop Package Downloaded',
            `Extract ${fileName} and run Start-BioTrack.bat or Start-BioTrack.command.`,
          );
        }}
        onDesktopPackageError={(msg) => {
          notify('info', 'Desktop Package Unavailable Here', msg);
        }}
      />

      {/* In-App Confirmation Dialog */}
      <ConfirmDialog
        config={confirmDialog}
        onCancel={() => setConfirmDialog(null)}
      />

      {/* Offline Connectivity Indicator */}
      <OfflineIndicator />

      {/* Non-blocking Toast Notifications */}
      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
