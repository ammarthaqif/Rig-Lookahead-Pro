import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Clock,
  Lock,
  Minus,
  Package,
  Pencil,
  Plus,
  Scissors,
  Trash2,
  Unlock,
  Users,
  Ship,
} from 'lucide-react';
import {
  ActivityEquipmentRequirement,
  ActivityStatus,
  CampaignState,
  DrillingActivity,
  LoadoutReadinessStatus,
  LookaheadHorizon,
} from '../types/operations';
import {
  computeDailyPobLedger,
  getActivityVariance,
} from '../engine/lookaheadEngine';
import {
  addDaysISO,
  formatDurationHours,
  formatFullDate,
  formatShortDate,
  getDateRangeISO,
  hhmmToMinutes,
  minutesToHHMM,
} from '../utils/dateUtils';
import { activityStatusTone, readinessTone, StatusTag } from './StatusBadge';

interface Daily24HourViewProps {
  state: CampaignState;
  selectedDate: string;
  horizon: LookaheadHorizon;
  onSelectDate: (date: string) => void;
  onAddActivity: (activity: Omit<DrillingActivity, 'id' | 'orderIndex' | 'startMinute' | 'endMinute'> & { fixedStartMinute?: number }) => void;
  onUpdateActivity: (activity: DrillingActivity) => void;
  onDeleteActivity: (id: string) => void;
  onReorderActivity: (id: string, direction: 'up' | 'down') => void;
  onAdjustDuration: (id: string, deltaMinutes: number) => void;
  onSplitActivity: (id: string, firstPartMinutes: number) => void;
  onToggleLock: (id: string) => void;
  onRecalculateDay: (date: string) => void;
}

const RIG_STATES = [
  'Drilling',
  'Tripping',
  'Casing/Cementing',
  'BOP Ops',
  'Wellhead',
  'Logging',
  'Testing',
  'Completion',
  'Crew Change',
  'Cargo Ops',
  'Rig Move',
  'NPT / WOW',
];

function getBlockColor(rigState: string, status: ActivityStatus): string {
  if (status === 'Delayed/Contingency') return 'bg-rose-600 dark:bg-rose-600 text-white';
  if (status === 'Completed') return 'bg-emerald-600 dark:bg-emerald-600 text-white';
  switch (rigState) {
    case 'Drilling':
      return 'bg-sky-600 text-white';
    case 'Casing/Cementing':
    case 'Completion':
      return 'bg-indigo-600 text-white';
    case 'Crew Change':
    case 'Cargo Ops':
      return 'bg-amber-600 text-white';
    case 'BOP Ops':
    case 'Wellhead':
    case 'Testing':
      return 'bg-teal-600 text-white';
    default:
      return 'bg-slate-600 text-white';
  }
}

