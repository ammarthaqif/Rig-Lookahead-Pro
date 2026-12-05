import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  MapPin,
  Plus,
  Ship,
  Trash2,
  Users,
} from 'lucide-react';
import {
  CampaignState,
  EquipmentWhereabouts,
  LookaheadHorizon,
  PobMovement,
  TransportMode,
  VesselMovement,
  VesselMovementStatus,
} from '../types/operations';
import { computeDailyPobLedger } from '../engine/lookaheadEngine';
import { formatShortDate, getDateRangeISO } from '../utils/dateUtils';
import {
  getAllCrewTransportOptions,
  inferCrewRouteGroupAndTone,
  mergeUniqueTransportTypes,
} from '../utils/transportTypes';
import { StatusTag, vesselStatusTone, whereaboutsTone } from './StatusBadge';

interface PobMarineViewProps {
  state: CampaignState;
  horizon: LookaheadHorizon;
  onUpdateCustomTransportTypes?: (types: string[]) => void;
  onAddPobMovement: (entry: Omit<PobMovement, 'id'>) => void;
  onDeletePobMovement: (id: string) => void;
  onAddVesselMovement: (entry: Omit<VesselMovement, 'id'>) => void;
  onUpdateVesselMovementStatus: (id: string, status: VesselMovementStatus) => void;
  onDeleteVesselMovement: (id: string) => void;
  onUpdateEquipmentWhereabouts: (
    equipmentId: string,
    whereabouts: EquipmentWhereabouts,
    assignedVesselId?: string
  ) => void;
}

