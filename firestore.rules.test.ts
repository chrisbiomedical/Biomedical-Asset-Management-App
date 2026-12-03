import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  sanitizeAssetForFirestore,
  sanitizeBreakdownForFirestore,
  sanitizePMForFirestore,
  sanitizePartOrderForFirestore,
  sanitizeUserAccountForFirestore,
  sanitizeStaffProfileForFirestore,
  MAX_FIELD_LIMITS,
} from './src/services/firestoreSanitizers';

const rulesContent = fs.readFileSync('firestore.rules', 'utf8');

test('firestore.rules enforces Eight Pillars security structure across all collections', () => {
  assert.match(rulesContent, /rules_version\s*=\s*'2';/);
  assert.match(rulesContent, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rulesContent, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rulesContent, /request\.auth\.token\.email\s*==\s*'chrisjijith@gmail\.com'/);
  assert.match(rulesContent, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rulesContent, /request\.time/);

  const requiredCollections = [
    'assets',
    'pms',
    'breakdowns',
    'calibrations',
    'contracts',
    'partOrders',
    'manufacturerCalls',
    'activityLogs',
    'staffProfiles',
    'users',
    'admins',
    'meta',
  ];
  for (const col of requiredCollections) {
    assert.ok(
      rulesContent.includes(`match /${col}/`),
      `Missing security rule match block for /${col}`,
    );
  }

  // Ensure PII list access on /users is admin-only
  assert.match(rulesContent, /match \/users\/\{userId\}[\s\S]*?allow list:\s*if isAdmin\(\);/);
  // Ensure activityLogs are immutable for non-admins (no updates allowed)
  assert.match(rulesContent, /match \/activityLogs\/\{logId\}[\s\S]*?allow update:\s*if false;/);
});

test('Dirty Dozen defensive payload sanitization enforces schema bounds, ID safety, and non-PII separation', () => {
  // 1 & 7: Value poisoning (oversized 5000-char notes) & shadow fields stripped
  const poisonedAsset = {
    id: 'asset-1001',
    assetCode: 'BIO-1001',
    name: 'Monitor',
    category: 'Patient Monitoring',
    manufacturer: 'Philips',
    model: 'MX800',
    serialNumber: 'SN-1',
    department: 'ICU',
    location: 'Bed 1',
    assignedEngineer: 'Rohan Nair',
    purchaseDate: '2024-01-01',
    purchaseCost: 25000,
    expectedLifecycleYears: 6,
    warrantyEnd: '2027-01-01',
    status: 'Operational' as const,
    riskClass: 'High' as const,
    lastPmDate: '2026-08-01',
    nextPmDate: '2026-11-01',
    nextCalibrationDate: '2027-02-01',
    notes: 'x'.repeat(5000),
    shadowAdminFlag: true,
  };
  const cleanAsset = sanitizeAssetForFirestore(
    poisonedAsset as unknown as Parameters<typeof sanitizeAssetForFirestore>[0],
    'uid-123',
  );
  assert.equal('shadowAdminFlag' in cleanAsset, false);
  assert.equal(cleanAsset.notes.length, MAX_FIELD_LIMITS.notes);
  assert.equal(cleanAsset.orgId, 'biotrack-main');
  assert.equal(cleanAsset.createdByUid, 'uid-123');

  // 12: Unbounded checklist array clamped cleanly to <= 30 items
  const oversizedPm = {
    id: 'pm-99',
    assetId: 'asset-1001',
    assetCode: 'BIO-1001',
    assetName: 'Monitor',
    department: 'ICU',
    frequency: 'Quarterly' as const,
    scheduledDate: '2026-12-01',
    assignedEngineer: 'Rohan Nair',
    status: 'Scheduled' as const,
    checklist: Array.from({ length: 45 }, (_, i) => ({
      id: `c-${i}`,
      label: `Step ${i}`,
      checked: false,
    })),
    remarks: 'Check',
  };
  const cleanPm = sanitizePMForFirestore(oversizedPm, 'uid-123');
  assert.equal(cleanPm.checklist.length, MAX_FIELD_LIMITS.checklistItems);

  // Breakdown downtime bounds
  const cleanBd = sanitizeBreakdownForFirestore(
    {
      id: 'bd-1',
      ticketNumber: 'BD-2001',
      assetId: 'asset-1001',
      assetCode: 'BIO-1001',
      assetName: 'Monitor',
      department: 'ICU',
      location: 'Bed 1',
      reportedBy: 'Nurse',
      reportedDate: '2026-11-19',
      priority: 'Critical',
      faultDescription: 'Fault',
      assignedEngineer: 'Rohan Nair',
      diagnosis: '',
      correctiveAction: '',
      status: 'Open',
      downtimeHours: -5,
    },
    'uid-123',
  );
  assert.equal(cleanBd.downtimeHours, 0);

  // Part order quantity clamped >= 1
  const cleanOrder = sanitizePartOrderForFirestore(
    {
      id: 'po-1',
      orderNumber: 'PO-3001',
      assetId: 'asset-1001',
      assetCode: 'BIO-1001',
      assetName: 'Monitor',
      manufacturer: 'Philips',
      department: 'ICU',
      partName: 'Cable',
      partNumber: 'M1941A',
      quantity: 0,
      unitCost: 120,
      orderedBy: 'Rohan Nair',
      orderDate: '2026-11-19',
      expectedDeliveryDate: '2026-11-22',
      status: 'Ordered',
    },
    'uid-123',
  );
  assert.equal(cleanOrder.quantity, 1);

  // PII isolation check: StaffProfile omits email while UserAccount isolates email
  const staffInput = {
    id: 'usr-1',
    name: 'Rohan Nair',
    email: 'rohan@hospital.org',
    role: 'Biomedical Engineer' as const,
    department: 'Biomedical Engineering',
    specialty: 'ICU',
    active: true,
  };
  const staff = sanitizeStaffProfileForFirestore(staffInput, 'uid-admin');
  assert.equal('email' in staff, false);

  const account = sanitizeUserAccountForFirestore({
    uid: 'uid-user-1',
    email: 'rohan@hospital.org',
    name: 'Rohan Nair',
    role: 'Department User',
    department: 'ICU',
    specialty: 'Clinical',
    active: true,
    profileId: 'uid-user-1',
  });
  assert.equal(account.email, 'rohan@hospital.org');
  assert.equal(account.role, 'Department User');
});
