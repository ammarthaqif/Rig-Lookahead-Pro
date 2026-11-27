import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Camera,
  ChevronRight,
  Clock,
  History,
  Lock,
  PackageCheck,
  Users,
} from 'lucide-react';
import {
  CampaignState,
  DrillingActivity,
  LookaheadHorizon,
} from '../types/operations';
import {
  computeEquipmentCallouts,
  computeLookaheadWindow,
  getActivityVariance,
  LookaheadDayView,
} from '../engine/lookaheadEngine';
import {
  formatDayWithWeekday,
  formatDurationHours,
  formatShortDate,
  minutesToHHMM,
} from '../utils/dateUtils';
import { activityStatusTone, StatusTag } from './StatusBadge';

interface LookaheadMatrixViewProps {
  state: CampaignState;
  horizon: LookaheadHorizon;
  onSelectDay: (date: string) => void;
  onCaptureSnapshot: () => void;
  onNavigateTab: (tab: 'lookahead' | 'daily' | 'loadout' | 'pob' | 'print') => void;
}

export const LookaheadMatrixView: React.FC<LookaheadMatrixViewProps> = ({
  state,
  horizon,
  onSelectDay,
  onCaptureSnapshot,
  onNavigateTab,
}) => {
  const [showPriorDays, setShowPriorDays] = useState(false);
  const [phaseFilter, setPhaseFilter] = useState<string>('ALL');
  const [showSnapshotsPanel, setShowSnapshotsPanel] = useState(false);

  const priorCount = showPriorDays ? 3 : 0;
  const windowDays = useMemo(
    () => computeLookaheadWindow(state, horizon, priorCount),
    [state, horizon, priorCount]
  );

  const activeWindowDays = useMemo(
    () => windowDays.filter((d) => !d.isPastAsOf),
    [windowDays]
  );

  const callouts = useMemo(
    () => computeEquipmentCallouts(state, horizon),
    [state, horizon]
  );

  const holeSections = useMemo(() => {
    const set = new Set<string>();
    windowDays.forEach((d) => d.activities.forEach((a) => set.add(a.holeSection)));
    return Array.from(set);
  }, [windowDays]);

  const metrics = useMemo(() => {
    const acts = activeWindowDays.flatMap((d) => d.activities);
    const totalMinutes = acts.reduce((acc, a) => acc + a.durationMinutes, 0);
    const slippedOrDelayed = acts.filter((a) => {
      const v = getActivityVariance(a);
      return v.kind !== 'on-plan' && v.kind !== 'early';
    }).length;
    const peakPob = activeWindowDays.reduce(
      (max, d) => Math.max(max, d.pob?.closingPob ?? 0),
      0
    );
    const overCapDays = activeWindowDays.filter(
      (d) => d.pob?.status === 'Over Capacity' || d.pob?.status === 'Near Capacity'
    ).length;
    const urgentCallouts = callouts.filter(
      (c) => c.urgency === 'Overdue' || c.urgency === 'Due Today'
    ).length;
    const conflictDays = activeWindowDays.filter((d) => d.conflictCount > 0).length;

    return {
      totalHours: Math.round((totalMinutes / 60) * 10) / 10,
      totalActivities: acts.length,
      slippedOrDelayed,
      peakPob,
      overCapDays,
      urgentCallouts,
      conflictDays,
    };
  }, [activeWindowDays, callouts]);

  const contractorMap = useMemo(
    () => new Map(state.contractors.map((c) => [c.id, c])),
    [state.contractors]
  );

  const latestSnapshot = state.snapshots[state.snapshots.length - 1];

  return (
    <div className="space-y-5">
      {/* Executive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Active Lookahead Window
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {horizon}-Day
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {formatShortDate(state.project.asOfDate)} –{' '}
              {formatShortDate(activeWindowDays[activeWindowDays.length - 1]?.date || state.project.asOfDate)}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.totalActivities} ops · {metrics.totalHours} hrs scheduled
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Schedule Variance / Delays
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`font-mono text-xl font-bold tabular-nums ${
                metrics.slippedOrDelayed > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {metrics.slippedOrDelayed}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              slipped / extended
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.conflictDays > 0
              ? `${metrics.conflictDays} day(s) with lock conflicts`
              : 'Zero locked-window conflicts'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('loadout')}
          className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5 hover:border-amber-500/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Critical Equipment Call-Outs</span>
            <PackageCheck className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`font-mono text-xl font-bold tabular-nums ${
                metrics.urgentCallouts > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {metrics.urgentCallouts}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              overdue / due today
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {callouts.length} total items in {horizon}d horizon
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('pob')}
          className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5 hover:border-amber-500/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Peak POB vs. Rig Capacity</span>
            <Users className="w-3.5 h-3.5 text-sky-500" />
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`font-mono text-xl font-bold tabular-nums ${
                metrics.peakPob > state.rig.pobCapacity
                  ? 'text-rose-600 dark:text-rose-400'
                  : metrics.overCapDays > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {metrics.peakPob}
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              / {state.rig.pobCapacity} max
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.overCapDays > 0
              ? `${metrics.overCapDays} day(s) near/over limit`
              : 'Within POB bed capacity'}
          </div>
        </button>

        <div className="col-span-2 lg:col-span-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Campaign Snapshot</span>
            <History className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div className="mt-1 text-xs text-slate-700 dark:text-slate-300 tabular-nums">
            {state.snapshots.length} saved · Last:{' '}
            {latestSnapshot ? formatShortDate(latestSnapshot.snapshotDate) : 'None'}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={onCaptureSnapshot}
              className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-3 h-3" />
              Save Snapshot
            </button>
            <button
              type="button"
              onClick={() => setShowSnapshotsPanel((v) => !v)}
              className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              {showSnapshotsPanel ? 'Hide Log' : 'Compare'}
            </button>
          </div>
        </div>
      </div>

      {/* Snapshot Comparison Drawer */}
      {showSnapshotsPanel && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Historical Lookahead Snapshots
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daily frozen baselines captured automatically on date rollover or manually by the Drilling Supervisor.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSnapshotsPanel(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-4 font-semibold">Snapshot Date</th>
                  <th className="py-2 pr-4 font-semibold">Horizon</th>
                  <th className="py-2 pr-4 font-semibold text-right">Activities</th>
                  <th className="py-2 pr-4 font-semibold text-right">Planned Hrs</th>
                  <th className="py-2 pr-4 font-semibold text-right">Delays</th>
                  <th className="py-2 pr-4 font-semibold text-right">Peak POB</th>
                  <th className="py-2 font-semibold">Captured</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {state.snapshots.slice().reverse().map((snap) => (
                  <tr key={snap.id}>
                    <td className="py-2 pr-4 font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatDayWithWeekday(snap.snapshotDate)}
                    </td>
                    <td className="py-2 pr-4 font-mono tabular-nums">{snap.horizon}-Day</td>
                    <td className="py-2 pr-4 font-mono text-right tabular-nums">{snap.totalActivities}</td>
                    <td className="py-2 pr-4 font-mono text-right tabular-nums">{snap.totalPlannedHours}h</td>
                    <td className="py-2 pr-4 font-mono text-right tabular-nums">{snap.delayedCount}</td>
                    <td className="py-2 pr-4 font-mono text-right tabular-nums">{snap.peakPob}</td>
                    <td className="py-2 text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {new Date(snap.capturedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Filter & Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Rolling Schedule Matrix
          </span>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <div className="flex items-center gap-1.5">
            <label htmlFor="phaseFilter" className="text-xs text-slate-500 dark:text-slate-400">
              Section:
            </label>
            <select
              id="phaseFilter"
              value={phaseFilter}
              onChange={(e) => setPhaseFilter(e.target.value)}
              className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs text-slate-800 dark:text-slate-200"
            >
              <option value="ALL">All Hole Sections & Phases</option>
              {holeSections.map((hs) => (
                <option key={hs} value={hs}>
                  {hs}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showPriorDays}
              onChange={(e) => setShowPriorDays(e.target.checked)}
              className="rounded border-slate-400 text-amber-500 focus:ring-amber-500"
            />
            Show Prior 3 Days (History)
          </label>
        </div>
      </div>

      {/* Main Rolling 14 / 21-Day Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1520] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3.5 w-44">Op Date / Day</th>
                <th className="py-2.5 px-3.5 w-24 text-right">24h Load</th>
                <th className="py-2.5 px-3.5">Sequential Operations (00:00 – 24:00)</th>
                <th className="py-2.5 px-3.5 w-32 text-right">POB / Cap</th>
                <th className="py-2.5 px-3.5 w-28 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {windowDays.map((day: LookaheadDayView) => {
                const filteredActs =
                  phaseFilter === 'ALL'
                    ? day.activities
                    : day.activities.filter((a) => a.holeSection === phaseFilter);

                const totalHrs = (day.totalScheduledMinutes / 60).toFixed(1);
                const isOverflow = day.totalScheduledMinutes > 1440;

                return (
                  <tr
                    key={day.date}
                    className={`transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      day.isAsOfToday
                        ? 'bg-amber-50/50 dark:bg-amber-950/15'
                        : day.isPastAsOf
                          ? 'opacity-70 bg-slate-50/50 dark:bg-slate-900/30'
                          : !day.isWithinCampaign
                            ? 'opacity-60'
                            : ''
                    }`}
                  >
                    <td className="py-3 px-3.5 align-top">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatDayWithWeekday(day.date)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>Day {day.dayNumberInCampaign > 0 ? day.dayNumberInCampaign : `(${day.dayNumberInCampaign})`}</span>
                        {day.isAsOfToday && <StatusTag label="AS-OF TODAY" tone="amber" />}
                        {day.isPastAsOf && <StatusTag label="HIST" tone="neutral" />}
                        {!day.isWithinCampaign && <StatusTag label="POST-END" tone="neutral" />}
                      </div>
                      {day.conflictCount > 0 && (
                        <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                          <AlertTriangle className="w-3 h-3" />
                          <span>{day.conflictCount} lock conflict</span>
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3.5 align-top text-right">
                      <div
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          isOverflow
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {totalHrs} / 24.0h
                      </div>
                      <div className="mt-1.5 h-1.5 w-full rounded-sm bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full ${
                            isOverflow
                              ? 'bg-rose-500'
                              : day.totalScheduledMinutes >= 1400
                                ? 'bg-emerald-500'
                                : 'bg-amber-500'
                          }`}
                          style={{
                            width: `${Math.min(100, (day.totalScheduledMinutes / 1440) * 100)}%`,
                          }}
                        />
                      </div>
                    </td>

                    <td className="py-3 px-3.5 align-top">
                      {filteredActs.length === 0 ? (
                        <div className="text-xs text-slate-400 dark:text-slate-500 italic py-1">
                          {day.activities.length === 0
                            ? 'No activities scheduled — click Edit 24h to add operations.'
                            : 'No activities match selected hole section filter.'}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {filteredActs.map((act: DrillingActivity) => {
                            const variance = getActivityVariance(act);
                            const contractor = act.contractorId
                              ? contractorMap.get(act.contractorId)
                              : undefined;
                            return (
                              <div
                                key={act.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-2.5 py-1.5 text-xs"
                              >
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                  <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                                    {minutesToHHMM(act.startMinute)}–{minutesToHHMM(act.endMinute)}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                                    ({formatDurationHours(act.durationMinutes)})
                                  </span>
                                  {act.isTimeLocked && (
                                    <span
                                      title="Fixed Time Window (Locked)"
                                      className="inline-flex items-center gap-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400 shrink-0"
                                    >
                                      <Lock className="w-3 h-3" />
                                      Locked
                                    </span>
                                  )}
                                  <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                                    {act.title}
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {act.holeSection}
                                    {contractor ? ` · ${contractor.name.split(' ')[0]}` : ''}
                                  </span>
                                  {variance.kind !== 'on-plan' && (
                                    <StatusTag
                                      label={variance.label}
                                      tone={variance.kind === 'early' ? 'emerald' : 'amber'}
                                    />
                                  )}
                                  <StatusTag
                                    label={act.status}
                                    tone={activityStatusTone(act.status)}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3.5 align-top text-right">
                      {day.pob && (
                        <div>
                          <div className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                            {day.pob.closingPob} / {day.pob.capacity}
                          </div>
                          <div className="mt-1">
                            {day.pob.status === 'Over Capacity' ? (
                              <StatusTag label="OVER CAP" tone="rose" />
                            ) : day.pob.status === 'Near Capacity' ? (
                              <StatusTag label="NEAR CAP" tone="amber" />
                            ) : (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                +{day.pob.totalMob} / -{day.pob.totalDemob}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3.5 align-top text-right">
                      <button
                        type="button"
                        onClick={() => onSelectDay(day.date)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Clock className="w-3 h-3" />
                        24h View
                        <ChevronRight className="w-3 h-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer note */}
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5" />
          Campaign Horizon: {formatShortDate(state.project.campaignStartDate)} to{' '}
          {formatShortDate(state.project.campaignEndDate)}
        </span>
        <span>Click any day&apos;s 24h View to reorder, split, extend, or lock sequential operations.</span>
      </div>
    </div>
  );
};
