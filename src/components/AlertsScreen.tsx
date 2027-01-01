import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, PlusCircle } from 'lucide-react';
import {
  createAction,
  fetchAlerts,
  toggleAcknowledgeAlert,
} from '../lib/api';
import type { ShiftAlert } from '../shared/types';

interface Props {
  minGroupSize: number;
  onActionCreated: () => void;
}

export const AlertsScreen: React.FC<Props> = ({ minGroupSize, onActionCreated }) => {
  const [alerts, setAlerts] = useState<ShiftAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creatingId, setCreatingId] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    fetchAlerts(minGroupSize)
      .then((res) => setAlerts(res.alerts))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load alerts.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [minGroupSize]);

  const handleAck = async (id: string) => {
    const out = await toggleAcknowledgeAlert(id);
    setAlerts((prev) =>
      prev.map((a) => (a.id === id ? { ...a, acknowledged: out.acknowledged } : a)),
    );
  };

  const handleCreateAction = async (al: ShiftAlert) => {
    setCreatingId(al.id);
    try {
      await createAction({
        title: `Address ${al.dimensionLabel} shift in ${al.groupName}`,
        priority: al.severity === 'critical' ? 'High' : 'Medium',
        owner: `${al.groupName} Lead & HR Partner`,
        dueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        linkedEvidence: `Welch t-test alert (${al.delta >= 0 ? '+' : ''}${al.delta.toFixed(2)}, p=${al.pValue.toFixed(4)})`,
        linkedAlertId: al.id,
        department: al.department ?? 'Cross-Company',
        site: al.site ?? 'All Sites',
        region: al.region ?? 'All Regions',
        projectId: 'All Projects',
      });
      load();
      onActionCreated();
    } finally {
      setCreatingId(null);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Running Welch t-tests across permitted sites, regions, and departments...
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
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">
          Statistically Significant Shift Alerts (Welch t-test)
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          Flags material group-level shifts (|Δ| ≥ 0.30 and p &lt; 0.05) where both baseline and current windows meet k ≥ {minGroupSize}.
        </p>
      </div>

      {alerts.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No material group shifts detected inside your permitted scope.
        </div>
      ) : (
        <div className="space-y-3">
          {alerts.map((al) => (
            <div
              key={al.id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <AlertTriangle
                      className={`h-4 w-4 ${
                        al.delta < 0 ? 'text-rose-600' : 'text-teal-600'
                      }`}
                    />
                    <span className="uppercase text-slate-500">{al.scopeType}</span>
                    <span className="text-slate-900">{al.groupName}</span>
                    <span>· {al.dimensionLabel}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-4 font-mono text-xs tabular-nums text-slate-700">
                    <span>
                      {al.baselinePeriod}: {al.baselineCI.mean.toFixed(2)} (n={al.baselineCI.n})
                    </span>
                    <span>
                      {al.currentPeriod}: {al.currentCI.mean.toFixed(2)} (n={al.currentCI.n})
                    </span>
                    <span
                      className={`font-bold ${
                        al.delta < 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      Δ {al.delta >= 0 ? '+' : ''}
                      {al.delta.toFixed(2)} · Welch t={al.tStat.toFixed(2)} · p={al.pValue.toFixed(4)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleAck(al.id)}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${
                      al.acknowledged
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {al.acknowledged ? 'Reviewed' : 'Mark Reviewed'}
                  </button>

                  {!al.linkedActionId && (
                    <button
                      type="button"
                      disabled={creatingId === al.id}
                      onClick={() => handleCreateAction(al)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <PlusCircle className="h-4 w-4" />
                      {creatingId === al.id ? 'Creating...' : 'Open Action'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