export const Daily24HourView: React.FC<Daily24HourViewProps> = ({
  state,
  selectedDate,
  horizon,
  onSelectDate,
  onAddActivity,
  onUpdateActivity,
  onDeleteActivity,
  onReorderActivity,
  onAdjustDuration,
  onSplitActivity,
  onToggleLock,
  onRecalculateDay,
}) => {
  const [editingActivity, setEditingActivity] = useState<DrillingActivity | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [splittingActivity, setSplittingActivity] = useState<DrillingActivity | null>(null);
  const [splitHoursInput, setSplitHoursInput] = useState<number>(2);

  // Form state for add/edit modal
  const [formTitle, setFormTitle] = useState('');
  const [formHoleSection, setFormHoleSection] = useState('12 ¼" Intermediate');
  const [formRigState, setFormRigState] = useState('Drilling');
  const [formDurationHours, setFormDurationHours] = useState(4);
  const [formStatus, setFormStatus] = useState<ActivityStatus>('Planned');
  const [formContractorId, setFormContractorId] = useState('');
  const [formIsLocked, setFormIsLocked] = useState(false);
  const [formStartHHMM, setFormStartHHMM] = useState('06:00');
  const [formNotes, setFormNotes] = useState('');
  const [formEquipReqs, setFormEquipReqs] = useState<ActivityEquipmentRequirement[]>([]);

  const windowDates = useMemo(
    () => getDateRangeISO(state.project.asOfDate, horizon),
    [state.project.asOfDate, horizon]
  );

  const dayActivities = useMemo(
    () =>
      state.activities
        .filter((a) => a.date === selectedDate)
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [state.activities, selectedDate]
  );

  const pobLedger = useMemo(
    () => computeDailyPobLedger(state, [selectedDate]),
    [state, selectedDate]
  );

  const dayPob = pobLedger[selectedDate];
  const dayPobMovements = useMemo(
    () => state.pobMovements.filter((m) => m.date === selectedDate),
    [state.pobMovements, selectedDate]
  );
  const dayVesselMovements = useMemo(
    () =>
      state.vesselMovements.filter(
        (vm) => vm.etdDate === selectedDate || vm.etaDate === selectedDate
      ),
    [state.vesselMovements, selectedDate]
  );

  const contractorMap = useMemo(
    () => new Map(state.contractors.map((c) => [c.id, c])),
    [state.contractors]
  );
  const equipmentMap = useMemo(
    () => new Map(state.equipment.map((e) => [e.id, e])),
    [state.equipment]
  );
  const vesselMap = useMemo(
    () => new Map(state.vessels.map((v) => [v.id, v])),
    [state.vessels]
  );

  const totalMinutes = dayActivities.reduce((s, a) => s + a.durationMinutes, 0);
  const hasConflicts = dayActivities.some((a) => a.hasConflict);

  const openCreateModal = () => {
    const lastEnd =
      dayActivities.length > 0
        ? dayActivities[dayActivities.length - 1].endMinute
        : 0;
    setIsCreating(true);
    setEditingActivity(null);
    setFormTitle('');
    setFormHoleSection(dayActivities[0]?.holeSection || '12 ¼" Intermediate');
    setFormRigState('Drilling');
    setFormDurationHours(4);
    setFormStatus('Planned');
    setFormContractorId(state.contractors[0]?.id || '');
    setFormIsLocked(false);
    setFormStartHHMM(minutesToHHMM(Math.min(1380, lastEnd)));
    setFormNotes('');
    setFormEquipReqs([]);
  };

  const openEditModal = (act: DrillingActivity) => {
    setIsCreating(false);
    setEditingActivity(act);
    setFormTitle(act.title);
    setFormHoleSection(act.holeSection);
    setFormRigState(act.rigState);
    setFormDurationHours(Math.round((act.durationMinutes / 60) * 10) / 10);
    setFormStatus(act.status);
    setFormContractorId(act.contractorId || '');
    setFormIsLocked(act.isTimeLocked);
    setFormStartHHMM(minutesToHHMM(act.startMinute));
    setFormNotes(act.notes);
    setFormEquipReqs(act.equipmentRequirements || []);
  };

  const handleSaveActivityModal = (e: React.FormEvent) => {
    e.preventDefault();
    const durationMinutes = Math.max(30, Math.round(formDurationHours * 60));
    const fixedStart = hhmmToMinutes(formStartHHMM);

    if (isCreating) {
      onAddActivity({
        date: selectedDate,
        title: formTitle.trim() || 'Untitled Rig Operation',
        holeSection: formHoleSection.trim() || 'General Ops',
        rigState: formRigState,
        rowKind: 'operation',
        durationMinutes,
        plannedDurationMinutes: durationMinutes,
        actEst: 'EST',
        iltMinutes: 0,
        nptMinutes: 0,
        offlineNote: '',
        baselineDate: selectedDate,
        status: formStatus,
        contractorId: formContractorId || undefined,
        isTimeLocked: formIsLocked,
        fixedStartMinute: formIsLocked ? fixedStart : undefined,
        equipmentRequirements: formEquipReqs,
        notes: formNotes,
      });
    } else if (editingActivity) {
      onUpdateActivity({
        ...editingActivity,
        title: formTitle.trim() || editingActivity.title,
        holeSection: formHoleSection.trim() || editingActivity.holeSection,
        rigState: formRigState,
        durationMinutes,
        startMinute: formIsLocked ? fixedStart : editingActivity.startMinute,
        endMinute: (formIsLocked ? fixedStart : editingActivity.startMinute) + durationMinutes,
        status: formStatus,
        contractorId: formContractorId || undefined,
        isTimeLocked: formIsLocked,
        equipmentRequirements: formEquipReqs,
        notes: formNotes,
      });
    }

    setIsCreating(false);
    setEditingActivity(null);
  };

  const addEquipRequirementRow = () => {
    const firstEq = state.equipment[0];
    if (!firstEq) return;
    setFormEquipReqs((prev) => [
      ...prev,
      {
        id: `req-${Date.now().toString(36)}-${prev.length}`,
        equipmentId: firstEq.id,
        quantity: 1,
        targetVesselId: firstEq.assignedVesselId || state.vessels[0]?.id,
        readinessStatus: 'Pending Call-Out',
      },
    ]);
  };

  return (
    <div className="space-y-5">
      {/* Day Navigation Strip */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectDate(addDaysISO(selectedDate, -1))}
              className="inline-flex items-center justify-center rounded border border-slate-300 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Previous day"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {formatFullDate(selectedDate)}
              </h2>
              <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                24-Hour Sequential Operations · {(totalMinutes / 60).toFixed(1)}h / 24.0h allocated
                {selectedDate === state.project.asOfDate && ' · Active Operational Date'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectDate(addDaysISO(selectedDate, 1))}
              className="inline-flex items-center justify-center rounded border border-slate-300 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Next day"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onRecalculateDay(selectedDate)}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Clock className="w-3.5 h-3.5" />
              Recalculate & Cascade
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Operation
            </button>
          </div>
        </div>

        {/* Scrollable Quick Date Tabs */}
        <div className="mt-3 flex items-center gap-1 overflow-x-auto pb-1">
          {windowDates.map((d) => {
            const active = d === selectedDate;
            const hasActs = state.activities.some((a) => a.date === d);
            return (
              <button
                key={d}
                type="button"
                onClick={() => onSelectDate(d)}
                className={`px-2.5 py-1 rounded text-xs font-mono tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500 font-semibold'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
                }`}
              >
                {formatShortDate(d)}
                {!hasActs ? ' ·' : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Conflict Alert if Locked Window Overrun */}
      {hasConflicts && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-800 dark:text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>
              <strong>Locked Time Window Conflict:</strong> An unlocked operation extends into a fixed-time window (e.g., Crew Change or Vessel Cargo Ops). Trim, split, or unlock the fixed window to resolve.
            </span>
          </div>
        </div>
      )}

      {/* Visual 24-Hour Proportional Timeline (00:00 – 24:00) */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-4">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            24-Hour Operational Timeline (00:00 – 24:00)
          </span>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Total: {(totalMinutes / 60).toFixed(1)} hrs
          </span>
        </div>

        {/* Hour Scale */}
        <div className="grid grid-cols-6 text-[11px] font-mono text-slate-400 dark:text-slate-500 tabular-nums mb-1">
          <span>00:00</span>
          <span>04:00</span>
          <span>08:00</span>
          <span>12:00</span>
          <span>16:00</span>
          <span className="flex justify-between">
            <span>20:00</span>
            <span>24:00</span>
          </span>
        </div>

        {/* Timeline Track */}
        <div className="relative h-12 w-full rounded border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 overflow-hidden">
          {dayActivities.map((act) => {
            const leftPct = Math.max(0, Math.min(100, (act.startMinute / 1440) * 100));
            const widthPct = Math.max(1.5, Math.min(100 - leftPct, (act.durationMinutes / 1440) * 100));
            return (
              <button
                key={act.id}
                type="button"
                onClick={() => openEditModal(act)}
                title={`${minutesToHHMM(act.startMinute)}–${minutesToHHMM(act.endMinute)}: ${act.title}`}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                className={`absolute top-1 bottom-1 rounded-sm px-1.5 text-left overflow-hidden border border-black/20 flex flex-col justify-center transition-opacity hover:opacity-90 cursor-pointer ${getBlockColor(
                  act.rigState,
                  act.status
                )}`}
              >
                <span className="text-[11px] font-semibold leading-tight truncate">
                  {act.isTimeLocked ? '🔒 ' : ''}
                  {act.title}
                </span>
                <span className="font-mono text-[10px] opacity-90 tabular-nums truncate">
                  {minutesToHHMM(act.startMinute)}–{minutesToHHMM(act.endMinute)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Sequential 24-Hour Activity Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1520] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 w-14">Seq</th>
                <th className="py-2.5 px-3 w-32">Time Window</th>
                <th className="py-2.5 px-3 w-28 text-right">Duration</th>
                <th className="py-2.5 px-3">Activity & Operational Notes</th>
                <th className="py-2.5 px-3 w-40">Section / Contractor</th>
                <th className="py-2.5 px-3 w-36">Status</th>
                <th className="py-2.5 px-3 w-48 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {dayActivities.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No operations scheduled for {formatShortDate(selectedDate)}. Click &ldquo;Add Operation&rdquo; to begin building this 24-hour sequence.
                  </td>
                </tr>
              ) : (
                dayActivities.map((act, idx) => {
                  const contractor = act.contractorId
                    ? contractorMap.get(act.contractorId)
                    : undefined;
                  const variance = getActivityVariance(act);

                  return (
                    <tr
                      key={act.id}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                        act.hasConflict ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''
                      }`}
                    >
                      <td className="py-3 px-3 align-top">
                        <div className="flex items-center gap-1">
                          <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="flex flex-col">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => onReorderActivity(act.id, 'up')}
                              className="p-0.5 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-25 cursor-pointer"
                              title="Move Earlier"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === dayActivities.length - 1}
                              onClick={() => onReorderActivity(act.id, 'down')}
                              className="p-0.5 text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-25 cursor-pointer"
                              title="Move Later"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {minutesToHHMM(act.startMinute)} – {minutesToHHMM(act.endMinute)}
                        </div>
                        <button
                          type="button"
                          onClick={() => onToggleLock(act.id)}
                          className={`mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium cursor-pointer border ${
                            act.isTimeLocked
                              ? 'border-amber-400/60 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                          title="Toggle Fixed-Time Lock"
                        >
                          {act.isTimeLocked ? (
                            <>
                              <Lock className="w-2.5 h-2.5" /> Fixed Window
                            </>
                          ) : (
                            <>
                              <Unlock className="w-2.5 h-2.5" /> Auto-Flow
                            </>
                          )}
                        </button>
                      </td>

                      <td className="py-3 px-3 align-top text-right">
                        <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatDurationHours(act.durationMinutes)}
                        </div>
                        <div className="mt-1 inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onAdjustDuration(act.id, -60)}
                            disabled={act.durationMinutes <= 60}
                            className="rounded border border-slate-300 dark:border-slate-700 p-0.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            title="Trim 1 hour"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onAdjustDuration(act.id, 60)}
                            className="rounded border border-slate-300 dark:border-slate-700 p-0.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Extend 1 hour (cascades downstream)"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="font-semibold text-xs text-slate-900 dark:text-slate-100">
                          {act.title}
                        </div>
                        {act.notes && (
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                            {act.notes}
                          </p>
                        )}
                        {act.hasConflict && act.conflictReason && (
                          <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                            Conflict: {act.conflictReason}
                          </p>
                        )}
                        {act.equipmentRequirements.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {act.equipmentRequirements.map((req) => {
                              const eq = equipmentMap.get(req.equipmentId);
                              if (!eq) return null;
                              return (
                                <span
                                  key={req.id}
                                  className="inline-flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-0.5 text-[11px] text-slate-700 dark:text-slate-300"
                                >
                                  <Package className="w-3 h-3 text-amber-500" />
                                  <span>
                                    {eq.name} ({req.quantity} {eq.unit})
                                  </span>
                                  <StatusTag
                                    label={req.readinessStatus}
                                    tone={readinessTone(req.readinessStatus)}
                                  />
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top text-xs">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {act.holeSection}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {act.rigState}
                          {contractor ? ` · ${contractor.name}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <select
                          value={act.status}
                          onChange={(e) =>
                            onUpdateActivity({
                              ...act,
                              status: e.target.value as ActivityStatus,
                            })
                          }
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs text-slate-800 dark:text-slate-200"
                        >
                          <option value="Planned">Planned</option>
                          <option value="In Progress">In Progress</option>
                          <option value="Completed">Completed</option>
                          <option value="Delayed/Contingency">Delayed/Contingency</option>
                        </select>
                        <div className="mt-1 flex items-center gap-1.5">
                          <StatusTag label={act.status} tone={activityStatusTone(act.status)} />
                          {variance.kind !== 'on-plan' && (
                            <StatusTag
                              label={variance.label}
                              tone={variance.kind === 'early' ? 'emerald' : 'amber'}
                            />
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(act)}
                            className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title="Edit Operation"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={act.durationMinutes < 120}
                            onClick={() => {
                              setSplittingActivity(act);
                              setSplitHoursInput(
                                Math.max(0.5, Math.floor(act.durationMinutes / 120))
                              );
                            }}
                            className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            title="Split Sequential Operation"
                          >
                            <Scissors className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteActivity(act.id)}
                            className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="Delete Operation"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Daily POB & Vessel Context Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-sky-500" />
              Day Personnel (POB) Summary
            </h3>
            {dayPob && (
              <span className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                Closing POB: {dayPob.closingPob} / {dayPob.capacity}
              </span>
            )}
          </div>
          {dayPobMovements.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              No Chopper or FCB crew movements scheduled on {formatShortDate(selectedDate)}. Opening POB remains {dayPob?.openingPob ?? state.rig.openingPob}.
            </p>
          ) : (
            <div className="mt-2.5 space-y-1.5 text-xs">
              {dayPobMovements.map((pm) => (
                <div key={pm.id} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/60 last:border-0">
                  <div>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {pm.roleDiscipline}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {' '}· {pm.transportMode} ({pm.flightOrVesselRef})
                    </span>
                  </div>
                  <div className="font-mono tabular-nums font-semibold">
                    <span className="text-emerald-600 dark:text-emerald-400">+{pm.mobCount} IN</span>
                    {' / '}
                    <span className="text-amber-600 dark:text-amber-400">-{pm.demobCount} OUT</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Ship className="w-3.5 h-3.5 text-amber-500" />
              Day Marine / Vessel Movements
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {dayVesselMovements.length} movement(s)
            </span>
          </div>
          {dayVesselMovements.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              No scheduled vessel arrivals or departures on {formatShortDate(selectedDate)}.
            </p>
          ) : (
            <div className="mt-2.5 space-y-1.5 text-xs">
              {dayVesselMovements.map((vm) => {
                const v = vesselMap.get(vm.vesselId);
                return (
                  <div key={vm.id} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/60 last:border-0">
                    <div>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {v?.name || 'Vessel'}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {' '}· {vm.operationType} ({vm.origin} → {vm.destination})
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                      ETA {vm.etaTime}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Split Modal */}
      {splittingActivity && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Split Sequential Operation
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Divide &ldquo;{splittingActivity.title}&rdquo; ({formatDurationHours(splittingActivity.durationMinutes)}) into two sequential segments.
            </p>
            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Part 1 Duration (hours)
              </label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                max={(splittingActivity.durationMinutes / 60) - 0.5}
                value={splitHoursInput}
                onChange={(e) => setSplitHoursInput(parseFloat(e.target.value) || 0.5)}
                className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-mono tabular-nums"
              />
              <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Part 2 will be {((splittingActivity.durationMinutes / 60) - splitHoursInput).toFixed(1)}h
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSplittingActivity(null)}
                className="rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onSplitActivity(splittingActivity.id, Math.round(splitHoursInput * 60));
                  setSplittingActivity(null);
                }}
                className="rounded bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Split Operation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Activity Modal */}
      {(isCreating || editingActivity) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveActivityModal}
            className="w-full max-w-2xl rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-xl my-8"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {isCreating ? 'Add Sequential Operation' : 'Edit Sequential Operation'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Date: {formatFullDate(selectedDate)} · Downstream non-locked operations recalculate automatically.
            </p>

            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
              <div className="md:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Operation Description
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g., Drill 12 ¼&quot; Intermediate Section to 2,520m MD"
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Hole Section / Phase
                </label>
                <input
                  type="text"
                  value={formHoleSection}
                  onChange={(e) => setFormHoleSection(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Rig Operational State
                </label>
                <select
                  value={formRigState}
                  onChange={(e) => setFormRigState(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                >
                  {RIG_STATES.map((rs) => (
                    <option key={rs} value={rs}>
                      {rs}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Estimated Duration (Hours)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="24"
                  required
                  value={formDurationHours}
                  onChange={(e) => setFormDurationHours(parseFloat(e.target.value) || 0.5)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Status
                </label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as ActivityStatus)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                >
                  <option value="Planned">Planned</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Completed">Completed</option>
                  <option value="Delayed/Contingency">Delayed/Contingency</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Lead Contractor / Service Co.
                </label>
                <select
                  value={formContractorId}
                  onChange={(e) => setFormContractorId(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                >
                  <option value="">-- Unassigned --</option>
                  {state.contractors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.discipline})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300 mt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsLocked}
                    onChange={(e) => setFormIsLocked(e.target.checked)}
                    className="rounded border-slate-400 text-amber-500"
                  />
                  Lock Fixed Start Window (Crew Change / Vessel)
                </label>
                {formIsLocked && (
                  <input
                    type="time"
                    value={formStartHHMM}
                    onChange={(e) => setFormStartHHMM(e.target.value)}
                    className="mt-1.5 w-full rounded border border-amber-400 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                )}
              </div>

              <div className="md:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Supervisor Instructions / Wellbore Notes
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm"
                />
              </div>

              {/* Linked Equipment Requirements */}
              <div className="md:col-span-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Linked Equipment Call-Outs
                  </span>
                  <button
                    type="button"
                    onClick={addEquipRequirementRow}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Link Equipment
                  </button>
                </div>
                {formEquipReqs.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No equipment linked. Link tools/casing/mud to auto-calculate shore base call-out deadlines.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {formEquipReqs.map((req, idx) => (
                      <div key={req.id} className="grid grid-cols-12 gap-2 items-center">
                        <select
                          value={req.equipmentId}
                          onChange={(e) => {
                            const next = [...formEquipReqs];
                            next[idx] = { ...req, equipmentId: e.target.value };
                            setFormEquipReqs(next);
                          }}
                          className="col-span-5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-xs"
                        >
                          {state.equipment.map((eq) => (
                            <option key={eq.id} value={eq.id}>
                              {eq.code} · {eq.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min="1"
                          value={req.quantity}
                          onChange={(e) => {
                            const next = [...formEquipReqs];
                            next[idx] = { ...req, quantity: parseInt(e.target.value, 10) || 1 };
                            setFormEquipReqs(next);
                          }}
                          className="col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-xs font-mono"
                        />
                        <select
                          value={req.targetVesselId || ''}
                          onChange={(e) => {
                            const next = [...formEquipReqs];
                            next[idx] = { ...req, targetVesselId: e.target.value || undefined };
                            setFormEquipReqs(next);
                          }}
                          className="col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-xs"
                        >
                          <option value="">Vessel...</option>
                          {state.vessels.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name}
                            </option>
                          ))}
                        </select>
                        <select
                          value={req.readinessStatus}
                          onChange={(e) => {
                            const next = [...formEquipReqs];
                            next[idx] = {
                              ...req,
                              readinessStatus: e.target.value as LoadoutReadinessStatus,
                            };
                            setFormEquipReqs(next);
                          }}
                          className="col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-xs"
                        >
                          <option value="Pending Call-Out">Pending Call-Out</option>
                          <option value="Called Out">Called Out</option>
                          <option value="Staging at Base">Staging at Base</option>
                          <option value="Loaded on Vessel">Loaded on Vessel</option>
                          <option value="Received on Rig">Received on Rig</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setFormEquipReqs((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="col-span-1 text-rose-500 hover:text-rose-700 flex justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 dark:border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => {
                  setIsCreating(false);
                  setEditingActivity(null);
                }}
                className="rounded border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                {isCreating ? 'Save & Recalculate' : 'Update Operation'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
