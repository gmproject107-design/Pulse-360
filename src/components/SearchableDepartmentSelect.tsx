import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, FolderPlus, Search, Send, X } from 'lucide-react';
import type { DepartmentChangeRequest } from '../shared/types';
import { submitDepartmentRequest } from '../lib/api';

export interface DepartmentSelectOption {
  id: string;
  name: string;
  shortName?: string;
  groupId?: string;
  groupName?: string;
}

export interface DepartmentGroupOption {
  id: string;
  name: string;
  sortOrder?: number;
}

interface ExtraOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  departments: DepartmentSelectOption[];
  departmentGroups?: DepartmentGroupOption[];
  placeholder?: string;
  label?: string;
  required?: boolean;
  disabled?: boolean;
  extraOptions?: ExtraOption[];
  allowOtherRequest?: boolean;
  requestContext?: 'survey' | 'user_form';
  onRequestSubmitted?: (req: DepartmentChangeRequest) => void;
  compact?: boolean;
  testId?: string;
}

export const SearchableDepartmentSelect: React.FC<Props> = ({
  value,
  onChange,
  departments,
  departmentGroups = [],
  placeholder = 'Select department...',
  label,
  required = false,
  disabled = false,
  extraOptions = [],
  allowOtherRequest = false,
  requestContext = 'survey',
  onRequestSubmitted,
  compact = false,
  testId,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [reqName, setReqName] = useState('');
  const [reqGroupId, setReqGroupId] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [reqBusy, setReqBusy] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqSuccess, setReqSuccess] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (open && !showRequestForm) {
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [open, showRequestForm]);

  const orderedGroups = useMemo(() => {
    const fromProp = departmentGroups
      .slice()
      .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
    if (fromProp.length > 0) return fromProp;
    const seen = new Map<string, DepartmentGroupOption>();
    for (const d of departments) {
      const gid = d.groupId || 'grp-general';
      const gname = d.groupName || 'GENERAL';
      if (!seen.has(gid)) seen.set(gid, { id: gid, name: gname, sortOrder: seen.size + 1 });
    }
    return Array.from(seen.values());
  }, [departmentGroups, departments]);

  useEffect(() => {
    if (!reqGroupId && orderedGroups.length > 0) {
      setReqGroupId(orderedGroups[0].id);
    }
  }, [orderedGroups, reqGroupId]);

  const groupedSections = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sections: Array<{ group: DepartmentGroupOption; items: DepartmentSelectOption[] }> = [];
    const groupIdSet = new Set(orderedGroups.map((g) => g.id));

    for (const grp of orderedGroups) {
      const groupMatches = q ? grp.name.toLowerCase().includes(q) : true;
      const items = departments.filter((d) => {
        const dGrpId = d.groupId || 'grp-general';
        if (dGrpId !== grp.id) return false;
        if (!q || groupMatches) return true;
        return (
          d.name.toLowerCase().includes(q) ||
          (d.shortName ? d.shortName.toLowerCase().includes(q) : false)
        );
      });
      if (items.length > 0) {
        sections.push({ group: grp, items });
      }
    }

    const ungrouped = departments.filter((d) => {
      const dGrpId = d.groupId || '';
      if (dGrpId && groupIdSet.has(dGrpId)) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        (d.shortName ? d.shortName.toLowerCase().includes(q) : false) ||
        (d.groupName ? d.groupName.toLowerCase().includes(q) : false)
      );
    });
    if (ungrouped.length > 0) {
      sections.push({
        group: { id: 'grp-other-ungrouped', name: 'OTHER DEPARTMENTS', sortOrder: 9999 },
        items: ungrouped,
      });
    }
    return sections;
  }, [departments, orderedGroups, search]);

  const filteredExtra = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return extraOptions;
    return extraOptions.filter((ex) => ex.label.toLowerCase().includes(q));
  }, [extraOptions, search]);

  const selectedExtra = extraOptions.find((ex) => ex.value === value);
  const selectedDept = departments.find((d) => d.name === value);
  const displayLabel = selectedExtra
    ? selectedExtra.label
    : selectedDept
    ? selectedDept.name
    : value || placeholder;
  const displayGroupHint = selectedDept?.groupName ?? selectedExtra?.sublabel ?? '';

  const handleSelectValue = (nextVal: string) => {
    onChange(nextVal);
    setOpen(false);
    setSearch('');
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqError(null);
    setReqSuccess(null);
    if (reqName.trim().length < 2) {
      setReqError('Please enter at least 2 characters for the proposed department name.');
      return;
    }
    setReqBusy(true);
    try {
      const res = await submitDepartmentRequest({
        requestedName: reqName.trim(),
        groupId: reqGroupId || orderedGroups[0]?.id || 'grp-support',
        sourceContext: requestContext,
        notes: reqNotes.trim(),
      });
      setReqSuccess(
        res.duplicate
          ? `Request for "${res.request.requestedName}" is already pending IT Admin review.`
          : `Request submitted for "${res.request.requestedName}" under ${res.request.groupName} (pending Super Admin approval).`,
      );
      setReqName('');
      setReqNotes('');
      setShowRequestForm(false);
      onRequestSubmitted?.(res.request);
    } catch (err) {
      setReqError(err instanceof Error ? err.message : 'Unable to submit department request.');
    } finally {
      setReqBusy(false);
    }
  };

  return (
    <div ref={containerRef} className="relative" data-testid={testId}>
      {label && (
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
          {label}
          {required && <span className="text-rose-500 ml-0.5">*</span>}
        </label>
      )}

      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        data-testid={testId ? `${testId}-trigger` : undefined}
        className={`w-full text-left flex items-center justify-between gap-2 border rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
          compact ? 'px-2.5 py-2 text-xs min-h-[38px]' : 'px-3 py-2 text-sm min-h-[42px]'
        } ${
          disabled
            ? 'bg-slate-100 dark:bg-slate-800/50 text-slate-400 border-slate-200 dark:border-slate-800 cursor-not-allowed'
            : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-300 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className={`truncate ${!value ? 'text-slate-400' : 'font-medium'}`}>
            {displayLabel}
          </div>
          {!compact && displayGroupHint && value && (
            <div className="text-[10px] font-semibold tracking-wide text-slate-500 dark:text-slate-400 truncate uppercase">
              {displayGroupHint}
            </div>
          )}
        </div>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {reqSuccess && (
        <div className="mt-1.5 p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-800 dark:text-emerald-200 flex items-start justify-between gap-2">
          <span>{reqSuccess}</span>
          <button
            type="button"
            onClick={() => setReqSuccess(null)}
            className="text-emerald-600 dark:text-emerald-300 hover:text-emerald-800 shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {open && (
        <div
          className="absolute z-50 mt-1.5 w-full max-w-[calc(100vw-2rem)] sm:min-w-[260px] sm:max-w-[460px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden"
          role="listbox"
        >
          <div className="p-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search department or group heading..."
                data-testid={testId ? `${testId}-search` : undefined}
                className="w-full pl-8 pr-7 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
            {filteredExtra.length > 0 && (
              <div className="py-1 bg-slate-50/70 dark:bg-slate-800/30">
                {filteredExtra.map((ex) => {
                  const selected = value === ex.value;
                  return (
                    <button
                      key={ex.value}
                      type="button"
                      onClick={() => handleSelectValue(ex.value)}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                        selected
                          ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span>{ex.label}</span>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            {groupedSections.length === 0 ? (
              <div className="px-3 py-4 text-xs text-center text-slate-500 dark:text-slate-400">
                No matching department found for "{search}".
              </div>
            ) : (
              groupedSections.map(({ group, items }) => (
                <div key={group.id} className="py-1">
                  <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 bg-slate-50/90 dark:bg-slate-800/60 sticky top-0">
                    {group.name}
                  </div>
                  {items.map((dept) => {
                    const selected = value === dept.name;
                    return (
                      <button
                        key={dept.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => handleSelectValue(dept.name)}
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                          selected
                            ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold'
                            : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="truncate">{dept.name}</span>
                        {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          {allowOtherRequest && (
            <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-2">
              {!showRequestForm ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowRequestForm(true);
                    setReqError(null);
                    if (search.trim()) setReqName(search.trim());
                  }}
                  data-testid={testId ? `${testId}-other-btn` : undefined}
                  className="w-full px-3 py-2 rounded-lg border border-dashed border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-xs font-semibold text-indigo-700 dark:text-indigo-300 flex items-center justify-center gap-1.5"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  Other / Request new department
                </button>
              ) : (
                <form onSubmit={handleRequestSubmit} className="space-y-2 p-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                      Request New Department (Admin Approval)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowRequestForm(false)}
                      className="text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      Cancel
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Requests are reviewed separately by IT Admin and are never linked to survey answers.
                  </p>
                  <input
                    type="text"
                    required
                    value={reqName}
                    onChange={(e) => setReqName(e.target.value)}
                    placeholder="Proposed department name *"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                  <select
                    value={reqGroupId}
                    onChange={(e) => setReqGroupId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    {orderedGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        Group: {g.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={reqNotes}
                    onChange={(e) => setReqNotes(e.target.value)}
                    placeholder="Optional note / reason for Admin"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  />
                  {reqError && <div className="text-[11px] text-rose-600">{reqError}</div>}
                  <button
                    type="submit"
                    disabled={reqBusy}
                    className="w-full px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3 h-3" />
                    {reqBusy ? 'Sending Request...' : 'Submit for Admin Approval'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
