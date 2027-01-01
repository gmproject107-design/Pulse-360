import type { SuppressionReason } from '../shared/types.ts';

export interface RedactionResult {
  sanitizedText: string;
  redactionsCount: number;
  redactedTypes: string[];
}

/**
 * Scrubs names, emails, Indian mobile & landline phones, Aadhaar/PAN/employee/gate-pass IDs
 * before persisting comments (AES-256-GCM) or sending text to Gemini.
 */
export function scrubPII(rawText: string): RedactionResult {
  if (!rawText || !rawText.trim()) {
    return { sanitizedText: '', redactionsCount: 0, redactedTypes: [] };
  }

  let text = rawText.trim();
  let redactionsCount = 0;
  const redactedTypes = new Set<string>();

  const applyPattern = (
    pattern: RegExp,
    replacer: string | ((...args: string[]) => string),
    label: string,
  ) => {
    text = text.replace(pattern, (...args) => {
      redactionsCount += 1;
      redactedTypes.add(label);
      if (typeof replacer === 'function') {
        return replacer(...args);
      }
      return replacer;
    });
  };

  // Emails
  applyPattern(
    /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
    '[REDACTED_EMAIL]',
    'email',
  );

  // Employee / Gatepass / Badge / Contractor IDs
  applyPattern(
    /\b(?:EMP|ID|STAFF|BADGE|GP|GATEPASS|WC|SUBCON)[-_#\s]*\d{3,10}\b/gi,
    '[REDACTED_ID]',
    'id',
  );
  // Indian PAN & Aadhaar-like patterns
  applyPattern(/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[REDACTED_ID]', 'id');
  applyPattern(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[REDACTED_ID]', 'id');
  applyPattern(/(?:#|ID\s*[:#]\s*)\d{4,10}\b/gi, '[REDACTED_ID]', 'id');

  // Indian mobile (+91 / 10-digit) and international phone numbers
  applyPattern(
    /(?:\+?91[\s-]?)?[6-9]\d{9}\b/g,
    '[REDACTED_PHONE]',
    'phone',
  );
  applyPattern(
    /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/g,
    '[REDACTED_PHONE]',
    'phone',
  );

  // Social handles & titled names (including Indian titles Shri/Smt/Er)
  applyPattern(/@[a-zA-Z0-9_.-]{2,30}/g, '[REDACTED_NAME]', 'name');
  applyPattern(
    /\b(?:Mr|Mrs|Ms|Mx|Dr|Prof|Shri|Smt|Er|Engr)\.?\s+[A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20})?\b/g,
    '[REDACTED_NAME]',
    'name',
  );
  applyPattern(
    /\b(manager|lead|director|vp|supervisor|foreman|in-charge|incharge|contractor|officer|colleague|told|asked|spoke to|reported to)\s+([A-Z][a-z]{2,18}(?:\s+[A-Z][a-z]{2,18})?)\b/gi,
    (_full, roleWord: string) => `${roleWord} [REDACTED_NAME]`,
    'name',
  );

  const allowedCapitalizedPhrases = new Set([
    'Mumbai Head',
    'Head Office',
    'Navi Mumbai',
    'Delhi NCR',
    'North East',
    'Engineering Design',
    'Project Management',
    'Site Conditions',
    'Welfare Facilities',
    'Career Growth',
    'Safety Officer',
    'Project Director',
    'Project Manager',
    'Site Manager',
    'Regional Manager',
    'Plant Machinery',
    'Stores Warehouse',
    'Quantity Surveying',
    'Finance Accounts',
    'Internal Audit',
    'Corporate Communications',
    'Business Development',
    'Tendering Estimation',
    'Contracts Legal',
    'Testing Commissioning',
    'Operations Maintenance',
    'Land Liaison',
    'Safety Compliance',
    'Overall Engagement',
    'Wage Timeliness',
    'Tools Availability',
  ]);

  text = text.replace(
    /\b([A-Z][a-z]{2,16}\s+[A-Z][a-z]{2,16})\b/g,
    (full) => {
      if (allowedCapitalizedPhrases.has(full)) {
        return full;
      }
      redactionsCount += 1;
      redactedTypes.add('name');
      return '[REDACTED_NAME]';
    },
  );

  return {
    sanitizedText: text,
    redactionsCount,
    redactedTypes: Array.from(redactedTypes),
  };
}

export interface GroupCountItem {
  key: string;
  count: number;
}

export interface SuppressedGroupStatus {
  key: string;
  count: number;
  isSuppressed: boolean;
  suppressionReason: SuppressionReason;
}

export const SMALL_SAMPLE_THRESHOLD = 5;
export const COMMENT_MIN_GROUP_SIZE = 5;
export const SMALL_SAMPLE_LABEL = 'Small sample, interpret with care';

/**
 * Applies k-anonymity + 1D complementary suppression so a lone hidden group
 * cannot be reconstructed by subtracting visible groups from the total.
 * When threshold === 1, every group with >= 1 response stays visible (zero-count
 * groups contain no responses to protect).
 */
export function apply1DComplementarySuppression(
  groups: GroupCountItem[],
  minGroupSize: number,
): SuppressedGroupStatus[] {
  const threshold = Math.max(1, Math.floor(minGroupSize));
  const items: SuppressedGroupStatus[] = groups.map((g) => ({
    key: g.key,
    count: g.count,
    isSuppressed: g.count < threshold,
    suppressionReason: g.count < threshold ? 'below_threshold' : null,
  }));

  if (threshold <= 1) {
    return items;
  }

  const suppressed = items.filter((i) => i.isSuppressed);
  const suppressedNonZero = items.filter((i) => i.isSuppressed && i.count > 0);
  const active = items.filter((i) => !i.isSuppressed && i.count > 0);

  if ((suppressed.length === 1 || suppressedNonZero.length === 1) && active.length >= 1) {
    active.sort((a, b) => a.count - b.count);
    active[0].isSuppressed = true;
    active[0].suppressionReason = 'complementary';
  }

  return items;
}

export interface MatrixCellInput {
  rowKey: string;
  colKey: string;
  count: number;
}

export interface SuppressedMatrixStatus {
  rowKey: string;
  colKey: string;
  count: number;
  isSuppressed: boolean;
  suppressionReason: SuppressionReason;
}

/**
 * Applies 2D k-anonymity + iterative complementary suppression across rows and columns.
 * When threshold === 1, every cell with >= 1 response stays visible.
 */
export function apply2DComplementarySuppression(
  cells: MatrixCellInput[],
  rowKeys: string[],
  colKeys: string[],
  minGroupSize: number,
): SuppressedMatrixStatus[] {
  const threshold = Math.max(1, Math.floor(minGroupSize));
  const statusMap = new Map<string, SuppressedMatrixStatus>();

  for (const cell of cells) {
    const isBelow = cell.count < threshold;
    statusMap.set(`${cell.rowKey}::${cell.colKey}`, {
      rowKey: cell.rowKey,
      colKey: cell.colKey,
      count: cell.count,
      isSuppressed: isBelow,
      suppressionReason: isBelow ? 'below_threshold' : null,
    });
  }

  if (threshold <= 1) {
    return Array.from(statusMap.values());
  }

  let changed = true;
  let guard = 0;
  while (changed && guard < 25) {
    changed = false;
    guard += 1;

    for (const rKey of rowKeys) {
      const rowCells = colKeys
        .map((cKey) => statusMap.get(`${rKey}::${cKey}`))
        .filter((c): c is SuppressedMatrixStatus => Boolean(c));
      const suppressedInRow = rowCells.filter((c) => c.isSuppressed);
      const activeInRow = rowCells.filter((c) => !c.isSuppressed && c.count > 0);
      if (suppressedInRow.length === 1 && activeInRow.length >= 1) {
        activeInRow.sort((a, b) => a.count - b.count);
        activeInRow[0].isSuppressed = true;
        activeInRow[0].suppressionReason = 'complementary';
        changed = true;
      }
    }

    for (const cKey of colKeys) {
      const colCells = rowKeys
        .map((rKey) => statusMap.get(`${rKey}::${cKey}`))
        .filter((c): c is SuppressedMatrixStatus => Boolean(c));
      const suppressedInCol = colCells.filter((c) => c.isSuppressed);
      const activeInCol = colCells.filter((c) => !c.isSuppressed && c.count > 0);
      if (suppressedInCol.length === 1 && activeInCol.length >= 1) {
        activeInCol.sort((a, b) => a.count - b.count);
        activeInCol[0].isSuppressed = true;
        activeInCol[0].suppressionReason = 'complementary';
        changed = true;
      }
    }
  }

  return Array.from(statusMap.values());
}
