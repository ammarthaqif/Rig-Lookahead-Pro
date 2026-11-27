import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Filter,
  Package,
  Plus,
  Search,
} from 'lucide-react';
import {
  CampaignState,
  EquipmentWhereabouts,
  LoadoutReadinessStatus,
  LookaheadHorizon,
} from '../types/operations';
import { computeEquipmentCallouts } from '../engine/lookaheadEngine';
import { formatShortDate } from '../utils/dateUtils';
import { readinessTone, StatusTag, whereaboutsTone } from './StatusBadge';

interface EquipmentLoadoutViewProps {
  state: CampaignState;
  horizon: LookaheadHorizon;
  onUpdateCalloutReadiness: (
    activityId: string,
    requirementId: string,
    status: LoadoutReadinessStatus,
    targetVesselId?: string
  ) => void;
  onUpdateEquipmentWhereabouts: (
    equipmentId: string,
    whereabouts: EquipmentWhereabouts,
    assignedVesselId?: string
  ) => void;
  onLinkEquipmentToActivity: (
    activityId: string,
    equipmentId: string,
    quantity: number,
    targetVesselId?: string
  ) => void;
}

const READINESS_STEPS: LoadoutReadinessStatus[] = [
  'Pending Call-Out',
  'Called Out',
  'Staging at Base',
  'Loaded on Vessel',
  'Received on Rig',
];

