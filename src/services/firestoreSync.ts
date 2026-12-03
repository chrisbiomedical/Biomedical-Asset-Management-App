import type { User as FirebaseAuthUser } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  INITIAL_ACTIVITY_LOGS,
  INITIAL_ASSETS,
  INITIAL_BREAKDOWNS,
  INITIAL_CALIBRATIONS,
  INITIAL_CONTRACTS,
  INITIAL_MANUFACTURER_CALLS,
  INITIAL_PART_ORDERS,
  INITIAL_PMS,
  INITIAL_USERS,
} from '../data/mockData';
import type {
  ActivityLogEntry,
  Asset,
  BioTrackUser,
  BreakdownStatus,
  BreakdownTicket,
  CalibrationRecord,
  ManufacturerCallLog,
  OperationalStatus,
  PartOrder,
  PartOrderStatus,
  PreventiveMaintenance,
  ServiceContract,
  UserRole,
} from '../types/biotrack';
import { buildFirestoreError, db, handleFirestoreError, OperationType } from '../firebase';
import {
  ORG_ID,
  sanitizeActivityLogForFirestore,
  sanitizeAssetForFirestore,
  sanitizeBreakdownForFirestore,
  sanitizeCalibrationForFirestore,
  sanitizeContractForFirestore,
  sanitizeId,
  sanitizeManufacturerCallForFirestore,
  sanitizePartOrderForFirestore,
  sanitizePMForFirestore,
  sanitizeStaffProfileForFirestore,
  sanitizeUserAccountForFirestore,
} from './firestoreSanitizers';

export const BOOTSTRAP_ADMIN_EMAIL = 'chrisjijith@gmail.com';

export interface CloudUserSession {
  uid: string;
  email: string;
  name: string;
  role: UserRole;
  department: string;
  specialty: string;
  active: boolean;
  profileId: string;
  isAdmin: boolean;
}

export interface BioTrackCloudSnapshot {
  assets?: Asset[];
  pms?: PreventiveMaintenance[];
  breakdowns?: BreakdownTicket[];
  calibrations?: CalibrationRecord[];
  contracts?: ServiceContract[];
  partOrders?: PartOrder[];
  manufacturerCalls?: ManufacturerCallLog[];
  activityLogs?: ActivityLogEntry[];
  staffProfiles?: BioTrackUser[];
  userAccounts?: Array<BioTrackUser & { profileId?: string }>;
}

interface BatchWriteOp {
  type: 'set' | 'update' | 'delete';
  ref: ReturnType<typeof doc>;
  data?: Record<string, unknown>;
}

async function commitChunkedBatch(ops: BatchWriteOp[], pathLabel: string): Promise<void> {
  const CHUNK_SIZE = 420;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.type === 'set' && op.data) {
        batch.set(op.ref, op.data);
      } else if (op.type === 'update' && op.data) {
        batch.update(op.ref, op.data);
      } else if (op.type === 'delete') {
        batch.delete(op.ref);
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, pathLabel);
    }
  }
}

