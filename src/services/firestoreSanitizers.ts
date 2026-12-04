import type {
  ActivityActionType,
  ActivityLogEntry,
  Asset,
  BioTrackUser,
  BreakdownPriority,
  BreakdownStatus,
  BreakdownTicket,
  CalibrationRecord,
  CalibrationResult,
  ContractType,
  ManufacturerCallLog,
  OperationalStatus,
  PartOrder,
  PartOrderStatus,
  PMFrequency,
  PMStatus,
  PreventiveMaintenance,
  RiskClass,
  ServiceContract,
  UserRole,
} from '../types/biotrack';

export const ORG_ID = 'biotrack-main' as const;

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export const MAX_FIELD_LIMITS = {
  id: 128,
  assetCode: 32,
  ticketNumber: 32,
  orderNumber: 32,
  name: 160,
  category: 80,
  manufacturer: 120,
  model: 120,
  serialNumber: 100,
  department: 80,
  location: 160,
  engineerName: 120,
  standardUsed: 200,
  certificateId: 80,
  certificateFileName: 160,
  vendor: 120,
  contractNumber: 64,
  coverageDetails: 500,
  contactPhone: 40,
  partName: 160,
  partNumber: 80,
  oemReferenceId: 80,
  reason: 300,
  summary: 300,
  notes: 1000,
  partsReplaced: 300,
  email: 160,
  specialty: 160,
  checklistItems: 30,
  checklistLabel: 240,
  safetyCertName: 160,
} as const;

const VALID_OPERATIONAL_STATUSES: OperationalStatus[] = [
  'Operational',
  'Under Repair',
  'Under Maintenance',
  'Calibration Due',
  'Out of Service',
];