export const PobMarineView: React.FC<PobMarineViewProps> = ({
  state,
  horizon,
  onUpdateCustomTransportTypes,
  onAddPobMovement,
  onDeletePobMovement,
  onAddVesselMovement,
  onUpdateVesselMovementStatus,
  onDeleteVesselMovement,
  onUpdateEquipmentWhereabouts,
}) => {
  const [subTab, setSubTab] = useState<'pob' | 'marine'>('pob');
  const [whereaboutsFilter, setWhereaboutsFilter] = useState<string>('ALL');

  // POB modal state
  const [showAddPob, setShowAddPob] = useState(false);
  const [pobDate, setPobDate] = useState(state.project.asOfDate);
  const [pobContractorId, setPobContractorId] = useState(state.contractors[0]?.id || '');
  const [pobRole, setPobRole] = useState('');
  const [pobMob, setPobMob] = useState(4);
  const [pobDemob, setPobDemob] = useState(4);
  const [pobMode, setPobMode] = useState<TransportMode>('Chopper');
  const [newTransportInput, setNewTransportInput] = useState('');
  const [pobRef, setPobRef] = useState('HELI-FLT');
  const [pobNotes, setPobNotes] = useState('');

  const transportOptions = useMemo(
    () => getAllCrewTransportOptions(state),
    [state]
  );

  // Vessel Movement modal state
  const [showAddVesselMov, setShowAddVesselMov] = useState(false);
  const [vmVesselId, setVmVesselId] = useState(state.vessels[0]?.id || '');
  const [vmOrigin, setVmOrigin] = useState('Sample Supply Base');
  const [vmDest, setVmDest] = useState(state.rig.rigName);
  const [vmEtdDate, setVmEtdDate] = useState(state.project.asOfDate);
  const [vmEtdTime, setVmEtdTime] = useState('06:00');
  const [vmEtaDate, setVmEtaDate] = useState(state.project.asOfDate);
  const [vmEtaTime, setVmEtaTime] = useState('16:00');
  const [vmOpType, setVmOpType] = useState<VesselMovement['operationType']>('Cargo Ops');
  const [vmCargo, setVmCargo] = useState('');

  const windowDates = useMemo(
    () => getDateRangeISO(state.project.asOfDate, horizon),
    [state.project.asOfDate, horizon]
  );

  const pobLedger = useMemo(
    () => computeDailyPobLedger(state, windowDates),
    [state, windowDates]
  );

  const dailyPobRows = useMemo(
    () => windowDates.map((d) => pobLedger[d]).filter(Boolean),
    [windowDates, pobLedger]
  );

  const contractorMap = useMemo(
    () => new Map(state.contractors.map((c) => [c.id, c])),
    [state.contractors]
  );

  const vesselMap = useMemo(
    () => new Map(state.vessels.map((v) => [v.id, v])),
    [state.vessels]
  );

  const peakPob = dailyPobRows.reduce((m, r) => Math.max(m, r.closingPob), 0);
  const maxChartVal = Math.max(state.rig.pobCapacity + 15, peakPob + 10, 140);

  const filteredEquipment = useMemo(() => {
    if (whereaboutsFilter === 'ALL') return state.equipment;
    return state.equipment.filter((e) => e.whereabouts === whereaboutsFilter);
  }, [state.equipment, whereaboutsFilter]);

  const whereaboutsCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const eq of state.equipment) {
      counts[eq.whereabouts] = (counts[eq.whereabouts] || 0) + 1;
    }
    return counts;
  }, [state.equipment]);

  return (
    <div className="space-y-5">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] px-4 py-2.5">
        <div className="inline-flex items-center rounded border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setSubTab('pob')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'pob'
                ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Personnel (POB) Mob / Demob Plan
          </button>
          <button
            type="button"
            onClick={() => setSubTab('marine')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'marine'
                ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Ship className="w-3.5 h-3.5" />
            Vessel Movements & Equipment Whereabouts
          </button>
        </div>

        {subTab === 'pob' ? (
          <button
            type="button"
            onClick={() => {
              setPobDate(state.project.asOfDate);
              setShowAddPob(true);
            }}
            className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Log Pax Mob / Demob
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setVmEtdDate(state.project.asOfDate);
              setVmEtaDate(state.project.asOfDate);
              setShowAddVesselMov(true);
            }}
            className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Schedule Vessel Leg
          </button>
        )}
      </div>

      {subTab === 'pob' && (
        <div className="space-y-5">
          {/* POB Capacity Trend SVG Chart */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {horizon}-Day Running POB Forecast vs. Rig Capacity ({state.rig.pobCapacity} beds)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Opening POB ({state.rig.openingPob}) + Daily Chopper & FCB Mob - Demob
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                <span className="text-slate-600 dark:text-slate-300">
                  Peak POB: <strong>{peakPob}</strong>
                </span>
                <span className="text-rose-600 dark:text-rose-400">
                  Max Limit: <strong>{state.rig.pobCapacity}</strong>
                </span>
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${Math.max(700, dailyPobRows.length * 44)} 170`}
                className="w-full min-w-[680px] h-44"
                role="img"
                aria-label="Daily POB Forecast Chart"
              >
                {/* Capacity Threshold Dashed Line */}
                {(() => {
                  const capY = 140 - (state.rig.pobCapacity / maxChartVal) * 120;
                  return (
                    <>
                      <line
                        x1="28"
                        y1={capY}
                        x2={dailyPobRows.length * 44 + 20}
                        y2={capY}
                        stroke="#EF4444"
                        strokeWidth="1.5"
                        strokeDasharray="5 4"
                      />
                      <text
                        x="32"
                        y={capY - 4}
                        fill="#EF4444"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        CAP {state.rig.pobCapacity}
                      </text>
                    </>
                  );
                })()}

                {dailyPobRows.map((row, idx) => {
                  const x = 36 + idx * 44;
                  const barH = Math.max(4, (row.closingPob / maxChartVal) * 120);
                  const y = 140 - barH;
                  const fill =
                    row.status === 'Over Capacity'
                      ? '#EF4444'
                      : row.status === 'Near Capacity'
                        ? '#F59E0B'
                        : '#0EA5E9';
                  return (
                    <g key={row.date}>
                      <rect x={x} y={y} width="26" height={barH} rx="2" fill={fill} opacity="0.88" />
                      <text
                        x={x + 13}
                        y={y - 4}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                        fill="currentColor"
                        className="text-slate-700 dark:text-slate-200"
                      >
                        {row.closingPob}
                      </text>
                      <text
                        x={x + 13}
                        y="156"
                        textAnchor="middle"
                        fontSize="9"
                        fontFamily="JetBrains Mono, monospace"
                        fill="currentColor"
                        className="text-slate-500 dark:text-slate-400"
                      >
                        {formatShortDate(row.date).split(' ')[0]}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Daily Running POB Ledger Table */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1520] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3 text-right">Open POB</th>
                    <th className="py-2.5 px-3 text-right">Chopper IN/OUT</th>
                    <th className="py-2.5 px-3 text-right">FCB IN/OUT</th>
                    <th className="py-2.5 px-3 text-right">Other/Vessel IN/OUT</th>
                    <th className="py-2.5 px-3 text-right">Closing POB</th>
                    <th className="py-2.5 px-3">Capacity Status</th>
                    <th className="py-2.5 px-3">Crew Movements by Contractor & Mode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                  {dailyPobRows.map((row) => {
                    const dayEntries = state.pobMovements.filter((m) => m.date === row.date);
                    return (
                      <tr
                        key={row.date}
                        className={
                          row.status === 'Over Capacity'
                            ? 'bg-rose-50/60 dark:bg-rose-950/20'
                            : row.status === 'Near Capacity'
                              ? 'bg-amber-50/40 dark:bg-amber-950/15'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="py-2.5 px-3 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 align-top">
                          {formatShortDate(row.date)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums align-top">
                          {row.openingPob}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums align-top">
                          <span className="text-emerald-600 dark:text-emerald-400">+{row.chopperMob}</span>
                          {' / '}
                          <span className="text-amber-600 dark:text-amber-400">-{row.chopperDemob}</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums align-top">
                          <span className="text-emerald-600 dark:text-emerald-400">+{row.fcbMob}</span>
                          {' / '}
                          <span className="text-amber-600 dark:text-amber-400">-{row.fcbDemob}</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums align-top">
                          <span className="text-emerald-600 dark:text-emerald-400">+{row.otherMob}</span>
                          {' / '}
                          <span className="text-amber-600 dark:text-amber-400">-{row.otherDemob}</span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 align-top">
                          {row.closingPob} / {row.capacity}
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          {row.status === 'Over Capacity' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              OVER CAPACITY
                            </span>
                          ) : row.status === 'Near Capacity' ? (
                            <StatusTag label="NEAR LIMIT" tone="amber" />
                          ) : (
                            <StatusTag label="NOMINAL" tone="emerald" />
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-top">
                          {dayEntries.length === 0 ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <div className="space-y-1">
                              {dayEntries.map((entry) => {
                                const c = contractorMap.get(entry.contractorId);
                                return (
                                  <div
                                    key={entry.id}
                                    className="flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-2 py-1"
                                  >
                                    <div>
                                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                                        {c?.name || 'Contractor'}
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">
                                        {' '}· {entry.roleDiscipline} · {entry.transportMode} ({entry.flightOrVesselRef})
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <span className="font-mono tabular-nums font-semibold">
                                        +{entry.mobCount} / -{entry.demobCount}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => onDeletePobMovement(entry.id)}
                                        className="text-rose-500 hover:text-rose-700 cursor-pointer"
                                        title="Remove Movement"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'marine' && (
        <div className="space-y-5">
          {/* Vessel Fleet & Transit Schedule */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Anchor className="w-4 h-4 text-amber-500" />
                Marine Vessel Movements & Cargo Legs
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {state.vessels.length} active fleet vessels · {state.vesselMovements.length} scheduled legs
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1520] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3.5">Vessel</th>
                    <th className="py-2.5 px-3.5">Route (Origin → Destination)</th>
                    <th className="py-2.5 px-3.5 w-36">ETD</th>
                    <th className="py-2.5 px-3.5 w-36">ETA</th>
                    <th className="py-2.5 px-3.5">Operation & Assigned Cargo</th>
                    <th className="py-2.5 px-3.5 w-36">Status</th>
                    <th className="py-2.5 px-3.5 w-14 text-right">Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                  {state.vesselMovements.map((vm) => {
                    const vessel = vesselMap.get(vm.vesselId);
                    return (
                      <tr key={vm.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3.5 font-semibold text-slate-900 dark:text-slate-100">
                          {vessel?.name || 'Unknown Vessel'}
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                            {vessel?.type} · {vessel?.deckCapacityMt} MT deck
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-700 dark:text-slate-300">
                          {vm.origin} → {vm.destination}
                        </td>
                        <td className="py-2.5 px-3.5 font-mono tabular-nums">
                          {formatShortDate(vm.etdDate)} {vm.etdTime}
                        </td>
                        <td className="py-2.5 px-3.5 font-mono tabular-nums">
                          {formatShortDate(vm.etaDate)} {vm.etaTime}
                        </td>
                        <td className="py-2.5 px-3.5">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {vm.operationType}
                          </span>
                          <div className="text-slate-500 dark:text-slate-400">
                            {vm.assignedCargo || 'General deck backload'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5">
                          <select
                            value={vm.status}
                            onChange={(e) =>
                              onUpdateVesselMovementStatus(
                                vm.id,
                                e.target.value as VesselMovementStatus
                              )
                            }
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs"
                          >
                            <option value="Scheduled">Scheduled</option>
                            <option value="Underway">Underway</option>
                            <option value="Alongside Rig">Alongside Rig</option>
                            <option value="Completed">Completed</option>
                          </select>
                          <div className="mt-1">
                            <StatusTag label={vm.status} tone={vesselStatusTone(vm.status)} />
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteVesselMovement(vm.id)}
                            className="text-rose-500 hover:text-rose-700 cursor-pointer"
                            title="Delete Vessel Leg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Equipment Whereabouts Tracker */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-sky-500" />
                Equipment & Materials Physical Whereabouts
              </h3>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {[
                  'ALL',
                  'On Rig Deck',
                  'Downhole',
                  'Onboard Vessel',
                  'In Transit',
                  'Quayside / Loadout Yard',
                  'Supply Base',
                ].map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => setWhereaboutsFilter(loc)}
                    className={`px-2 py-1 rounded border text-[11px] font-medium cursor-pointer transition-colors ${
                      whereaboutsFilter === loc
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {loc === 'ALL' ? `All (${state.equipment.length})` : `${loc} (${whereaboutsCounts[loc] || 0})`}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1520] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3.5">Code / Item</th>
                    <th className="py-2.5 px-3.5">Category</th>
                    <th className="py-2.5 px-3.5 text-right">Stock Qty</th>
                    <th className="py-2.5 px-3.5">Shore Base</th>
                    <th className="py-2.5 px-3.5 w-44">Assigned Vessel</th>
                    <th className="py-2.5 px-3.5 w-48">Current Whereabouts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                  {filteredEquipment.map((eq) => (
                    <tr key={eq.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {eq.name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {eq.code} · {eq.leadTimeDays}d call-out lead
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-slate-600 dark:text-slate-300">
                        {eq.category}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-semibold">
                        {eq.quantityOnHand} {eq.unit}
                      </td>
                      <td className="py-2.5 px-3.5 text-slate-600 dark:text-slate-300">
                        {eq.loadoutBase}
                      </td>
                      <td className="py-2.5 px-3.5">
                        <select
                          value={eq.assignedVesselId || ''}
                          onChange={(e) =>
                            onUpdateEquipmentWhereabouts(
                              eq.id,
                              eq.whereabouts,
                              e.target.value || undefined
                            )
                          }
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs"
                        >
                          <option value="">-- None --</option>
                          {state.vessels.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3.5">
                        <select
                          value={eq.whereabouts}
                          onChange={(e) =>
                            onUpdateEquipmentWhereabouts(
                              eq.id,
                              e.target.value as EquipmentWhereabouts,
                              eq.assignedVesselId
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
                          <StatusTag label={eq.whereabouts} tone={whereaboutsTone(eq.whereabouts)} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add POB Movement Modal */}
      {showAddPob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const inferred = inferCrewRouteGroupAndTone(pobMode);
              onAddPobMovement({
                date: pobDate,
                contractorId: pobContractorId,
                roleDiscipline: pobRole.trim() || 'Field Crew',
                mobCount: Math.max(0, pobMob),
                demobCount: Math.max(0, pobDemob),
                transportMode: pobMode,
                routeGroup: inferred.routeGroup,
                groupTone: inferred.groupTone,
                flightOrVesselRef: pobRef.trim() || 'Scheduled Manifest',
                notes: pobNotes,
              });
              setShowAddPob(false);
            }}
            className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Log Personnel Mob / Demob Movement
            </h3>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">Date</label>
                <input
                  type="date"
                  required
                  value={pobDate}
                  onChange={(e) => setPobDate(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">Transport Mode</label>
                <select
                  value={pobMode}
                  onChange={(e) => setPobMode(e.target.value as TransportMode)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                >
                  {transportOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
                {onUpdateCustomTransportTypes && (
                  <div className="mt-1.5 flex gap-1">
                    <input
                      type="text"
                      value={newTransportInput}
                      onChange={(e) => setNewTransportInput(e.target.value)}
                      placeholder="+ New type (e.g. AHTS, LCT)"
                      className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = newTransportInput.trim();
                        if (!trimmed) return;
                        onUpdateCustomTransportTypes(
                          mergeUniqueTransportTypes([
                            ...(state.project.customTransportTypes || []),
                            trimmed,
                          ])
                        );
                        setPobMode(trimmed);
                        setNewTransportInput('');
                      }}
                      className="rounded border border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300">Contractor / Company</label>
                <select
                  value={pobContractorId}
                  onChange={(e) => setPobContractorId(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                >
                  {state.contractors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.discipline})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">Role / Discipline</label>
                <input
                  type="text"
                  required
                  value={pobRole}
                  onChange={(e) => setPobRole(e.target.value)}
                  placeholder="e.g., Wireline Logging Crew"
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">Flight / Vessel Ref</label>
                <input
                  type="text"
                  value={pobRef}
                  onChange={(e) => setPobRef(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">Pax Signing IN (Mob)</label>
                <input
                  type="number"
                  min="0"
                  value={pobMob}
                  onChange={(e) => setPobMob(parseInt(e.target.value, 10) || 0)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">Pax Signing OUT (Demob)</label>
                <input
                  type="number"
                  min="0"
                  value={pobDemob}
                  onChange={(e) => setPobDemob(parseInt(e.target.value, 10) || 0)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-mono"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300">Notes</label>
                <input
                  type="text"
                  value={pobNotes}
                  onChange={(e) => setPobNotes(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddPob(false)}
                className="rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Save POB Entry
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Vessel Movement Modal */}
      {showAddVesselMov && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onAddVesselMovement({
                vesselId: vmVesselId,
                origin: vmOrigin,
                destination: vmDest,
                etdDate: vmEtdDate,
                etdTime: vmEtdTime,
                etaDate: vmEtaDate,
                etaTime: vmEtaTime,
                operationType: vmOpType,
                status: 'Scheduled',
                assignedCargo: vmCargo,
              });
              setShowAddVesselMov(false);
            }}
            className="w-full max-w-lg rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Schedule Marine Vessel Movement
            </h3>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">Vessel</label>
                <select
                  value={vmVesselId}
                  onChange={(e) => setVmVesselId(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                >
                  {state.vessels.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.type})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">Operation Type</label>
                <select
                  value={vmOpType}
                  onChange={(e) =>
                    setVmOpType(e.target.value as VesselMovement['operationType'])
                  }
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                >
                  <option value="Cargo Ops">Cargo Ops</option>
                  <option value="Crew Change">Crew Change</option>
                  <option value="Tow / Rig Move">Tow / Rig Move</option>
                  <option value="Standby">Standby</option>
                  <option value="Bunker / Backload">Bunker / Backload</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">Origin</label>
                <input
                  type="text"
                  required
                  value={vmOrigin}
                  onChange={(e) => setVmOrigin(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">Destination</label>
                <input
                  type="text"
                  required
                  value={vmDest}
                  onChange={(e) => setVmDest(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">ETD Date & Time</label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="date"
                    value={vmEtdDate}
                    onChange={(e) => setVmEtdDate(e.target.value)}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2 font-mono"
                  />
                  <input
                    type="time"
                    value={vmEtdTime}
                    onChange={(e) => setVmEtdTime(e.target.value)}
                    className="w-24 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">ETA Date & Time</label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="date"
                    value={vmEtaDate}
                    onChange={(e) => setVmEtaDate(e.target.value)}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2 font-mono"
                  />
                  <input
                    type="time"
                    value={vmEtaTime}
                    onChange={(e) => setVmEtaTime(e.target.value)}
                    className="w-24 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2 font-mono"
                  />
                </div>
              </div>
              <div className="col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300">Assigned Cargo / Deck Manifest</label>
                <input
                  type="text"
                  value={vmCargo}
                  onChange={(e) => setVmCargo(e.target.value)}
                  placeholder="e.g., 9 ⅝&quot; Casing (175 jts) + 650 bbl SOBM"
                  className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddVesselMov(false)}
                className="rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Schedule Vessel Leg
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
