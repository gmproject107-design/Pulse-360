import React, { useEffect, useState } from 'react';
import { CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { fetchAuditLogs } from '../lib/api';
import type { AuditLogEntry } from '../shared/types';

export const AuditorScreen: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [checks, setChecks] = useState<
    Array<{ control: string; status: string; detail: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchAuditLogs()
      .then((res) => {
        setLogs(res.logs);
        setChecks(res.complianceChecks);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Auditor access required.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Loading immutable governance & access audit trail...
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2 text-lg font-bold text-slate-900">
          <ShieldCheck className="h-5 w-5 text-teal-600" />
          Compliance & Access Audit Trail
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
          <Lock className="h-3.5 w-3.5 text-teal-600" />
          Auditor view displays governance compliance controls and access logs ONLY — zero survey scores or comment content.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {checks.map((c) => (
            <div
              key={c.control}
              className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs"
            >
              <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                {c.control}
              </div>
              <p className="mt-1 text-slate-700">{c.detail}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="mb-3 text-sm font-bold text-slate-900">
          Recent Access & Authorization Events ({logs.length})
        </h3>
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
            <tr>
              <th className="py-2 pr-3">Timestamp</th>
              <th className="py-2 pr-3">Actor / Level</th>
              <th className="py-2 pr-3">Action</th>
              <th className="py-2 pr-3">Scope Summary</th>
              <th className="py-2 text-right">Outcome</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {logs.map((log) => (
              <tr key={log.id}>
                <td className="py-2 pr-3 font-mono text-[11px] text-slate-500">
                  {new Date(log.timestamp).toLocaleString()}
                </td>
                <td className="py-2 pr-3 font-mono text-[11px] text-slate-800">
                  {log.actorUid} ({log.actorAccessLevel})
                </td>
                <td className="py-2 pr-3 font-semibold text-slate-900">{log.action}</td>
                <td className="py-2 pr-3 text-slate-600">{log.scopeSummary}</td>
                <td className="py-2 text-right font-mono text-[11px] font-bold">
                  <span className={log.allowed ? 'text-emerald-700' : 'text-rose-700'}>
                    {log.allowed ? 'ALLOWED' : 'DENIED'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