const VALID_RISK_CLASSES: RiskClass[] = ['High', 'Medium', 'Low'];
const VALID_PM_FREQUENCIES: PMFrequency[] = ['Quarterly', 'Semi-Annual', 'Annual'];
const VALID_PM_STATUSES: PMStatus[] = ['Scheduled', 'In Progress', 'Completed', 'Overdue'];
const VALID_PRIORITIES: BreakdownPriority[] = ['Critical', 'High', 'Medium', 'Low'];
const VALID_BREAKDOWN_STATUSES: BreakdownStatus[] = ['Open', 'In Progress', 'Awaiting Parts', 'Resolved'];
const VALID_CAL_RESULTS: CalibrationResult[] = ['Pass', 'Fail', 'Conditional'];
const VALID_CONTRACT_TYPES: ContractType[] = ['Manufacturer Warranty', 'AMC', 'CMC'];
const VALID_PART_STATUSES: PartOrderStatus[] = ['Ordered', 'Shipped', 'Delivered', 'Cancelled'];
const VALID_ROLES: UserRole[] = [
  'Administrator',
  'Biomedical Engineer',
  'Supervisor',
  'Department User',
];
const VALID_ACTION_TYPES: ActivityActionType[] = [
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

export function sanitizeId(raw: string, fallbackPrefix = 'rec'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, MAX_FIELD_LIMITS.id);
  if (cleaned.length >= 1 && ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now()}`;
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const str = typeof val === 'string' ? val.trim() : '';
  const resolved = str.length > 0 ? str : fallback;
  return resolved.slice(0, maxLen);
}

function clampDateISO(val: unknown, fallback = '2026-11-19'): string {
  const str = typeof val === 'string' ? val.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }
  return fallback;
}

function clampOptionalDateISO(val: unknown): string {
  const str = typeof val === 'string' ? val.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }
  return '';
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  return typeof val === 'string' && (allowed as readonly string[]).includes(val)
    ? (val as T)
    : fallback;
}

export interface SanitizedAssetPayload extends Omit<Asset, 'expectedLifecycleYears' | 'safetyCertificationName' | 'safetyCertificationExpiry' | 'notes'> {
  orgId: typeof ORG_ID;
  expectedLifecycleYears: number;
  safetyCertificationName: string;
  safetyCertificationExpiry: string;
  notes: string;
  createdByUid: string;
}

export function sanitizeAssetForFirestore(
  asset: Asset,
  createdByUid: string,
): SanitizedAssetPayload {
  return {
    id: sanitizeId(asset.id, 'asset'),
    orgId: ORG_ID,
    assetCode: clampString(asset.assetCode, MAX_FIELD_LIMITS.assetCode, 'BIO-0000'),
    name: clampString(asset.name, MAX_FIELD_LIMITS.name, 'Medical Equipment'),
    category: clampString(asset.category, MAX_FIELD_LIMITS.category, 'General'),
    manufacturer: clampString(asset.manufacturer, MAX_FIELD_LIMITS.manufacturer, 'OEM'),
    model: clampString(asset.model, MAX_FIELD_LIMITS.model, 'Standard'),
    serialNumber: clampString(asset.serialNumber, MAX_FIELD_LIMITS.serialNumber, 'SN-PENDING'),
    department: clampString(asset.department, MAX_FIELD_LIMITS.department, 'Biomedical Engineering'),
    location: clampString(asset.location, MAX_FIELD_LIMITS.location, 'Main Wing'),
    assignedEngineer: clampString(asset.assignedEngineer, MAX_FIELD_LIMITS.engineerName, ''),
    purchaseDate: clampDateISO(asset.purchaseDate, '2024-01-01'),
    purchaseCost: clampNumber(asset.purchaseCost, 0, 50_000_000, 0),
    expectedLifecycleYears: Math.round(clampNumber(asset.expectedLifecycleYears, 1, 30, 8)),
    warrantyEnd: clampDateISO(asset.warrantyEnd, '2027-01-01'),
    status: clampEnum(asset.status, VALID_OPERATIONAL_STATUSES, 'Operational'),
    riskClass: clampEnum(asset.riskClass, VALID_RISK_CLASSES, 'Medium'),
    lastPmDate: clampDateISO(asset.lastPmDate, '2026-01-01'),
    nextPmDate: clampDateISO(asset.nextPmDate, '2026-12-01'),
    nextCalibrationDate: clampDateISO(asset.nextCalibrationDate, '2027-01-01'),
    safetyCertificationName: clampString(
      asset.safetyCertificationName,
      MAX_FIELD_LIMITS.safetyCertName,
      '',
    ),
    safetyCertificationExpiry: clampOptionalDateISO(asset.safetyCertificationExpiry),
    notes: clampString(asset.notes, MAX_FIELD_LIMITS.notes, ''),
    createdByUid: sanitizeId(createdByUid, 'system'),
  };
}

export interface SanitizedPMPayload extends Omit<PreventiveMaintenance, 'completedDate' | 'partsReplaced'> {
  orgId: typeof ORG_ID;
  completedDate: string;
  partsReplaced: string;
  createdByUid: string;
}

export function sanitizePMForFirestore(
  pm: PreventiveMaintenance,
  createdByUid: string,
): SanitizedPMPayload {
  const safeChecklist = Array.isArray(pm.checklist)
    ? pm.checklist.slice(0, MAX_FIELD_LIMITS.checklistItems).map((item, idx) => ({
        id: clampString(item?.id, 64, `chk-${idx + 1}`),
        label: clampString(item?.label, MAX_FIELD_LIMITS.checklistLabel, `Inspection item ${idx + 1}`),
        checked: Boolean(item?.checked),
      }))
    : [];

  return {
    id: sanitizeId(pm.id, 'pm'),
    orgId: ORG_ID,
    assetId: sanitizeId(pm.assetId, 'asset'),
    assetCode: clampString(pm.assetCode, MAX_FIELD_LIMITS.assetCode, 'BIO-0000'),
    assetName: clampString(pm.assetName, MAX_FIELD_LIMITS.name, 'Medical Equipment'),
    department: clampString(pm.department, MAX_FIELD_LIMITS.department, 'Biomedical Engineering'),
    frequency: clampEnum(pm.frequency, VALID_PM_FREQUENCIES, 'Quarterly'),
    scheduledDate: clampDateISO(pm.scheduledDate),
    completedDate: clampOptionalDateISO(pm.completedDate),
    assignedEngineer: clampString(pm.assignedEngineer, MAX_FIELD_LIMITS.engineerName, 'Unassigned'),
    status: clampEnum(pm.status, VALID_PM_STATUSES, 'Scheduled'),
    checklist: safeChecklist,
    remarks: clampString(pm.remarks, MAX_FIELD_LIMITS.notes, ''),
    partsReplaced: clampString(pm.partsReplaced, MAX_FIELD_LIMITS.partsReplaced, ''),
    createdByUid: sanitizeId(createdByUid, 'system'),
  };
}

export interface SanitizedBreakdownPayload extends Omit<BreakdownTicket, 'resolvedDate'> {
  orgId: typeof ORG_ID;
  resolvedDate: string;
  createdByUid: string;
}

export function sanitizeBreakdownForFirestore(
  ticket: BreakdownTicket,
  createdByUid: string,
): SanitizedBreakdownPayload {
  return {
    id: sanitizeId(ticket.id, 'bd'),
    orgId: ORG_ID,
    ticketNumber: clampString(ticket.ticketNumber, MAX_FIELD_LIMITS.ticketNumber, 'BD-0000'),
    assetId: sanitizeId(ticket.assetId, 'asset'),
    assetCode: clampString(ticket.assetCode, MAX_FIELD_LIMITS.assetCode, 'BIO-0000'),
    assetName: clampString(ticket.assetName, MAX_FIELD_LIMITS.name, 'Medical Equipment'),
    department: clampString(ticket.department, MAX_FIELD_LIMITS.department, 'Biomedical Engineering'),
    location: clampString(ticket.location, MAX_FIELD_LIMITS.location, 'Main Wing'),
    reportedBy: clampString(ticket.reportedBy, MAX_FIELD_LIMITS.engineerName, 'Clinical Staff'),
    reportedDate: clampDateISO(ticket.reportedDate),
    priority: clampEnum(ticket.priority, VALID_PRIORITIES, 'Medium'),
    faultDescription: clampString(
      ticket.faultDescription,
      MAX_FIELD_LIMITS.notes,
      'Fault reported',
    ),
    assignedEngineer: clampString(
      ticket.assignedEngineer,
      MAX_FIELD_LIMITS.engineerName,
      'Unassigned',
    ),
    diagnosis: clampString(ticket.diagnosis, MAX_FIELD_LIMITS.notes, ''),
    correctiveAction: clampString(ticket.correctiveAction, MAX_FIELD_LIMITS.notes, ''),
    status: clampEnum(ticket.status, VALID_BREAKDOWN_STATUSES, 'Open'),
    resolvedDate: clampOptionalDateISO(ticket.resolvedDate),
    downtimeHours: clampNumber(ticket.downtimeHours, 0, 10_000, 0),
    createdByUid: sanitizeId(createdByUid, 'system'),
  };
}

export interface SanitizedCalibrationPayload extends CalibrationRecord {
  orgId: typeof ORG_ID;
  createdByUid: string;
}

export function sanitizeCalibrationForFirestore(
  record: CalibrationRecord,
  createdByUid: string,
): SanitizedCalibrationPayload {
  return {
    id: sanitizeId(record.id, 'cal'),
    orgId: ORG_ID,
    assetId: sanitizeId(record.assetId, 'asset'),
    assetCode: clampString(record.assetCode, MAX_FIELD_LIMITS.assetCode, 'BIO-0000'),
    assetName: clampString(record.assetName, MAX_FIELD_LIMITS.name, 'Medical Equipment'),
    department: clampString(record.department, MAX_FIELD_LIMITS.department, 'Biomedical Engineering'),
    calibrationDate: clampDateISO(record.calibrationDate),
    dueDate: clampDateISO(record.dueDate, '2027-11-19'),
    performedBy: clampString(record.performedBy, MAX_FIELD_LIMITS.engineerName, 'Unassigned'),
    standardUsed: clampString(
      record.standardUsed,
      MAX_FIELD_LIMITS.standardUsed,
      'Fluke Biomedical Analyzer',
    ),
    result: clampEnum(record.result, VALID_CAL_RESULTS, 'Pass'),
    deviationNotes: clampString(record.deviationNotes, MAX_FIELD_LIMITS.notes, ''),
    certificateId: clampString(record.certificateId, MAX_FIELD_LIMITS.certificateId, 'CERT-000'),
    certificateFileName: clampString(
      record.certificateFileName,
      MAX_FIELD_LIMITS.certificateFileName,
      'calibration_certificate.pdf',
    ),
    createdByUid: sanitizeId(createdByUid, 'system'),
  };
}

export interface SanitizedContractPayload extends ServiceContract {
  orgId: typeof ORG_ID;
  createdByUid: string;
}

export function sanitizeContractForFirestore(
  contract: ServiceContract,
  createdByUid: string,
): SanitizedContractPayload {
  return {
    id: sanitizeId(contract.id, 'cnt'),
    orgId: ORG_ID,
    assetId: sanitizeId(contract.assetId, 'asset'),
    assetCode: clampString(contract.assetCode, MAX_FIELD_LIMITS.assetCode, 'BIO-0000'),
    assetName: clampString(contract.assetName, MAX_FIELD_LIMITS.name, 'Medical Equipment'),
    department: clampString(contract.department, MAX_FIELD_LIMITS.department, 'Biomedical Engineering'),
    contractType: clampEnum(contract.contractType, VALID_CONTRACT_TYPES, 'AMC'),
    vendor: clampString(contract.vendor, MAX_FIELD_LIMITS.vendor, 'Authorized Service Vendor'),
    contractNumber: clampString(
      contract.contractNumber,
      MAX_FIELD_LIMITS.contractNumber,
      'CNT-0000',
    ),
    startDate: clampDateISO(contract.startDate),
    endDate: clampDateISO(contract.endDate, '2027-11-19'),
    annualCost: clampNumber(contract.annualCost, 0, 5_000_000, 0),
    coverageDetails: clampString(
      contract.coverageDetails,
      MAX_FIELD_LIMITS.coverageDetails,
      'Preventive & corrective maintenance coverage',
    ),
    contactPhone: clampString(contract.contactPhone, MAX_FIELD_LIMITS.contactPhone, '+1-800-555-0100'),
    createdByUid: sanitizeId(createdByUid, 'system'),
  };
}

export interface SanitizedPartOrderPayload extends Omit<PartOrder, 'notes'> {
  orgId: typeof ORG_ID;
  notes: string;
  createdByUid: string;
}

export function sanitizePartOrderForFirestore(
  order: PartOrder,
  createdByUid: string,
): SanitizedPartOrderPayload {
  return {
    id: sanitizeId(order.id, 'po'),
    orgId: ORG_ID,
    orderNumber: clampString(order.orderNumber, MAX_FIELD_LIMITS.orderNumber, 'PO-0000'),
    assetId: sanitizeId(order.assetId, 'asset'),
    assetCode: clampString(order.assetCode, MAX_FIELD_LIMITS.assetCode, 'BIO-0000'),
    assetName: clampString(order.assetName, MAX_FIELD_LIMITS.name, 'Medical Equipment'),
    manufacturer: clampString(order.manufacturer, MAX_FIELD_LIMITS.manufacturer, 'OEM'),
    department: clampString(order.department, MAX_FIELD_LIMITS.department, 'Biomedical Engineering'),
    partName: clampString(order.partName, MAX_FIELD_LIMITS.partName, 'Replacement Spare Part'),
    partNumber: clampString(order.partNumber, MAX_FIELD_LIMITS.partNumber, 'PN-000'),
    quantity: Math.round(clampNumber(order.quantity, 1, 1000, 1)),
    unitCost: clampNumber(order.unitCost, 0, 1_000_000, 0),
    orderedBy: clampString(order.orderedBy, MAX_FIELD_LIMITS.engineerName, 'Unassigned'),
    orderDate: clampDateISO(order.orderDate),
    expectedDeliveryDate: clampDateISO(order.expectedDeliveryDate),
    status: clampEnum(order.status, VALID_PART_STATUSES, 'Ordered'),
    notes: clampString(order.notes, 600, ''),
    createdByUid: sanitizeId(createdByUid, 'system'),
  };
}

export interface SanitizedManufacturerCallPayload extends ManufacturerCallLog {
  orgId: typeof ORG_ID;
  createdByUid: string;
}

export function sanitizeManufacturerCallForFirestore(
  call: ManufacturerCallLog,
  createdByUid: string,
): SanitizedManufacturerCallPayload {
  return {
    id: sanitizeId(call.id, 'call'),
    orgId: ORG_ID,
    assetId: sanitizeId(call.assetId, 'asset'),
    assetCode: clampString(call.assetCode, MAX_FIELD_LIMITS.assetCode, 'BIO-0000'),
    assetName: clampString(call.assetName, MAX_FIELD_LIMITS.name, 'Medical Equipment'),
    manufacturer: clampString(call.manufacturer, MAX_FIELD_LIMITS.manufacturer, 'OEM'),
    supportPhone: clampString(call.supportPhone, MAX_FIELD_LIMITS.contactPhone, '+1-800-555-0100'),
    calledBy: clampString(call.calledBy, MAX_FIELD_LIMITS.engineerName, 'Unassigned'),
    calledAt: clampString(call.calledAt, 32, '2026-11-19 09:00'),
    reason: clampString(call.reason, MAX_FIELD_LIMITS.reason, 'Technical support escalation'),
    oemReferenceId: clampString(
      call.oemReferenceId,
      MAX_FIELD_LIMITS.oemReferenceId,
      'OEM-REF-001',
    ),
    outcomeNotes: clampString(
      call.outcomeNotes,
      MAX_FIELD_LIMITS.notes,
      'Logged technical escalation with OEM support',
    ),
    createdByUid: sanitizeId(createdByUid, 'system'),
  };
}

export interface SanitizedActivityLogPayload extends Omit<ActivityLogEntry, 'details'> {
  orgId: typeof ORG_ID;
  details: string;
  createdByUid: string;
}

export function sanitizeActivityLogForFirestore(
  entry: ActivityLogEntry,
  createdByUid: string,
): SanitizedActivityLogPayload {
  return {
    id: sanitizeId(entry.id, 'log'),
    orgId: ORG_ID,
    assetId: sanitizeId(entry.assetId, 'asset'),
    assetCode: clampString(entry.assetCode, MAX_FIELD_LIMITS.assetCode, 'BIO-0000'),
    timestamp: clampString(entry.timestamp, 32, '2026-11-19 09:00'),
    actorName: clampString(entry.actorName, MAX_FIELD_LIMITS.engineerName, 'System User'),
    actorRole: clampEnum(entry.actorRole, VALID_ROLES, 'Biomedical Engineer'),
    actionType: clampEnum(entry.actionType, VALID_ACTION_TYPES, 'Equipment Updated'),
    summary: clampString(entry.summary, MAX_FIELD_LIMITS.summary, 'Equipment activity logged'),
    details: clampString(entry.details, MAX_FIELD_LIMITS.notes, ''),
    createdByUid: sanitizeId(createdByUid, 'system'),
  };
}

export interface SanitizedStaffProfilePayload {
  id: string;
  orgId: typeof ORG_ID;
  name: string;
  role: UserRole;
  department: string;
  specialty: string;
  active: boolean;
  createdByUid: string;
}

export function sanitizeStaffProfileForFirestore(
  user: Pick<BioTrackUser, 'id' | 'name' | 'role' | 'department' | 'specialty' | 'active'>,
  createdByUid: string,
): SanitizedStaffProfilePayload {
  const safeRole = clampEnum(user.role, VALID_ROLES, 'Department User');
  return {
    id: sanitizeId(user.id, 'usr'),
    orgId: ORG_ID,
    name: clampString(user.name, MAX_FIELD_LIMITS.engineerName, 'Hospital Staff'),
    role: safeRole,
    department: clampString(user.department, MAX_FIELD_LIMITS.department, 'Clinical Operations'),
    specialty: clampString(user.specialty, MAX_FIELD_LIMITS.specialty, safeRole),
    active: Boolean(user.active),
    createdByUid: sanitizeId(createdByUid, 'system'),
  };
}

export interface SanitizedUserAccountPayload {
  uid: string;
  email: string;
  name: string;
  role: UserRole;
  department: string;
  specialty: string;
  active: boolean;
  profileId: string;
}

export function sanitizeUserAccountForFirestore(account: {
  uid: string;
  email: string;
  name: string;
  role: UserRole;
  department: string;
  specialty: string;
  active: boolean;
  profileId: string;
}): SanitizedUserAccountPayload {
  const safeUid = sanitizeId(account.uid, 'uid');
  const safeRole = clampEnum(account.role, VALID_ROLES, 'Department User');
  return {
    uid: safeUid,
    email: clampString(account.email, MAX_FIELD_LIMITS.email, 'user@hospital.org').toLowerCase(),
    name: clampString(account.name, MAX_FIELD_LIMITS.engineerName, 'Hospital Staff'),
    role: safeRole,
    department: clampString(account.department, MAX_FIELD_LIMITS.department, 'Clinical Operations'),
    specialty: clampString(account.specialty, MAX_FIELD_LIMITS.specialty, safeRole),
    active: Boolean(account.active),
    profileId: sanitizeId(account.profileId || safeUid, 'usr'),
  };
}
