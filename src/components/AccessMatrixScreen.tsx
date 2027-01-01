import React from 'react';
import { Check, Grid3X3, Minus } from 'lucide-react';
import type { PublicOrgPayload } from '../lib/api';
import type { AccessLevel } from '../shared/types';

interface Props {
  org: PublicOrgPayload;
  currentAccessLevel: AccessLevel;
}

const COLUMNS: Array<{
  key: keyof PublicOrgPayload['accessMatrix'][number];
  label: string;
}> = [
  { key: 'submitSurvey', label: 'Survey' },
  { key: 'viewOwnSiteAggregates', label: 'Own Site' },
  { key: 'viewOwnDeptAggregates', label: 'Own Dept' },
  { key: 'viewOwnProjectAggregates', label: 'Own Proj' },
  { key: 'viewOwnRegionAggregates', label: 'Own Region' },
  { key: 'viewCompanyAggregates', label: 'Company' },
  { key: 'viewHseSafetyWelfareCrossSite', label: 'HSE Safety' },
  { key: 'viewAlerts', label: 'Alerts' },
  { key: 'validateAiCommentsNoMetadata', label: 'Blind AI Val' },
  { key: 'manageActions', label: 'Actions' },
  { key: 'exportReports', label: 'Reports' },
  { key: 'manageOrgUsersSettings', label: 'Admin Org' },
  { key: 'viewAuditGovernanceLogs', label: 'Audit Logs' },
  { key: 'viewRawCommentsWithMetadata', label: 'Raw+Meta' },
  { key: 'mfaRequired', label: 'MFA' },
];

export const AccessMatrixScreen: React.FC<Props> = ({
  org,
  currentAccessLevel,
}) => {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <Grid3X3 className="h-5 w-5 text-teal-600" />
          12-Level Role & Access Matrix (Enforced on Server & Firestore Rules)
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Job Role (e.g., Engineer, VP, Safety Officer) and Access Level are separate Admin-assigned settings. No role ever sees raw comments alongside site, department, or date metadata.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <table className="w-full min-w-[960px] text-left text-xs">
          <thead className="border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="py-2.5 pr-3">Access Level</th>
              {COLUMNS.map((c) => (
                <th key={String(c.key)} className="px-1.5 py-2.5 text-center">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {org.accessMatrix.map((row) => {
              const isCurrent = row.accessLevel === currentAccessLevel;
              return (
                <tr
                  key={row.accessLevel}
                  className={isCurrent ? 'bg-teal-50/70' : undefined}
                >
                  <td className="py-2.5 pr-3 font-semibold text-slate-900">
                    {row.label}
                    {isCurrent && (
                      <span className="ml-2 rounded bg-teal-700 px-1.5 py-0.5 text-[10px] text-white">
                        You
                      </span>
                    )}
                  </td>
                  {COLUMNS.map((c) => {
                    const val = Boolean(row[c.key]);
                    return (
                      <td key={String(c.key)} className="px-1.5 py-2.5 text-center">
                        {val ? (
                          <Check className="mx-auto h-4 w-4 text-emerald-600" />
                        ) : (
                          <Minus className="mx-auto h-3.5 w-3.5 text-slate-300" />
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
