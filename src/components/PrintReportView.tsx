import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { CampaignState, LookaheadHorizon } from '../types/operations';
import {
  computeEquipmentCallouts,
  computeLookaheadWindow,
  getActivityVariance,
} from '../engine/lookaheadEngine';
import {
  formatDurationHours,
  formatFullDate,
  formatShortDate,
  minutesToHHMM,
} from '../utils/dateUtils';

interface PrintReportViewProps {
  state: CampaignState;
  defaultHorizon: LookaheadHorizon;
}

export const PrintReportView: React.FC<PrintReportViewProps> = ({
  state,
  defaultHorizon,
}) => {
  const [printHorizon, setPrintHorizon] = useState<LookaheadHorizon>(defaultHorizon);
  const [includeSummary, setIncludeSummary] = useState(true);
  const [includeSchedule, setIncludeSchedule] = useState(true);
  const [includePob, setIncludePob] = useState(true);
  const [includeMarineLoadout, setIncludeMarineLoadout] = useState(true);

  const windowDays = useMemo(
    () => computeLookaheadWindow(state, printHorizon, 0),
    [state, printHorizon]
  );

  const callouts = useMemo(
    () => computeEquipmentCallouts(state, printHorizon),
    [state, printHorizon]
  );

  const contractorMap = useMemo(
    () => new Map(state.contractors.map((c) => [c.id, c])),
    [state.contractors]
  );

  const vesselMap = useMemo(
    () => new Map(state.vessels.map((v) => [v.id, v])),
    [state.vessels]
  );

  const generatedAt = new Date().toLocaleString();
  const endWindowDate = windowDays[windowDays.length - 1]?.date || state.project.asOfDate;

  const totalHours =
    Math.round(
      (windowDays.reduce(
        (sum, d) => sum + d.activities.reduce((s, a) => s + a.durationMinutes, 0),
        0
      ) /
        60) *
        10
    ) / 10;

  const peakPob = windowDays.reduce(
    (max, d) => Math.max(max, d.pob?.closingPob ?? 0),
    0
  );
  const criticalCallouts = callouts.filter(
    (c) => c.urgency === 'Overdue' || c.urgency === 'Due Today' || c.urgency === 'Due Soon'
  );

  return (
    <div className="space-y-5">
      {/* Print Controls Toolbar (Hidden during print) */}
      <div className="no-print rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Scope:</span>
            <div className="inline-flex rounded border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
              {([14, 21] as LookaheadHorizon[]).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setPrintHorizon(h)}
                  className={`px-2.5 py-1 rounded-sm font-medium cursor-pointer ${
                    printHorizon === h
                      ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {h}-Day Lookahead
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-slate-700 dark:text-slate-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSummary}
                onChange={(e) => setIncludeSummary(e.target.checked)}
              />
              Executive Summary
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSchedule}
                onChange={(e) => setIncludeSchedule(e.target.checked)}
              />
              24h Activity Schedule
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includePob}
                onChange={(e) => setIncludePob(e.target.checked)}
              />
              POB Mob/Demob
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeMarineLoadout}
                onChange={(e) => setIncludeMarineLoadout(e.target.checked)}
              />
              Marine & Loadout
            </label>
          </div>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Printer className="w-4 h-4" />
          Print / Save Stakeholder PDF
        </button>
      </div>

      {/* Formal Stakeholder Report Paper Sheet */}
      <div className="rounded-lg border border-slate-300 bg-white text-slate-900 p-6 md:p-8 shadow-sm print:border-0 print:p-0 print:shadow-none">
        {/* Formal Report Header Block */}
        <div className="border-b-2 border-slate-900 pb-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
              Drilling & Well Operations Stakeholder Lookahead
            </div>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              {state.project.projectName}
            </h1>
            <div className="mt-1 text-xs text-slate-700">
              Operator / Field: <strong>{state.project.operatorField}</strong> · Rig:{' '}
              <strong>
                {state.rig.rigName} ({state.rig.rigType})
              </strong>{' '}
              · Well: <strong>{state.rig.wellId}</strong> · {state.rig.waterDepthOrLocation}
            </div>
          </div>

          <div className="text-right text-xs font-mono tabular-nums space-y-0.5">
            <div>
              <strong>Horizon:</strong> {printHorizon}-Day Rolling Lookahead
            </div>
            <div>
              <strong>Window:</strong> {formatShortDate(state.project.asOfDate)} –{' '}
              {formatShortDate(endWindowDate)}
            </div>
            <div>
              <strong>As-Of Date:</strong> {formatFullDate(state.project.asOfDate)}
            </div>
            <div className="text-slate-500">Generated: {generatedAt}</div>
          </div>
        </div>

        {/* Section 1: Executive Summary */}
        {includeSummary && (
          <div className="mt-5 print-avoid-break">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
              01. Executive Operations Summary
            </h2>
            <div className="mt-3 grid grid-cols-4 gap-3 text-xs">
              <div className="border border-slate-300 p-2.5">
                <div className="text-slate-500">Planned Rig Hours</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                  {totalHours} hrs
                </div>
              </div>
              <div className="border border-slate-300 p-2.5">
                <div className="text-slate-500">Peak POB / Capacity</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                  {peakPob} / {state.rig.pobCapacity} pax
                </div>
              </div>
              <div className="border border-slate-300 p-2.5">
                <div className="text-slate-500">Urgent Call-Outs</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                  {criticalCallouts.length} items
                </div>
              </div>
              <div className="border border-slate-300 p-2.5">
                <div className="text-slate-500">Scheduled Vessel Legs</div>
                <div className="mt-0.5 font-mono text-base font-bold tabular-nums">
                  {state.vesselMovements.length} legs
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Section 2: Daily 24-Hour Activity Schedule */}
        {includeSchedule && (
          <div className="mt-6">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
              02. {printHorizon}-Day Sequential 24-Hour Activity Schedule
            </h2>
            <table className="mt-2.5 w-full text-left border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-100 border-y border-slate-300 font-semibold text-slate-700">
                  <th className="py-1.5 px-2 w-24">Date</th>
                  <th className="py-1.5 px-2 w-24">Time (00–24)</th>
                  <th className="py-1.5 px-2 w-14 text-right">Hrs</th>
                  <th className="py-1.5 px-2 w-32">Section / Phase</th>
                  <th className="py-1.5 px-2">Operation Description & Notes</th>
                  <th className="py-1.5 px-2 w-28">Contractor</th>
                  <th className="py-1.5 px-2 w-24">Status / Var</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {windowDays.map((day) =>
                  day.activities.length === 0 ? (
                    <tr key={day.date} className="print-avoid-break">
                      <td className="py-1.5 px-2 font-mono font-semibold tabular-nums">
                        {formatShortDate(day.date)}
                      </td>
                      <td colSpan={6} className="py-1.5 px-2 text-slate-400 italic">
                        No operations scheduled.
                      </td>
                    </tr>
                  ) : (
                    day.activities.map((act, idx) => {
                      const contractor = act.contractorId
                        ? contractorMap.get(act.contractorId)
                        : undefined;
                      const variance = getActivityVariance(act);
                      return (
                        <tr key={act.id} className="print-avoid-break">
                          <td className="py-1.5 px-2 font-mono font-semibold tabular-nums align-top">
                            {idx === 0 ? formatShortDate(day.date) : ''}
                          </td>
                          <td className="py-1.5 px-2 font-mono tabular-nums align-top">
                            {minutesToHHMM(act.startMinute)}–{minutesToHHMM(act.endMinute)}
                            {act.isTimeLocked ? ' [LOCK]' : ''}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums align-top">
                            {formatDurationHours(act.durationMinutes)}
                          </td>
                          <td className="py-1.5 px-2 align-top">{act.holeSection}</td>
                          <td className="py-1.5 px-2 align-top">
                            <span className="font-semibold">{act.title}</span>
                            {act.notes ? ` — ${act.notes}` : ''}
                          </td>
                          <td className="py-1.5 px-2 align-top">
                            {contractor ? contractor.name.split(' ')[0] : '—'}
                          </td>
                          <td className="py-1.5 px-2 align-top">
                            {act.status}
                            {variance.kind !== 'on-plan' ? ` (${variance.label})` : ''}
                          </td>
                        </tr>
                      );
                    })
                  )
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Section 3: Personnel POB Mob/Demob Table */}
        {includePob && (
          <div className="mt-6 print-page-break">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
              03. Personnel (POB) Mobilization & Demobilization Plan
            </h2>
            <table className="mt-2.5 w-full text-left border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-100 border-y border-slate-300 font-semibold text-slate-700">
                  <th className="py-1.5 px-2 w-24">Date</th>
                  <th className="py-1.5 px-2 w-16 text-right">Open</th>
                  <th className="py-1.5 px-2 w-24 text-right">Chopper +/-</th>
                  <th className="py-1.5 px-2 w-24 text-right">FCB +/-</th>
                  <th className="py-1.5 px-2 w-20 text-right">Close POB</th>
                  <th className="py-1.5 px-2">Breakdown by Company / Role & Mode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {windowDays.map((day) => {
                  const pob = day.pob;
                  const entries = state.pobMovements.filter((m) => m.date === day.date);
                  return (
                    <tr key={day.date} className="print-avoid-break">
                      <td className="py-1.5 px-2 font-mono font-semibold tabular-nums">
                        {formatShortDate(day.date)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                        {pob?.openingPob}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                        +{pob?.chopperMob} / -{pob?.chopperDemob}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                        +{pob?.fcbMob} / -{pob?.fcbDemob}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-bold tabular-nums">
                        {pob?.closingPob}
                        {pob && pob.closingPob > pob.capacity ? ' (!)' : ''}
                      </td>
                      <td className="py-1.5 px-2">
                        {entries.length === 0
                          ? '—'
                          : entries
                              .map((e) => {
                                const c = contractorMap.get(e.contractorId);
                                return `${c?.name.split(' ')[0] || 'Co'} (${e.roleDiscipline}, ${e.transportMode}: +${e.mobCount}/-${e.demobCount})`;
                              })
                              .join(' · ')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Section 4: Vessel Movements & Equipment Loadout Summary */}
        {includeMarineLoadout && (
          <div className="mt-6 print-avoid-break space-y-5">
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
                04. Marine Vessel Movements
              </h2>
              <table className="mt-2.5 w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-100 border-y border-slate-300 font-semibold text-slate-700">
                    <th className="py-1.5 px-2">Vessel</th>
                    <th className="py-1.5 px-2">Route</th>
                    <th className="py-1.5 px-2">ETD / ETA</th>
                    <th className="py-1.5 px-2">Operation & Cargo</th>
                    <th className="py-1.5 px-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {state.vesselMovements.map((vm) => (
                    <tr key={vm.id}>
                      <td className="py-1.5 px-2 font-semibold">
                        {vesselMap.get(vm.vesselId)?.name || 'Vessel'}
                      </td>
                      <td className="py-1.5 px-2">
                        {vm.origin} → {vm.destination}
                      </td>
                      <td className="py-1.5 px-2 font-mono tabular-nums">
                        {formatShortDate(vm.etdDate)} {vm.etdTime} / {formatShortDate(vm.etaDate)} {vm.etaTime}
                      </td>
                      <td className="py-1.5 px-2">
                        {vm.operationType}: {vm.assignedCargo}
                      </td>
                      <td className="py-1.5 px-2">{vm.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800 border-b border-slate-300 pb-1">
                05. Equipment Call-Out & Whereabouts Summary
              </h2>
              <table className="mt-2.5 w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-100 border-y border-slate-300 font-semibold text-slate-700">
                    <th className="py-1.5 px-2">Code / Equipment</th>
                    <th className="py-1.5 px-2 text-right">Qty</th>
                    <th className="py-1.5 px-2">Needed For</th>
                    <th className="py-1.5 px-2">Call-Out Due</th>
                    <th className="py-1.5 px-2">Whereabouts</th>
                    <th className="py-1.5 px-2">Readiness</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {callouts.map((c) => (
                    <tr key={`${c.activityId}-${c.requirementId}`}>
                      <td className="py-1.5 px-2 font-semibold">
                        {c.equipment.code} · {c.equipment.name}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                        {c.quantity} {c.equipment.unit}
                      </td>
                      <td className="py-1.5 px-2">
                        {formatShortDate(c.activityDate)} · {c.activityTitle}
                      </td>
                      <td className="py-1.5 px-2 font-mono tabular-nums">
                        {formatShortDate(c.callOutDeadline)} ({c.urgency})
                      </td>
                      <td className="py-1.5 px-2">{c.equipment.whereabouts}</td>
                      <td className="py-1.5 px-2 font-semibold">{c.readinessStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