export const EquipmentLoadoutView: React.FC<EquipmentLoadoutViewProps> = ({
  state,
  horizon,
  onUpdateCalloutReadiness,
  onUpdateEquipmentWhereabouts,
  onLinkEquipmentToActivity,
}) => {
  const [scopeDays, setScopeDays] = useState<number>(horizon);
  const [vesselFilter, setVesselFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Quick link modal state
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkActivityId, setLinkActivityId] = useState<string>('');
  const [linkEquipmentId, setLinkEquipmentId] = useState<string>(state.equipment[0]?.id || '');
  const [linkQty, setLinkQty] = useState<number>(1);
  const [linkVesselId, setLinkVesselId] = useState<string>(state.vessels[0]?.id || '');

  const allCallouts = useMemo(
    () => computeEquipmentCallouts(state, scopeDays === 999 ? undefined : scopeDays),
    [state, scopeDays]
  );

  const filteredCallouts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allCallouts.filter((row) => {
      if (vesselFilter !== 'ALL' && row.targetVessel?.id !== vesselFilter) return false;
      if (statusFilter !== 'ALL' && row.readinessStatus !== statusFilter) return false;
      if (q) {
        const hay = `${row.equipment.code} ${row.equipment.name} ${row.activityTitle} ${row.holeSection}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allCallouts, vesselFilter, statusFilter, searchQuery]);

  const summary = useMemo(() => {
    return {
      total: allCallouts.length,
      overdue: allCallouts.filter((c) => c.urgency === 'Overdue').length,
      dueTodayOrSoon: allCallouts.filter(
        (c) => c.urgency === 'Due Today' || c.urgency === 'Due Soon'
      ).length,
      received: allCallouts.filter((c) => c.readinessStatus === 'Received on Rig').length,
    };
  }, [allCallouts]);

  const upcomingActivities = useMemo(
    () =>
      state.activities
        .filter((a) => a.date >= state.project.asOfDate)
        .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute),
    [state.activities, state.project.asOfDate]
  );

  const openLinkModal = () => {
    setLinkActivityId(upcomingActivities[0]?.id || '');
    setLinkEquipmentId(state.equipment[0]?.id || '');
    setLinkQty(1);
    setLinkVesselId(state.equipment[0]?.assignedVesselId || state.vessels[0]?.id || '');
    setShowLinkModal(true);
  };

  return (
    <div className="space-y-5">
      {/* Call-Out Urgency KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Loadout Items ({scopeDays === 999 ? 'Campaign' : `${scopeDays}d`})
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {summary.total}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Linked to upcoming operations
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Overdue Call-Outs
          </div>
          <div
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              summary.overdue > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {summary.overdue}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Past lead-time order date
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Due Today / Within 48h
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {summary.dueTodayOrSoon}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Action required with shore base
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Received on Rig
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {summary.received} / {summary.total}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Verified on rig deck
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="inline-flex items-center rounded border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
            {[
              { label: '7-Day', val: 7 },
              { label: '14-Day', val: 14 },
              { label: '21-Day', val: 21 },
              { label: 'All Campaign', val: 999 },
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => setScopeDays(opt.val)}
                className={`px-2.5 py-1 rounded-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  scopeDays === opt.val
                    ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={vesselFilter}
              onChange={(e) => setVesselFilter(e.target.value)}
              className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-xs"
            >
              <option value="ALL">All Target Vessels</option>
              {state.vessels.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.type})
                </option>
              ))}
            </select>
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-xs"
          >
            <option value="ALL">All Readiness States</option>
            {READINESS_STEPS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search item, code, activity..."
              className="pl-8 pr-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs w-52"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={openLinkModal}
          className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Schedule Equipment Call-Out
        </button>
      </div>

      {/* Loadout List Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1520] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3.5">Equipment Item / Code</th>
                <th className="py-2.5 px-3.5 w-24 text-right">Qty</th>
                <th className="py-2.5 px-3.5">Needed For Activity & Date</th>
                <th className="py-2.5 px-3.5 w-36">Call-Out Deadline</th>
                <th className="py-2.5 px-3.5 w-44">Target Vessel</th>
                <th className="py-2.5 px-3.5 w-44">Current Whereabouts</th>
                <th className="py-2.5 px-3.5 w-48">Loadout Checklist Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
              {filteredCallouts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    No equipment call-outs match the selected filters in this horizon.
                  </td>
                </tr>
              ) : (
                filteredCallouts.map((row) => (
                  <tr key={`${row.activityId}-${row.requirementId}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-3.5 align-top">
                      <div className="flex items-start gap-2">
                        <Package className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {row.equipment.name}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {row.equipment.code} · {row.equipment.category} · Base: {row.equipment.loadoutBase}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {row.quantity} {row.equipment.unit}
                    </td>

                    <td className="py-3 px-3.5 align-top">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {row.activityTitle}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        Req: {formatShortDate(row.activityDate)} · {row.holeSection}
                      </div>
                    </td>

                    <td className="py-3 px-3.5 align-top">
                      <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatShortDate(row.callOutDeadline)}
                      </div>
                      <div className="mt-1 flex items-center gap-1">
                        {row.urgency === 'Overdue' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                            <AlertCircle className="w-3 h-3" />
                            Overdue ({Math.abs(row.daysUntilCallOut)}d)
                          </span>
                        ) : row.urgency === 'Due Today' ? (
                          <StatusTag label="DUE TODAY" tone="amber" />
                        ) : row.urgency === 'Due Soon' ? (
                          <StatusTag label={`IN ${row.daysUntilCallOut}d`} tone="amber" />
                        ) : row.urgency === 'Complete' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="w-3 h-3" />
                            On Rig
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {row.equipment.leadTimeDays}d lead · in {row.daysUntilCallOut}d
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-3.5 align-top">
                      <select
                        value={row.targetVessel?.id || ''}
                        onChange={(e) =>
                          onUpdateCalloutReadiness(
                            row.activityId,
                            row.requirementId,
                            row.readinessStatus,
                            e.target.value || undefined
                          )
                        }
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs"
                      >
                        <option value="">-- Assign Vessel --</option>
                        {state.vessels.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-3 px-3.5 align-top">
                      <select
                        value={row.equipment.whereabouts}
                        onChange={(e) =>
                          onUpdateEquipmentWhereabouts(
                            row.equipment.id,
                            e.target.value as EquipmentWhereabouts,
                            row.targetVessel?.id
                          )
                        }
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs"
                      >
                        <option value="Supply Base">Supply Base</option>
                        <option value="Quayside / Loadout Yard">Quayside / Loadout Yard</option>
                        <option value="Onboard Vessel">Onboard Vessel</option>
                        <option value="In Transit">In Transit</option>
                        <option value="On Rig Deck">On Rig Deck</option>
                        <option value="Downhole">Downhole</option>
                      </select>
                      <div className="mt-1">
                        <StatusTag
                          label={row.equipment.whereabouts}
                          tone={whereaboutsTone(row.equipment.whereabouts)}
                        />
                      </div>
                    </td>

                    <td className="py-3 px-3.5 align-top">
                      <select
                        value={row.readinessStatus}
                        onChange={(e) =>
                          onUpdateCalloutReadiness(
                            row.activityId,
                            row.requirementId,
                            e.target.value as LoadoutReadinessStatus,
                            row.targetVessel?.id
                          )
                        }
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs font-medium"
                      >
                        {READINESS_STEPS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                      <div className="mt-1">
                        <StatusTag
                          label={row.readinessStatus}
                          tone={readinessTone(row.readinessStatus)}
                        />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Link Equipment Modal */}
      {showLinkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!linkActivityId || !linkEquipmentId) return;
              onLinkEquipmentToActivity(
                linkActivityId,
                linkEquipmentId,
                linkQty,
                linkVesselId || undefined
              );
              setShowLinkModal(false);
            }}
            className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Schedule Equipment Call-Out
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Link an item from the Equipment Master Catalog to an upcoming sequential activity.
            </p>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Target Activity
                </label>
                <select
                  value={linkActivityId}
                  onChange={(e) => setLinkActivityId(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                >
                  {upcomingActivities.map((a) => (
                    <option key={a.id} value={a.id}>
                      {formatShortDate(a.date)} · {a.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Equipment / Tool / Tubular
                </label>
                <select
                  value={linkEquipmentId}
                  onChange={(e) => setLinkEquipmentId(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                >
                  {state.equipment.map((eq) => (
                    <option key={eq.id} value={eq.id}>
                      {eq.code} · {eq.name} ({eq.leadTimeDays}d lead)
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    Quantity Needed
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={linkQty}
                    onChange={(e) => setLinkQty(parseInt(e.target.value, 10) || 1)}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    Assigned Vessel
                  </label>
                  <select
                    value={linkVesselId}
                    onChange={(e) => setLinkVesselId(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                  >
                    <option value="">-- Unassigned --</option>
                    {state.vessels.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLinkModal(false)}
                className="rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Add Call-Out
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