export async function seedCloudDatabaseIfEmpty(adminUid: string): Promise<boolean> {
  const metaRef = doc(db, 'meta', 'seedState');
  let metaSnap;
  try {
    metaSnap = await getDoc(metaRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'meta/seedState');
  }

  if (metaSnap.exists()) {
    return false;
  }

  // Batch 1: Assets MUST be committed first so child collection assetExists() checks succeed
  const assetOps: BatchWriteOp[] = INITIAL_ASSETS.map((asset) => {
    const clean = sanitizeAssetForFirestore(asset, adminUid);
    return {
      type: 'set',
      ref: doc(db, 'assets', clean.id),
      data: {
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    };
  });
  await commitChunkedBatch(assetOps, 'assets');

  // Batch 2: Dependent collections, non-PII staff roster, user accounts, and seedState marker
  const childOps: BatchWriteOp[] = [
    ...INITIAL_PMS.map((pm) => {
      const clean = sanitizePMForFirestore(pm, adminUid);
      return {
        type: 'set' as const,
        ref: doc(db, 'pms', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      };
    }),
    ...INITIAL_BREAKDOWNS.map((ticket) => {
      const clean = sanitizeBreakdownForFirestore(ticket, adminUid);
      return {
        type: 'set' as const,
        ref: doc(db, 'breakdowns', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      };
    }),
    ...INITIAL_CALIBRATIONS.map((record) => {
      const clean = sanitizeCalibrationForFirestore(record, adminUid);
      return {
        type: 'set' as const,
        ref: doc(db, 'calibrations', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      };
    }),
    ...INITIAL_CONTRACTS.map((contract) => {
      const clean = sanitizeContractForFirestore(contract, adminUid);
      return {
        type: 'set' as const,
        ref: doc(db, 'contracts', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      };
    }),
    ...INITIAL_PART_ORDERS.map((order) => {
      const clean = sanitizePartOrderForFirestore(order, adminUid);
      return {
        type: 'set' as const,
        ref: doc(db, 'partOrders', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      };
    }),
    ...INITIAL_MANUFACTURER_CALLS.map((call) => {
      const clean = sanitizeManufacturerCallForFirestore(call, adminUid);
      return {
        type: 'set' as const,
        ref: doc(db, 'manufacturerCalls', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      };
    }),
    ...INITIAL_ACTIVITY_LOGS.map((entry) => {
      const clean = sanitizeActivityLogForFirestore(entry, adminUid);
      return {
        type: 'set' as const,
        ref: doc(db, 'activityLogs', clean.id),
        data: { ...clean, createdAt: serverTimestamp() },
      };
    }),
    ...INITIAL_USERS.flatMap((user) => {
      const staff = sanitizeStaffProfileForFirestore(user, adminUid);
      const account = sanitizeUserAccountForFirestore({
        uid: staff.id,
        email: user.email,
        name: user.name,
        role: user.role,
        department: user.department,
        specialty: user.specialty,
        active: user.active,
        profileId: staff.id,
      });
      return [
        {
          type: 'set' as const,
          ref: doc(db, 'staffProfiles', staff.id),
          data: { ...staff, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
        },
        {
          type: 'set' as const,
          ref: doc(db, 'users', account.uid),
          data: { ...account, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
        },
      ];
    }),
    {
      type: 'set',
      ref: metaRef,
      data: {
        orgId: ORG_ID,
        seededByUid: sanitizeId(adminUid, 'admin'),
        version: 1,
        createdAt: serverTimestamp(),
      },
    },
  ];

  await commitChunkedBatch(childOps, 'meta/seedState');
  return true;
}

export async function ensureUserAndSeedCloud(
  firebaseUser: FirebaseAuthUser,
): Promise<CloudUserSession> {
  const uid = sanitizeId(firebaseUser.uid, 'uid');
  const email = (firebaseUser.email || '').trim().toLowerCase();
  const isBootstrapped = email === BOOTSTRAP_ADMIN_EMAIL;

  // Ensure explicit admin grant for bootstrapped admin email
  if (isBootstrapped) {
    const adminRef = doc(db, 'admins', uid);
    try {
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid,
          email: email || BOOTSTRAP_ADMIN_EMAIL,
          grantedBy: uid,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `admins/${uid}`);
    }
  }

  const userRef = doc(db, 'users', uid);
  let userSnap;
  try {
    userSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  let session: CloudUserSession;
  if (userSnap.exists()) {
    const data = userSnap.data() as Record<string, unknown>;
    const role = (data.role as UserRole) || (isBootstrapped ? 'Administrator' : 'Department User');
    const isAdminUser = isBootstrapped || (role === 'Administrator' && Boolean(data.active));
    session = {
      uid,
      email: String(data.email || email),
      name: String(data.name || firebaseUser.displayName || 'Hospital Staff'),
      role,
      department: String(data.department || 'Biomedical Engineering'),
      specialty: String(data.specialty || role),
      active: data.active !== false,
      profileId: String(data.profileId || uid),
      isAdmin: isAdminUser,
    };
  } else {
    const defaultRole: UserRole = isBootstrapped ? 'Administrator' : 'Department User';
    const defaultDepartment = isBootstrapped ? 'Biomedical Engineering' : 'Clinical Operations';
    const displayName = (firebaseUser.displayName || email.split('@')[0] || 'Hospital Staff').trim();

    const accountPayload = sanitizeUserAccountForFirestore({
      uid,
      email: email || `${uid}@hospital.org`,
      name: displayName,
      role: defaultRole,
      department: defaultDepartment,
      specialty: isBootstrapped ? 'System & CMMS Administration' : 'Clinical Equipment Reporter',
      active: true,
      profileId: uid,
    });

    const staffPayload = sanitizeStaffProfileForFirestore(
      {
        id: uid,
        name: accountPayload.name,
        role: accountPayload.role,
        department: accountPayload.department,
        specialty: accountPayload.specialty,
        active: true,
      },
      uid,
    );

    const ops: BatchWriteOp[] = [
      {
        type: 'set',
        ref: userRef,
        data: { ...accountPayload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      },
      {
        type: 'set',
        ref: doc(db, 'staffProfiles', staffPayload.id),
        data: { ...staffPayload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      },
    ];
    await commitChunkedBatch(ops, `users/${uid}`);

    session = {
      ...accountPayload,
      isAdmin: isBootstrapped || accountPayload.role === 'Administrator',
    };
  }

  if (session.isAdmin) {
    await seedCloudDatabaseIfEmpty(uid);
  }

  return session;
}

function stripFirestoreMeta<T>(docData: Record<string, unknown>): T {
  const { orgId: _org, createdByUid: _cb, createdAt: _ca, updatedAt: _ua, ...rest } = docData;
  return rest as T;
}

export function subscribeToBioTrackCloud(params: {
  uid: string;
  isAdmin: boolean;
  onUpdate: (patch: BioTrackCloudSnapshot) => void;
  onError: (err: Error) => void;
}): Unsubscribe {
  const { uid, isAdmin, onUpdate, onError } = params;
  const unsubscribes: Unsubscribe[] = [];

  const listenOrgCollection = <T>(
    colName: string,
    key: keyof BioTrackCloudSnapshot,
    transform?: (docs: Array<Record<string, unknown>>) => T[],
  ) => {
    const q = query(collection(db, colName), where('orgId', '==', ORG_ID));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const rawDocs = snapshot.docs.map((d) => d.data() as Record<string, unknown>);
        const items = transform ? transform(rawDocs) : rawDocs.map((d) => stripFirestoreMeta<T>(d));
        onUpdate({ [key]: items });
      },
      (error) => {
        onError(buildFirestoreError(error, OperationType.LIST, colName));
      },
    );
    unsubscribes.push(unsub);
  };

  listenOrgCollection<Asset>('assets', 'assets');
  listenOrgCollection<PreventiveMaintenance>('pms', 'pms');
  listenOrgCollection<BreakdownTicket>('breakdowns', 'breakdowns');
  listenOrgCollection<CalibrationRecord>('calibrations', 'calibrations');
  listenOrgCollection<ServiceContract>('contracts', 'contracts');
  listenOrgCollection<PartOrder>('partOrders', 'partOrders');
  listenOrgCollection<ManufacturerCallLog>('manufacturerCalls', 'manufacturerCalls');
  listenOrgCollection<ActivityLogEntry>('activityLogs', 'activityLogs', (docs) =>
    docs
      .map((d) => stripFirestoreMeta<ActivityLogEntry>(d))
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
  );
  listenOrgCollection<BioTrackUser>('staffProfiles', 'staffProfiles', (docs) =>
    docs.map((d) => {
      const stripped = stripFirestoreMeta<Omit<BioTrackUser, 'email'>>(d);
      return {
        ...stripped,
        email: 'directory@biotrack.local',
      };
    }),
  );

  if (isAdmin) {
    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        const accounts = snapshot.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.uid || d.id),
            name: String(data.name || 'Hospital Staff'),
            email: String(data.email || ''),
            role: data.role as UserRole,
            department: String(data.department || 'Clinical Operations'),
            specialty: String(data.specialty || ''),
            active: data.active !== false,
            profileId: String(data.profileId || data.uid || d.id),
          };
        });
        onUpdate({ userAccounts: accounts });
      },
      (error) => {
        onError(buildFirestoreError(error, OperationType.LIST, 'users'));
      },
    );
    unsubscribes.push(unsubUsers);
  } else {
    const userDocPath = `users/${uid}`;
    const unsubSelf = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        onUpdate({
          userAccounts: [
            {
              id: String(data.uid || snap.id),
              name: String(data.name || 'Hospital Staff'),
              email: String(data.email || ''),
              role: data.role as UserRole,
              department: String(data.department || 'Clinical Operations'),
              specialty: String(data.specialty || ''),
              active: data.active !== false,
              profileId: String(data.profileId || data.uid || snap.id),
            },
          ],
        });
      },
      (error) => {
        onError(buildFirestoreError(error, OperationType.GET, userDocPath));
      },
    );
    unsubscribes.push(unsubSelf);
  }

  return () => {
    for (const unsub of unsubscribes) {
      unsub();
    }
  };
}

// -----------------------------------------------------------------------------
// Cloud Mutation Operations
// -----------------------------------------------------------------------------

export async function cloudAddAsset(
  asset: Asset,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const cleanAsset = sanitizeAssetForFirestore(asset, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'set',
        ref: doc(db, 'assets', cleanAsset.id),
        data: { ...cleanAsset, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `assets/${cleanAsset.id}`,
  );
}

export async function cloudUpdateAsset(
  updated: Asset,
  diffLogs: ActivityLogEntry[],
  uid: string,
  canReassignEngineer: boolean,
): Promise<void> {
  const clean = sanitizeAssetForFirestore(updated, uid);
  const updatePayload: Record<string, unknown> = {
    assetCode: clean.assetCode,
    name: clean.name,
    category: clean.category,
    manufacturer: clean.manufacturer,
    model: clean.model,
    serialNumber: clean.serialNumber,
    department: clean.department,
    location: clean.location,
    purchaseDate: clean.purchaseDate,
    purchaseCost: clean.purchaseCost,
    expectedLifecycleYears: clean.expectedLifecycleYears,
    warrantyEnd: clean.warrantyEnd,
    status: clean.status,
    riskClass: clean.riskClass,
    lastPmDate: clean.lastPmDate,
    nextPmDate: clean.nextPmDate,
    nextCalibrationDate: clean.nextCalibrationDate,
    safetyCertificationName: clean.safetyCertificationName,
    safetyCertificationExpiry: clean.safetyCertificationExpiry,
    notes: clean.notes,
    updatedAt: serverTimestamp(),
  };
  if (canReassignEngineer) {
    updatePayload.assignedEngineer = clean.assignedEngineer;
  }

  const ops: BatchWriteOp[] = [
    {
      type: 'update',
      ref: doc(db, 'assets', clean.id),
      data: updatePayload,
    },
    ...diffLogs.map((entry) => {
      const cleanLog = sanitizeActivityLogForFirestore(entry, uid);
      return {
        type: 'set' as const,
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      };
    }),
  ];
  await commitChunkedBatch(ops, `assets/${clean.id}`);
}

export async function cloudAssignEngineer(
  assetId: string,
  engineerName: string,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const safeAssetId = sanitizeId(assetId, 'asset');
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'update',
        ref: doc(db, 'assets', safeAssetId),
        data: {
          assignedEngineer: engineerName.trim().slice(0, 120),
          updatedAt: serverTimestamp(),
        },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `assets/${safeAssetId}`,
  );
}

export async function cloudDeleteAsset(
  assetId: string,
  relatedIds: {
    pmIds: string[];
    breakdownIds: string[];
    calibrationIds: string[];
    contractIds: string[];
    partOrderIds: string[];
    callIds: string[];
    logIds: string[];
  },
): Promise<void> {
  const safeAssetId = sanitizeId(assetId, 'asset');
  const ops: BatchWriteOp[] = [
    { type: 'delete', ref: doc(db, 'assets', safeAssetId) },
    ...relatedIds.pmIds.map((id) => ({ type: 'delete' as const, ref: doc(db, 'pms', id) })),
    ...relatedIds.breakdownIds.map((id) => ({
      type: 'delete' as const,
      ref: doc(db, 'breakdowns', id),
    })),
    ...relatedIds.calibrationIds.map((id) => ({
      type: 'delete' as const,
      ref: doc(db, 'calibrations', id),
    })),
    ...relatedIds.contractIds.map((id) => ({
      type: 'delete' as const,
      ref: doc(db, 'contracts', id),
    })),
    ...relatedIds.partOrderIds.map((id) => ({
      type: 'delete' as const,
      ref: doc(db, 'partOrders', id),
    })),
    ...relatedIds.callIds.map((id) => ({
      type: 'delete' as const,
      ref: doc(db, 'manufacturerCalls', id),
    })),
    ...relatedIds.logIds.map((id) => ({
      type: 'delete' as const,
      ref: doc(db, 'activityLogs', id),
    })),
  ];
  await commitChunkedBatch(ops, `assets/${safeAssetId}`);
}

export async function cloudSchedulePM(
  pm: PreventiveMaintenance,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const cleanPm = sanitizePMForFirestore(pm, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'set',
        ref: doc(db, 'pms', cleanPm.id),
        data: { ...cleanPm, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `pms/${cleanPm.id}`,
  );
}

export async function cloudCompletePM(
  updatedPm: PreventiveMaintenance,
  updatedAsset: Asset | undefined,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const cleanPm = sanitizePMForFirestore(updatedPm, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  const ops: BatchWriteOp[] = [
    {
      type: 'update',
      ref: doc(db, 'pms', cleanPm.id),
      data: {
        completedDate: cleanPm.completedDate,
        status: cleanPm.status,
        checklist: cleanPm.checklist,
        remarks: cleanPm.remarks,
        partsReplaced: cleanPm.partsReplaced,
        updatedAt: serverTimestamp(),
      },
    },
    {
      type: 'set',
      ref: doc(db, 'activityLogs', cleanLog.id),
      data: { ...cleanLog, createdAt: serverTimestamp() },
    },
  ];
  if (updatedAsset) {
    const cleanAsset = sanitizeAssetForFirestore(updatedAsset, uid);
    ops.push({
      type: 'update',
      ref: doc(db, 'assets', cleanAsset.id),
      data: {
        lastPmDate: cleanAsset.lastPmDate,
        nextPmDate: cleanAsset.nextPmDate,
        status: cleanAsset.status,
        updatedAt: serverTimestamp(),
      },
    });
  }
  await commitChunkedBatch(ops, `pms/${cleanPm.id}`);
}

export async function cloudReassignPM(
  pmId: string,
  engineerName: string,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const safePmId = sanitizeId(pmId, 'pm');
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'update',
        ref: doc(db, 'pms', safePmId),
        data: {
          assignedEngineer: engineerName.trim().slice(0, 120),
          updatedAt: serverTimestamp(),
        },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `pms/${safePmId}`,
  );
}

export async function cloudReportBreakdown(
  ticket: BreakdownTicket,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const cleanTicket = sanitizeBreakdownForFirestore(ticket, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'set',
        ref: doc(db, 'breakdowns', cleanTicket.id),
        data: { ...cleanTicket, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      },
      {
        type: 'update',
        ref: doc(db, 'assets', cleanTicket.assetId),
        data: {
          status: 'Under Repair' as OperationalStatus,
          updatedAt: serverTimestamp(),
        },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `breakdowns/${cleanTicket.id}`,
  );
}

export async function cloudResolveBreakdown(
  updatedTicket: BreakdownTicket,
  updatedAsset: Asset | undefined,
  logEntry: ActivityLogEntry,
  uid: string,
  canReassignEngineer: boolean,
): Promise<void> {
  const cleanTicket = sanitizeBreakdownForFirestore(updatedTicket, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  const ticketUpdate: Record<string, unknown> = {
    status: cleanTicket.status as BreakdownStatus,
    diagnosis: cleanTicket.diagnosis,
    correctiveAction: cleanTicket.correctiveAction,
    downtimeHours: cleanTicket.downtimeHours,
    resolvedDate: cleanTicket.resolvedDate,
    updatedAt: serverTimestamp(),
  };
  if (canReassignEngineer) {
    ticketUpdate.assignedEngineer = cleanTicket.assignedEngineer;
  }

  const ops: BatchWriteOp[] = [
    {
      type: 'update',
      ref: doc(db, 'breakdowns', cleanTicket.id),
      data: ticketUpdate,
    },
    {
      type: 'set',
      ref: doc(db, 'activityLogs', cleanLog.id),
      data: { ...cleanLog, createdAt: serverTimestamp() },
    },
  ];
  if (updatedAsset) {
    const cleanAsset = sanitizeAssetForFirestore(updatedAsset, uid);
    ops.push({
      type: 'update',
      ref: doc(db, 'assets', cleanAsset.id),
      data: {
        status: cleanAsset.status,
        updatedAt: serverTimestamp(),
      },
    });
  }
  await commitChunkedBatch(ops, `breakdowns/${cleanTicket.id}`);
}

export async function cloudReassignBreakdown(
  ticketId: string,
  engineerName: string,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const safeTicketId = sanitizeId(ticketId, 'bd');
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'update',
        ref: doc(db, 'breakdowns', safeTicketId),
        data: {
          assignedEngineer: engineerName.trim().slice(0, 120),
          updatedAt: serverTimestamp(),
        },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `breakdowns/${safeTicketId}`,
  );
}

export async function cloudAddCalibration(
  record: CalibrationRecord,
  nextStatus: OperationalStatus | undefined,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const cleanCal = sanitizeCalibrationForFirestore(record, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  const assetUpdate: Record<string, unknown> = {
    nextCalibrationDate: cleanCal.dueDate,
    updatedAt: serverTimestamp(),
  };
  if (nextStatus) {
    assetUpdate.status = nextStatus;
  }
  await commitChunkedBatch(
    [
      {
        type: 'set',
        ref: doc(db, 'calibrations', cleanCal.id),
        data: { ...cleanCal, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      },
      {
        type: 'update',
        ref: doc(db, 'assets', cleanCal.assetId),
        data: assetUpdate,
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `calibrations/${cleanCal.id}`,
  );
}

export async function cloudAddContract(
  contract: ServiceContract,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const cleanContract = sanitizeContractForFirestore(contract, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'set',
        ref: doc(db, 'contracts', cleanContract.id),
        data: { ...cleanContract, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `contracts/${cleanContract.id}`,
  );
}

export async function cloudOrderPart(
  order: PartOrder,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const cleanOrder = sanitizePartOrderForFirestore(order, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'set',
        ref: doc(db, 'partOrders', cleanOrder.id),
        data: { ...cleanOrder, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `partOrders/${cleanOrder.id}`,
  );
}

export async function cloudUpdatePartOrderStatus(
  orderId: string,
  status: PartOrderStatus,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const safeOrderId = sanitizeId(orderId, 'po');
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'update',
        ref: doc(db, 'partOrders', safeOrderId),
        data: { status, updatedAt: serverTimestamp() },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `partOrders/${safeOrderId}`,
  );
}

export async function cloudLogManufacturerCall(
  call: ManufacturerCallLog,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const cleanCall = sanitizeManufacturerCallForFirestore(call, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'set',
        ref: doc(db, 'manufacturerCalls', cleanCall.id),
        data: { ...cleanCall, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `manufacturerCalls/${cleanCall.id}`,
  );
}

export async function cloudAddUser(user: BioTrackUser, adminUid: string): Promise<void> {
  const staff = sanitizeStaffProfileForFirestore(user, adminUid);
  const account = sanitizeUserAccountForFirestore({
    uid: staff.id,
    email: user.email,
    name: user.name,
    role: user.role,
    department: user.department,
    specialty: user.specialty,
    active: user.active,
    profileId: staff.id,
  });
  await commitChunkedBatch(
    [
      {
        type: 'set',
        ref: doc(db, 'staffProfiles', staff.id),
        data: { ...staff, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      },
      {
        type: 'set',
        ref: doc(db, 'users', account.uid),
        data: { ...account, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      },
    ],
    `users/${account.uid}`,
  );
}

export async function cloudToggleUserActive(
  userId: string,
  nextActive: boolean,
  profileId?: string,
): Promise<void> {
  const safeUid = sanitizeId(userId, 'usr');
  const safeProfileId = sanitizeId(profileId || safeUid, 'usr');
  const [userSnap, staffSnap] = await Promise.all([
    getDoc(doc(db, 'users', safeUid)),
    getDoc(doc(db, 'staffProfiles', safeProfileId)),
  ]);
  const ops: BatchWriteOp[] = [];
  if (userSnap.exists()) {
    ops.push({
      type: 'update',
      ref: doc(db, 'users', safeUid),
      data: { active: nextActive, updatedAt: serverTimestamp() },
    });
  }
  if (staffSnap.exists()) {
    ops.push({
      type: 'update',
      ref: doc(db, 'staffProfiles', safeProfileId),
      data: { active: nextActive, updatedAt: serverTimestamp() },
    });
  }
  await commitChunkedBatch(ops, `staffProfiles/${safeProfileId}`);
}

export async function cloudUpdateUserRole(
  userId: string,
  nextRole: UserRole,
  profileId?: string,
): Promise<void> {
  const safeUid = sanitizeId(userId, 'usr');
  const safeProfileId = sanitizeId(profileId || safeUid, 'usr');
  const [userSnap, staffSnap] = await Promise.all([
    getDoc(doc(db, 'users', safeUid)),
    getDoc(doc(db, 'staffProfiles', safeProfileId)),
  ]);
  const ops: BatchWriteOp[] = [];
  if (userSnap.exists()) {
    ops.push({
      type: 'update',
      ref: doc(db, 'users', safeUid),
      data: { role: nextRole, updatedAt: serverTimestamp() },
    });
  }
  if (staffSnap.exists()) {
    ops.push({
      type: 'update',
      ref: doc(db, 'staffProfiles', safeProfileId),
      data: { role: nextRole, updatedAt: serverTimestamp() },
    });
  }
  await commitChunkedBatch(ops, `staffProfiles/${safeProfileId}`);
}

export async function cloudUpdatePM(
  updatedPm: PreventiveMaintenance,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const cleanPm = sanitizePMForFirestore(updatedPm, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'update',
        ref: doc(db, 'pms', cleanPm.id),
        data: {
          assignedEngineer: cleanPm.assignedEngineer,
          scheduledDate: cleanPm.scheduledDate,
          completedDate: cleanPm.completedDate,
          status: cleanPm.status,
          checklist: cleanPm.checklist,
          remarks: cleanPm.remarks,
          partsReplaced: cleanPm.partsReplaced,
          updatedAt: serverTimestamp(),
        },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `pms/${cleanPm.id}`,
  );
}

export async function cloudDeletePM(pmId: string): Promise<void> {
  const safeId = sanitizeId(pmId, 'pm');
  await commitChunkedBatch(
    [{ type: 'delete', ref: doc(db, 'pms', safeId) }],
    `pms/${safeId}`,
  );
}

export async function cloudDeleteBreakdown(ticketId: string): Promise<void> {
  const safeId = sanitizeId(ticketId, 'bd');
  await commitChunkedBatch(
    [{ type: 'delete', ref: doc(db, 'breakdowns', safeId) }],
    `breakdowns/${safeId}`,
  );
}

export async function cloudDeleteCalibration(calibrationId: string): Promise<void> {
  const safeId = sanitizeId(calibrationId, 'cal');
  await commitChunkedBatch(
    [{ type: 'delete', ref: doc(db, 'calibrations', safeId) }],
    `calibrations/${safeId}`,
  );
}

export async function cloudUpdateContract(
  updatedContract: ServiceContract,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const cleanContract = sanitizeContractForFirestore(updatedContract, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'update',
        ref: doc(db, 'contracts', cleanContract.id),
        data: {
          contractType: cleanContract.contractType,
          vendor: cleanContract.vendor,
          contractNumber: cleanContract.contractNumber,
          startDate: cleanContract.startDate,
          endDate: cleanContract.endDate,
          annualCost: cleanContract.annualCost,
          coverageDetails: cleanContract.coverageDetails,
          contactPhone: cleanContract.contactPhone,
          updatedAt: serverTimestamp(),
        },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `contracts/${cleanContract.id}`,
  );
}

export async function cloudDeleteContract(contractId: string): Promise<void> {
  const safeId = sanitizeId(contractId, 'ctr');
  await commitChunkedBatch(
    [{ type: 'delete', ref: doc(db, 'contracts', safeId) }],
    `contracts/${safeId}`,
  );
}

export async function cloudImportAssetsBatch(
  assets: Asset[],
  logEntries: ActivityLogEntry[],
  uid: string,
): Promise<void> {
  if (assets.length === 0) return;

  // Commit Batch 1: Assets so child collection assetExists() checks succeed
  const assetOps: BatchWriteOp[] = assets.map((asset) => {
    const clean = sanitizeAssetForFirestore(asset, uid);
    return {
      type: 'set',
      ref: doc(db, 'assets', clean.id),
      data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
    };
  });
  await commitChunkedBatch(assetOps, 'assets');

  if (logEntries.length > 0) {
    const logOps: BatchWriteOp[] = logEntries.map((entry) => {
      const cleanLog = sanitizeActivityLogForFirestore(entry, uid);
      return {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      };
    });
    await commitChunkedBatch(logOps, 'activityLogs');
  }
}

export async function cloudRestoreBackupBatch(
  collections: {
    assets: Asset[];
    pms: PreventiveMaintenance[];
    breakdowns: BreakdownTicket[];
    calibrations: CalibrationRecord[];
    contracts: ServiceContract[];
    partOrders: PartOrder[];
    manufacturerCalls: ManufacturerCallLog[];
    activityLogs: ActivityLogEntry[];
  },
  existingIds: {
    assetIds: Set<string>;
    pmIds: Set<string>;
    breakdownIds: Set<string>;
    calibrationIds: Set<string>;
    contractIds: Set<string>;
    partOrderIds: Set<string>;
    callIds: Set<string>;
    logIds: Set<string>;
  },
  uid: string,
): Promise<void> {
  // Batch 1: Assets first so child assetExists() checks always pass
  const assetOps: BatchWriteOp[] = collections.assets.map((asset) => {
    const clean = sanitizeAssetForFirestore(asset, uid);
    if (existingIds.assetIds.has(clean.id)) {
      return {
        type: 'update',
        ref: doc(db, 'assets', clean.id),
        data: {
          assetCode: clean.assetCode,
          name: clean.name,
          category: clean.category,
          manufacturer: clean.manufacturer,
          model: clean.model,
          serialNumber: clean.serialNumber,
          department: clean.department,
          location: clean.location,
          assignedEngineer: clean.assignedEngineer,
          purchaseDate: clean.purchaseDate,
          purchaseCost: clean.purchaseCost,
          expectedLifecycleYears: clean.expectedLifecycleYears,
          warrantyEnd: clean.warrantyEnd,
          status: clean.status,
          riskClass: clean.riskClass,
          lastPmDate: clean.lastPmDate,
          nextPmDate: clean.nextPmDate,
          nextCalibrationDate: clean.nextCalibrationDate,
          safetyCertificationName: clean.safetyCertificationName,
          safetyCertificationExpiry: clean.safetyCertificationExpiry,
          notes: clean.notes,
          updatedAt: serverTimestamp(),
        },
      };
    }
    return {
      type: 'set',
      ref: doc(db, 'assets', clean.id),
      data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
    };
  });
  await commitChunkedBatch(assetOps, 'assets');

  // Batch 2: Child collections (respecting immutable logs and exact allowed update fields)
  const validAssetIdSet = new Set([
    ...existingIds.assetIds,
    ...collections.assets.map((a) => sanitizeId(a.id, 'asset')),
  ]);

  const childOps: BatchWriteOp[] = [];

  for (const pm of collections.pms) {
    const clean = sanitizePMForFirestore(pm, uid);
    if (!validAssetIdSet.has(clean.assetId)) continue;
    if (existingIds.pmIds.has(clean.id)) {
      childOps.push({
        type: 'update',
        ref: doc(db, 'pms', clean.id),
        data: {
          assignedEngineer: clean.assignedEngineer,
          scheduledDate: clean.scheduledDate,
          completedDate: clean.completedDate,
          status: clean.status,
          checklist: clean.checklist,
          remarks: clean.remarks,
          partsReplaced: clean.partsReplaced,
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      childOps.push({
        type: 'set',
        ref: doc(db, 'pms', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      });
    }
  }

  for (const bd of collections.breakdowns) {
    const clean = sanitizeBreakdownForFirestore(bd, uid);
    if (!validAssetIdSet.has(clean.assetId)) continue;
    if (existingIds.breakdownIds.has(clean.id)) {
      childOps.push({
        type: 'update',
        ref: doc(db, 'breakdowns', clean.id),
        data: {
          status: clean.status,
          diagnosis: clean.diagnosis,
          correctiveAction: clean.correctiveAction,
          downtimeHours: clean.downtimeHours,
          assignedEngineer: clean.assignedEngineer,
          resolvedDate: clean.resolvedDate,
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      childOps.push({
        type: 'set',
        ref: doc(db, 'breakdowns', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      });
    }
  }

  for (const cal of collections.calibrations) {
    const clean = sanitizeCalibrationForFirestore(cal, uid);
    if (!validAssetIdSet.has(clean.assetId)) continue;
    if (existingIds.calibrationIds.has(clean.id)) {
      childOps.push({
        type: 'update',
        ref: doc(db, 'calibrations', clean.id),
        data: {
          calibrationDate: clean.calibrationDate,
          dueDate: clean.dueDate,
          performedBy: clean.performedBy,
          standardUsed: clean.standardUsed,
          result: clean.result,
          deviationNotes: clean.deviationNotes,
          certificateId: clean.certificateId,
          certificateFileName: clean.certificateFileName,
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      childOps.push({
        type: 'set',
        ref: doc(db, 'calibrations', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      });
    }
  }

  for (const ctr of collections.contracts) {
    const clean = sanitizeContractForFirestore(ctr, uid);
    if (!validAssetIdSet.has(clean.assetId)) continue;
    if (existingIds.contractIds.has(clean.id)) {
      childOps.push({
        type: 'update',
        ref: doc(db, 'contracts', clean.id),
        data: {
          contractType: clean.contractType,
          vendor: clean.vendor,
          contractNumber: clean.contractNumber,
          startDate: clean.startDate,
          endDate: clean.endDate,
          annualCost: clean.annualCost,
          coverageDetails: clean.coverageDetails,
          contactPhone: clean.contactPhone,
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      childOps.push({
        type: 'set',
        ref: doc(db, 'contracts', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      });
    }
  }

  for (const po of collections.partOrders) {
    const clean = sanitizePartOrderForFirestore(po, uid);
    if (!validAssetIdSet.has(clean.assetId)) continue;
    if (existingIds.partOrderIds.has(clean.id)) {
      childOps.push({
        type: 'update',
        ref: doc(db, 'partOrders', clean.id),
        data: {
          status: clean.status,
          notes: clean.notes,
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      childOps.push({
        type: 'set',
        ref: doc(db, 'partOrders', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      });
    }
  }

  for (const call of collections.manufacturerCalls) {
    const clean = sanitizeManufacturerCallForFirestore(call, uid);
    if (!validAssetIdSet.has(clean.assetId)) continue;
    if (existingIds.callIds.has(clean.id)) {
      childOps.push({
        type: 'update',
        ref: doc(db, 'manufacturerCalls', clean.id),
        data: {
          outcomeNotes: clean.outcomeNotes,
          oemReferenceId: clean.oemReferenceId,
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      childOps.push({
        type: 'set',
        ref: doc(db, 'manufacturerCalls', clean.id),
        data: { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
      });
    }
  }

  // Activity logs are immutable in firestore.rules (allow update: if false) — only create missing IDs
  for (const log of collections.activityLogs) {
    const clean = sanitizeActivityLogForFirestore(log, uid);
    if (!validAssetIdSet.has(clean.assetId)) continue;
    if (!existingIds.logIds.has(clean.id)) {
      childOps.push({
        type: 'set',
        ref: doc(db, 'activityLogs', clean.id),
        data: { ...clean, createdAt: serverTimestamp() },
      });
    }
  }

  if (childOps.length > 0) {
    await commitChunkedBatch(childOps, 'restoreBackup');
  }
}

export async function cloudBulkAssignEngineer(
  updates: Array<{ assetId: string; engineerName: string; logEntry: ActivityLogEntry }>,
  uid: string,
): Promise<void> {
  if (updates.length === 0) return;
  const ops: BatchWriteOp[] = [];
  for (const item of updates) {
    const safeAssetId = sanitizeId(item.assetId, 'asset');
    const cleanLog = sanitizeActivityLogForFirestore(item.logEntry, uid);
    ops.push({
      type: 'update',
      ref: doc(db, 'assets', safeAssetId),
      data: {
        assignedEngineer: item.engineerName.trim().slice(0, 120),
        updatedAt: serverTimestamp(),
      },
    });
    ops.push({
      type: 'set',
      ref: doc(db, 'activityLogs', cleanLog.id),
      data: { ...cleanLog, createdAt: serverTimestamp() },
    });
  }
  await commitChunkedBatch(ops, 'assets');
}

export async function cloudUpdateCalibration(
  updatedRecord: CalibrationRecord,
  logEntry: ActivityLogEntry,
  uid: string,
): Promise<void> {
  const cleanCal = sanitizeCalibrationForFirestore(updatedRecord, uid);
  const cleanLog = sanitizeActivityLogForFirestore(logEntry, uid);
  await commitChunkedBatch(
    [
      {
        type: 'update',
        ref: doc(db, 'calibrations', cleanCal.id),
        data: {
          calibrationDate: cleanCal.calibrationDate,
          dueDate: cleanCal.dueDate,
          performedBy: cleanCal.performedBy,
          standardUsed: cleanCal.standardUsed,
          result: cleanCal.result,
          deviationNotes: cleanCal.deviationNotes,
          certificateId: cleanCal.certificateId,
          certificateFileName: cleanCal.certificateFileName,
          updatedAt: serverTimestamp(),
        },
      },
      {
        type: 'set',
        ref: doc(db, 'activityLogs', cleanLog.id),
        data: { ...cleanLog, createdAt: serverTimestamp() },
      },
    ],
    `calibrations/${cleanCal.id}`,
  );
}

export async function cloudUpdateManufacturerCall(
  updatedCall: ManufacturerCallLog,
  uid: string,
): Promise<void> {
  const cleanCall = sanitizeManufacturerCallForFirestore(updatedCall, uid);
  await commitChunkedBatch(
    [
      {
        type: 'update',
        ref: doc(db, 'manufacturerCalls', cleanCall.id),
        data: {
          outcomeNotes: cleanCall.outcomeNotes,
          oemReferenceId: cleanCall.oemReferenceId,
          updatedAt: serverTimestamp(),
        },
      },
    ],
    `manufacturerCalls/${cleanCall.id}`,
  );
}

export async function cloudDeletePartOrder(orderId: string): Promise<void> {
  const safeId = sanitizeId(orderId, 'po');
  await commitChunkedBatch(
    [{ type: 'delete', ref: doc(db, 'partOrders', safeId) }],
    `partOrders/${safeId}`,
  );
}

export async function cloudDeleteManufacturerCall(callId: string): Promise<void> {
  const safeId = sanitizeId(callId, 'call');
  await commitChunkedBatch(
    [{ type: 'delete', ref: doc(db, 'manufacturerCalls', safeId) }],
    `manufacturerCalls/${safeId}`,
  );
}

export async function cloudUpdateStaffProfile(
  user: BioTrackUser,
  uid: string,
  profileId?: string,
): Promise<void> {
  const safeUid = sanitizeId(user.id, 'usr');
  const safeProfileId = sanitizeId(profileId || safeUid, 'usr');
  const cleanStaff = sanitizeStaffProfileForFirestore(user, uid);
  const [userSnap, staffSnap] = await Promise.all([
    getDoc(doc(db, 'users', safeUid)),
    getDoc(doc(db, 'staffProfiles', safeProfileId)),
  ]);
  const ops: BatchWriteOp[] = [];
  if (userSnap.exists()) {
    ops.push({
      type: 'update',
      ref: doc(db, 'users', safeUid),
      data: {
        name: cleanStaff.name,
        role: cleanStaff.role,
        department: cleanStaff.department,
        specialty: cleanStaff.specialty,
        active: cleanStaff.active,
        updatedAt: serverTimestamp(),
      },
    });
  }
  if (staffSnap.exists()) {
    ops.push({
      type: 'update',
      ref: doc(db, 'staffProfiles', safeProfileId),
      data: {
        name: cleanStaff.name,
        role: cleanStaff.role,
        department: cleanStaff.department,
        specialty: cleanStaff.specialty,
        active: cleanStaff.active,
        updatedAt: serverTimestamp(),
      },
    });
  }
  await commitChunkedBatch(ops, `staffProfiles/${safeProfileId}`);
}

export async function cloudDeleteStaffProfile(userId: string, profileId?: string): Promise<void> {
  const safeUid = sanitizeId(userId, 'usr');
  const safeProfileId = sanitizeId(profileId || safeUid, 'usr');
  const [userSnap, staffSnap] = await Promise.all([
    getDoc(doc(db, 'users', safeUid)),
    getDoc(doc(db, 'staffProfiles', safeProfileId)),
  ]);
  const ops: BatchWriteOp[] = [];
  if (userSnap.exists()) {
    ops.push({ type: 'delete', ref: doc(db, 'users', safeUid) });
  }
  if (staffSnap.exists()) {
    ops.push({ type: 'delete', ref: doc(db, 'staffProfiles', safeProfileId) });
  }
  await commitChunkedBatch(ops, `staffProfiles/${safeProfileId}`);
}

