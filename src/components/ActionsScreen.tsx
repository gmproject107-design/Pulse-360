import React, { useEffect, useState } from 'react';
import { Plus, CheckCircle2 } from 'lucide-react';
import type { PublicOrgPayload } from '../lib/api';
import { createAction, fetchActions, updateAction } from '../lib/api';
import { getShortDeptName } from '../server/orgData';
import type { HRActionItem, Region } from '../shared/types';
import { SearchableDepartmentSelect } from './SearchableDepartmentSelect';

interface Props {
  org: PublicOrgPayload;
}

export const ActionsScreen: React.FC<Props> = ({ org }) => {
  const [actions, setActions] = useState<HRActionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);

  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<'High' | 'Medium' | 'Low'>('High');
  const [owner, setOwner] = useState('');
  const [dueDate, setDueDate] = useState(() =>
    new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  );
  const [site, setSite] = useState('All Sites');
  const [department, setDepartment] = useState('Cross-Company');
  const [region, setRegion] = useState<Region | 'All Regions'>('All Regions');
  const [linkedEvidence, setLinkedEvidence] = useState('');

  const load = () => {
    setLoading(true);
    fetchActions()
      .then((res) => setActions(res.actions))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load actions.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createAction({
        title,
        priority,
        owner,
        dueDate,
        linkedEvidence: linkedEvidence || 'Aggregate dashboard review',
        department,
        site,
        region,
        projectId: 'All Projects',
      });
      setTitle('');
      setOwner('');
      setLinkedEvidence('');
      setShowNew(false);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create action.');
    }
  };

  const handleStatusChange = async (
    id: string,
    status: HRActionItem['status'],
  ) => {
    const res = await updateAction(id, { status });
    setActions((prev) => prev.map((a) => (a.id === id ? res.action : a)));
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Loading scoped actions...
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Site, Department & HR Action Tracker
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Scoped strictly to your permitted site, department, project, or region. Linked to aggregate evidence.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNew((v) => !v)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
          New Action
        </button>
      </div>

      {showNew && (
        <form
          onSubmit={handleCreate}
          className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2"
        >
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">Action Title</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Add night-shift hydration & ambulance standby at Viaduct Pier-18"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Owner</label>
            <input
              required
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="e.g., Site Lead & HSE Officer"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'High' | 'Medium' | 'Low')}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-2 text-sm"
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Due Date</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Site</label>
            <select
              value={site}
              onChange={(e) => setSite(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            >
              <option value="All Sites">All Sites</option>
              {org.sites.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Region</label>
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value as Region | 'All Regions')}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            >
              <option value="All Regions">All Regions</option>
              {org.regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
            <SearchableDepartmentSelect
              value={department}
              onChange={setDepartment}
              departments={org.departments.filter((d) => d.active)}
              departmentGroups={org.departmentGroups}
              extraOptions={[{ value: 'Cross-Company', label: 'Cross-Company', sublabel: 'ALL GROUPS' }]}
              testId="action-department-select"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">Linked Aggregate Evidence</label>
            <input
              value={linkedEvidence}
              onChange={(e) => setLinkedEvidence(e.target.value)}
              placeholder="e.g., Site welfare score 3.18 / 5.00"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNew(false)}
              className="min-h-[44px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-lg bg-slate-900 px-5 text-xs font-semibold text-white"
            >
              Save Action
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {actions.map((act) => (
          <div
            key={act.id}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <span
                    className={`font-bold ${
                      act.priority === 'High'
                        ? 'text-rose-700'
                        : act.priority === 'Medium'
                        ? 'text-amber-700'
                        : 'text-slate-600'
                    }`}
                  >
                    {act.priority.toUpperCase()}
                  </span>
                  <span className="text-slate-500">
                    {act.site} · {getShortDeptName(act.department)} · Due {act.dueDate}
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900">{act.title}</div>
                <div className="text-xs text-slate-600">
                  Owner: {act.owner} · Evidence: {act.linkedEvidence}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {act.status === 'Completed' && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                )}
                <select
                  aria-label={`Status for ${act.title}`}
                  value={act.status}
                  onChange={(e) =>
                    handleStatusChange(act.id, e.target.value as HRActionItem['status'])
                  }
                  className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800"
                >
                  <option value="Open">Open</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Completed">Completed</option>
                  <option value="Deferred">Deferred</option>
                </select>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
