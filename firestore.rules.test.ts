import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const finalRulesPath = path.resolve(process.cwd(), 'firestore.rules');

function readRules(): string {
  if (fs.existsSync(finalRulesPath)) {
    return fs.readFileSync(finalRulesPath, 'utf8');
  }
  return fs.readFileSync(rulesPath, 'utf8');
}

test('Phase 0 Dirty Dozen & Eight Pillars structural security verification', () => {
  const rules = readRules();

  // 1. Rules version & global catch-all deny
  assert.match(rules, /rules_version = '2';/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // 2. Self-admin registration & role escalation blocked
  assert.match(rules, /incoming\(\)\.accessLevel == 'employee_worker'/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(\['displayLabel', 'jobRole', 'updatedAt'\]\)/);

  // 3. Super Admin hierarchy & limited admin boundaries
  assert.match(rules, /function isSuperAdmin\(\)/);
  assert.match(rules, /match \/admin_rights\/\{userId\}/);
  assert.match(rules, /incoming\(\)\.accessLevel != 'super_admin'/);

  // 4. Split PII collection isolation
  assert.match(rules, /match \/private\/\{docId\}/);
  assert.match(rules, /\(isOwner\(userId\) \|\| isAdmin\(\)\)/);

  // 5. Verified user check blocks unverified external email spoofing while allowing mapped employee IDs
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /@users\\\\\.pulse360\\\\\.internal/);

  // 6. Master Gate exists() check on project -> site reference
  assert.match(rules, /exists\(\/databases\/\$\(database\)\/documents\/sites\/\$\(incoming\(\)\.siteId\)\)/);

  // 7. ID poisoning guard & minGroupSize >= 1 (Super Admin controlled)
  assert.match(rules, /function isValidId\(id\)/);
  assert.match(rules, /data\.minGroupSize >= 1/);
  assert.match(rules, /!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\['minGroupSize'\]\)/);

  // 8. Participation receipts & submitted survey responses immutable and unlinked
  assert.match(rules, /match \/participation_receipts\/\{receiptId\}[\s\S]*allow update, delete: if false;/);
  assert.match(rules, /match \/survey_responses\/\{responseId\}[\s\S]*allow read, write: if false;/);

  // 9. Audit logs readable ONLY by Auditor or Admin/Super Admin, immutable
  assert.match(rules, /match \/audit_logs\/\{logId\}[\s\S]*\(isAuditor\(\) \|\| isAdmin\(\)\)/);

  // 10. Terminal state locking on Completed HR Actions
  assert.match(rules, /existing\(\)\.status != 'Completed' \|\| isHrAnalyst\(\) \|\| isSuperAdmin\(\)/);

  // 11. No blanket list rules (every allow list checks existing() or role)
  assert.doesNotMatch(rules, /allow list:\s*if\s*isSignedIn\(\)\s*;/);
});
