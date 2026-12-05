import React, { useMemo, useState } from 'react';
import { Plus, Save, Trash2, X } from 'lucide-react';
import {
  CampaignState,
  CrewGroupTone,
  DailyVesselPlacement,
  EquipmentPackageTransfer,
  PobMovement,
  TransportMode,
} from '../types/operations';
import { DailyPobSummary } from '../engine/lookaheadEngine';
import { formatLongDayColumnHeader } from '../utils/dateUtils';
import {
  getAllCrewTransportOptions,
  getAllVesselTypeOptions,
  inferCrewRouteGroupAndTone,
  mergeUniqueTransportTypes,
} from '../utils/transportTypes';

export type BoardEditModalMode = 'TO_RIG' | 'FROM_RIG' | 'CREWCHANGE' | 'VESSELS';

interface BoardCellEditModalProps {
  mode: BoardEditModalMode;
  date: string;
  state: CampaignState;
  dayPob?: DailyPobSummary;
  onUpdateCustomTransportTypes?: (types: string[]) => void;
  onClose: () => void;
  onSaveEquipmentDay: (
    date: string,
    direction: 'TO_RIG' | 'FROM_RIG',
    items: EquipmentPackageTransfer[]
  ) => void;
  onSaveVesselsDay: (date: string, items: DailyVesselPlacement[]) => void;
  onSaveCrewDay: (date: string, items: PobMovement[]) => void;
}

const DEFAULT_ROUTE_GROUPS = [
  'FCB via Terminal-A',
  'Chopper via Harbor Helibase',
  'Support Floatel A (Floatel)',
  'FCB via Terminal-A - Final Demob',
];

export const BoardCellEditModal: React.FC<BoardCellEditModalProps> = ({
  mode,
  date,
  state,
  dayPob,
  onUpdateCustomTransportTypes,
  onClose,
  onSaveEquipmentDay,
  onSaveVesselsDay,
  onSaveCrewDay,
}) => {
  // Equipment draft state (TO_RIG or FROM_RIG)
  const [equipItems, setEquipItems] = useState<EquipmentPackageTransfer[]>(() =>
    mode === 'TO_RIG' || mode === 'FROM_RIG'
      ? state.equipmentTransfers
          .filter((e) => e.date === date && e.direction === mode)
          .map((e) => ({ ...e }))
      : []
  );

  // Vessels draft state
  const [vesselItems, setVesselItems] = useState<DailyVesselPlacement[]>(() =>
    mode === 'VESSELS'
      ? state.dailyVesselPlacements.filter((v) => v.date === date).map((v) => ({ ...v }))
      : []
  );

  // Crewchange draft state
  const [crewItems, setCrewItems] = useState<PobMovement[]>(() =>
    mode === 'CREWCHANGE'
      ? state.pobMovements.filter((p) => p.date === date).map((p) => ({ ...p }))
      : []
  );
  const [newTransportInput, setNewTransportInput] = useState('');

  const crewTransportOptions = useMemo(
    () =>
      mergeUniqueTransportTypes([
        ...getAllCrewTransportOptions(state),
        ...crewItems.map((c) => c.transportMode),
      ]),
    [state, crewItems]
  );

  const carrierOptions = useMemo(
    () =>
      mergeUniqueTransportTypes([
        ...state.vessels.map((v) => v.name),
        ...getAllVesselTypeOptions(state),
        ...getAllCrewTransportOptions(state),
      ]),
    [state]
  );

  // Live POB preview inside Crewchange modal
  const liveCrewTotals = useMemo(() => {
    const totalOn = crewItems.reduce((s, c) => s + (Number(c.mobCount) || 0), 0);
    const totalOff = crewItems.reduce((s, c) => s + (Number(c.demobCount) || 0), 0);
    const opening = dayPob?.openingPob ?? state.rig.openingPob;
    const closing = Math.max(0, opening + totalOn - totalOff);
    return {
      opening,
      totalOn,
      totalOff,
      closing,
      overCapacity: closing > state.rig.pobCapacity,
    };
  }, [crewItems, dayPob, state.rig.openingPob, state.rig.pobCapacity]);

  const addEquipRow = () => {
    const dir = mode === 'FROM_RIG' ? 'FROM_RIG' : 'TO_RIG';
    const defaultVessel = state.vessels[0]?.name || 'Supply Vessel Bravo';
    setEquipItems((prev) => [
      ...prev,
      {
        id: `eqt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        date,
        direction: dir,
        vesselName: defaultVessel,
        contractorName: state.contractors[0]?.name || 'Operator / Supply Base',
        packageDescription: '',
        quantity: 1,
        unit: 'Lot',
        leadTimeDays: 1,
        whereabouts: dir === 'TO_RIG' ? 'Supply Base' : 'On Rig Deck',
        readinessStatus: dir === 'TO_RIG' ? 'Pending Call-Out' : 'Received on Rig',
        bannerTone: 'green',
        isStandbyHighlight: false,
      },
    ]);
  };

  const addVesselRow = () => {
    const defaultVessel = state.vessels[0]?.name || 'Supply Vessel Bravo';
    setVesselItems((prev) => [
      ...prev,
      {
        id: `vp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        date,
        vesselName: defaultVessel,
        statusText: `${defaultVessel} @ ${state.rig.rigName}`,
        tone: 'yellow',
      },
    ]);
  };

  const addCrewRow = () => {
    setCrewItems((prev) => [
      ...prev,
      {
        id: `pob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        date,
        contractorId: state.contractors[0]?.id || '',
        contractorName: state.contractors[0]?.name || 'Contractor',
        roleDiscipline: '',
        mobCount: 0,
        demobCount: 0,
        transportMode: 'FCB',
        routeGroup: 'FCB via Terminal-A',
        groupTone: 'green',
        flightOrVesselRef: '',
        notes: '',
      },
    ]);
  };

  const handleSave = () => {
    if (mode === 'TO_RIG' || mode === 'FROM_RIG') {
      const cleaned = equipItems.filter(
        (item) => item.packageDescription.trim() !== '' || item.vesselName.trim() !== ''
      );
      onSaveEquipmentDay(date, mode, cleaned);
    } else if (mode === 'VESSELS') {
      const cleaned = vesselItems.filter((item) => item.statusText.trim() !== '');
      onSaveVesselsDay(date, cleaned);
    } else if (mode === 'CREWCHANGE') {
      const cleaned = crewItems.filter(
        (item) =>
          item.roleDiscipline.trim() !== '' ||
          (Number(item.mobCount) || 0) > 0 ||
          (Number(item.demobCount) || 0) > 0
      );
      onSaveCrewDay(date, cleaned);
    }
    onClose();
  };

  const titleMap: Record<BoardEditModalMode, string> = {
    TO_RIG: 'Edit Equipment To Rig (Call-Out / Loadout)',
    FROM_RIG: 'Edit Equipment From Rig (Backload / Demob)',
    VESSELS: 'Edit Daily Vessel Placements',
    CREWCHANGE: 'Edit Daily Crew Change (ON / OFF & POB)',
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1724] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B111A]">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {titleMap[mode]}
            </h3>
            <p className="text-xs font-mono text-amber-600 dark:text-amber-400 mt-0.5">
              {formatLongDayColumnHeader(date)} ({date}) · {state.rig.rigName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live POB Strip for Crewchange */}
        {mode === 'CREWCHANGE' && (
          <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-4 font-mono tabular-nums">
              <span>
                Opening POB: <strong>{liveCrewTotals.opening}</strong>
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                ON (+): <strong>{liveCrewTotals.totalOn}</strong>
              </span>
              <span className="text-rose-600 dark:text-rose-400">
                OFF (-): <strong>{liveCrewTotals.totalOff}</strong>
              </span>
              <span>
                Closing POB:{' '}
                <strong
                  className={
                    liveCrewTotals.overCapacity
                      ? 'text-rose-500'
                      : 'text-slate-900 dark:text-white'
                  }
                >
                  {liveCrewTotals.closing}
                </strong>{' '}
                / {state.rig.pobCapacity} beds
              </span>
            </div>
            {liveCrewTotals.overCapacity && (
              <span className="font-bold text-rose-500 text-[11px]">
                EXCEEDS MAX RIG BEDS
              </span>
            )}
          </div>
        )}

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {(mode === 'TO_RIG' || mode === 'FROM_RIG') && (
            <>
              <datalist id="board-vessels-list">
                {carrierOptions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>

              {equipItems.length === 0 ? (
                <div className="rounded border border-dashed border-slate-300 dark:border-slate-700 py-8 text-center text-xs text-slate-500">
                  No equipment packages scheduled on {date}. Click &ldquo;Add Package&rdquo; below to add directly.
                </div>
              ) : (
                <div className="space-y-3">
                  {equipItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-mono font-bold text-slate-500">
                          Package #{idx + 1}
                        </span>
                        <div className="flex items-center gap-3 text-xs">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <span className="text-[11px] text-slate-500">Banner:</span>
                            <select
                              value={item.isStandbyHighlight ? 'standby' : item.bannerTone || 'green'}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEquipItems((prev) =>
                                  prev.map((p) =>
                                    p.id === item.id
                                      ? {
                                          ...p,
                                          isStandbyHighlight: val === 'standby',
                                          bannerTone: val === 'blue' ? 'blue' : 'green',
                                        }
                                      : p
                                  )
                                );
                              }}
                              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
                            >
                              <option value="green">Green Vessel Header</option>
                              <option value="blue">Blue Vessel Header</option>
                              {mode === 'TO_RIG' && (
                                <option value="standby">Full Blue Standby Bar</option>
                              )}
                            </select>
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setEquipItems((prev) => prev.filter((p) => p.id !== item.id))
                            }
                            className="p-1 text-rose-500 hover:bg-rose-500/10 rounded cursor-pointer"
                            title="Delete Package"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">
                            Vessel / Transport Carrier
                          </label>
                          <div className="flex gap-1.5">
                            <select
                              value={carrierOptions.includes(item.vesselName) ? item.vesselName : '__custom__'}
                              onChange={(e) => {
                                if (e.target.value !== '__custom__') {
                                  const nextName = e.target.value;
                                  setEquipItems((prev) =>
                                    prev.map((p) =>
                                      p.id === item.id ? { ...p, vesselName: nextName } : p
                                    )
                                  );
                                }
                              }}
                              className="w-36 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs"
                            >
                              {carrierOptions.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                              {!carrierOptions.includes(item.vesselName) && (
                                <option value="__custom__">Custom</option>
                              )}
                            </select>
                            <input
                              type="text"
                              list="board-vessels-list"
                              value={item.vesselName}
                              onChange={(e) =>
                                setEquipItems((prev) =>
                                  prev.map((p) =>
                                    p.id === item.id ? { ...p, vesselName: e.target.value } : p
                                  )
                                )
                              }
                              placeholder="Vessel / Transport name"
                              className="flex-1 min-w-0 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">
                            Contractor / Base
                          </label>
                          <input
                            type="text"
                            value={item.contractorName}
                            onChange={(e) =>
                              setEquipItems((prev) =>
                                prev.map((p) =>
                                  p.id === item.id ? { ...p, contractorName: e.target.value } : p
                                )
                              )
                            }
                            placeholder="e.g. Beta Completions / Supply Base"
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">
                          Package / Equipment Description (Displayed on Board)
                        </label>
                        <textarea
                          rows={2}
                          value={item.packageDescription}
                          onChange={(e) =>
                            setEquipItems((prev) =>
                              prev.map((p) =>
                                p.id === item.id
                                  ? { ...p, packageDescription: e.target.value }
                                  : p
                              )
                            )
                          }
                          placeholder="e.g. Topup Max Fuel & Water, Discharge Eqmt - Empty Deck for rig move"
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={addEquipRow}
                className="inline-flex items-center gap-1.5 rounded border border-dashed border-amber-500/60 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add {mode === 'TO_RIG' ? 'Equipment To Rig' : 'Backload / Demob Package'}
              </button>
            </>
          )}

          {mode === 'VESSELS' && (
            <>
              {vesselItems.length === 0 ? (
                <div className="rounded border border-dashed border-slate-300 dark:border-slate-700 py-8 text-center text-xs text-slate-500">
                  No vessel placements recorded on {date}.
                </div>
              ) : (
                <div className="space-y-2">
                  {vesselItems.map((vp) => (
                    <div
                      key={vp.id}
                      className="flex flex-wrap items-center gap-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-2.5 text-xs"
                    >
                      <select
                        value=""
                        onChange={(e) => {
                          if (!e.target.value) return;
                          const chosen = e.target.value;
                          setVesselItems((prev) =>
                            prev.map((p) =>
                              p.id === vp.id
                                ? {
                                    ...p,
                                    vesselName: chosen,
                                    statusText: `${chosen} @ ${state.rig.rigName}`,
                                  }
                                : p
                            )
                          );
                        }}
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs"
                      >
                        <option value="">Insert vessel / transport…</option>
                        {carrierOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={vp.statusText}
                        onChange={(e) =>
                          setVesselItems((prev) =>
                            prev.map((p) =>
                              p.id === vp.id ? { ...p, statusText: e.target.value } : p
                            )
                          )
                        }
                        placeholder="e.g. Supply Vessel Bravo @ Rig Alpha-01"
                        className="flex-1 min-w-[200px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                      />
                      <select
                        value={vp.tone}
                        onChange={(e) =>
                          setVesselItems((prev) =>
                            prev.map((p) =>
                              p.id === vp.id
                                ? {
                                    ...p,
                                    tone: e.target.value as DailyVesselPlacement['tone'],
                                  }
                                : p
                            )
                          )
                        }
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs"
                      >
                        <option value="cyan">Cyan (Floatel / Highlight)</option>
                        <option value="yellow">Soft Yellow/Green</option>
                        <option value="green">Green</option>
                        <option value="neutral">Neutral</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setVesselItems((prev) => prev.filter((p) => p.id !== vp.id))
                        }
                        className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={addVesselRow}
                className="inline-flex items-center gap-1.5 rounded border border-dashed border-amber-500/60 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Vessel Line
              </button>
            </>
          )}

          {mode === 'CREWCHANGE' && (
            <>
              <datalist id="board-route-groups">
                {DEFAULT_ROUTE_GROUPS.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>

              {onUpdateCustomTransportTypes && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-3 py-2 text-xs">
                  <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Need another transport option (e.g. AHTS, Chopper, Barge, LCT)?
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newTransportInput}
                      onChange={(e) => setNewTransportInput(e.target.value)}
                      placeholder="New transport type..."
                      className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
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
                        setNewTransportInput('');
                      }}
                      className="inline-flex items-center gap-1 rounded bg-slate-900 dark:bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-white dark:text-slate-950 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Type
                    </button>
                  </div>
                </div>
              )}

              {crewItems.length === 0 ? (
                <div className="rounded border border-dashed border-slate-300 dark:border-slate-700 py-8 text-center text-xs text-slate-500">
                  No crew change entries on {date}. Click &ldquo;Add Crew Row&rdquo; below to update ON / OFF pax directly.
                </div>
              ) : (
                <div className="space-y-2">
                  {crewItems.map((entry) => (
                    <div
                      key={entry.id}
                      className="grid grid-cols-12 gap-2 items-center rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-2.5 text-xs"
                    >
                      <div className="col-span-12 sm:col-span-3">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Group Banner (Route)
                        </label>
                        <input
                          type="text"
                          list="board-route-groups"
                          value={entry.routeGroup}
                          onChange={(e) =>
                            setCrewItems((prev) =>
                              prev.map((p) =>
                                p.id === entry.id ? { ...p, routeGroup: e.target.value } : p
                              )
                            )
                          }
                          placeholder="FCB via Terminal-A"
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
                        />
                      </div>

                      <div className="col-span-6 sm:col-span-2">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Transport
                        </label>
                        <select
                          value={entry.transportMode}
                          onChange={(e) => {
                            const tMode = e.target.value as TransportMode;
                            const inferred = inferCrewRouteGroupAndTone(tMode);
                            setCrewItems((prev) =>
                              prev.map((p) =>
                                p.id === entry.id
                                  ? {
                                      ...p,
                                      transportMode: tMode,
                                      groupTone: inferred.groupTone,
                                      routeGroup: p.routeGroup || inferred.routeGroup,
                                    }
                                  : p
                              )
                            );
                          }}
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-xs"
                        >
                          {crewTransportOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="col-span-6 sm:col-span-1">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Tone
                        </label>
                        <select
                          value={entry.groupTone}
                          onChange={(e) => {
                            const tone = e.target.value as CrewGroupTone;
                            setCrewItems((prev) =>
                              prev.map((p) =>
                                p.id === entry.id ? { ...p, groupTone: tone } : p
                              )
                            );
                          }}
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1 py-1 text-xs"
                        >
                          <option value="green">Green</option>
                          <option value="blue">Blue</option>
                          <option value="red">Red</option>
                          <option value="cyan">Cyan</option>
                        </select>
                      </div>

                      <div className="col-span-12 sm:col-span-3">
                        <label className="block text-[10px] text-slate-500 mb-0.5">
                          Crew / Company / Role
                        </label>
                        <input
                          type="text"
                          value={entry.roleDiscipline}
                          onChange={(e) =>
                            setCrewItems((prev) =>
                              prev.map((p) =>
                                p.id === entry.id
                                  ? { ...p, roleDiscipline: e.target.value }
                                  : p
                              )
                            )
                          }
                          placeholder="e.g. Beta Completions"
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs"
                        />
                      </div>

                      <div className="col-span-4 sm:col-span-1">
                        <label className="block text-[10px] text-emerald-600 dark:text-emerald-400 font-bold mb-0.5 text-center">
                          ON
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={entry.mobCount === 0 ? '' : String(entry.mobCount)}
                          placeholder="0"
                          onChange={(e) => {
                            const v = e.target.value;
                            if (/^\d*$/.test(v)) {
                              setCrewItems((prev) =>
                                prev.map((p) =>
                                  p.id === entry.id
                                    ? { ...p, mobCount: v === '' ? 0 : parseInt(v, 10) }
                                    : p
                                )
                              );
                            }
                          }}
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-xs text-center font-mono tabular-nums"
                        />
                      </div>

                      <div className="col-span-4 sm:col-span-1">
                        <label className="block text-[10px] text-rose-600 dark:text-rose-400 font-bold mb-0.5 text-center">
                          OFF
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={entry.demobCount === 0 ? '' : String(entry.demobCount)}
                          placeholder="0"
                          onChange={(e) => {
                            const v = e.target.value;
                            if (/^\d*$/.test(v)) {
                              setCrewItems((prev) =>
                                prev.map((p) =>
                                  p.id === entry.id
                                    ? { ...p, demobCount: v === '' ? 0 : parseInt(v, 10) }
                                    : p
                                )
                              );
                            }
                          }}
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-xs text-center font-mono tabular-nums"
                        />
                      </div>

                      <div className="col-span-4 sm:col-span-1 flex justify-end pt-3">
                        <button
                          type="button"
                          onClick={() =>
                            setCrewItems((prev) => prev.filter((p) => p.id !== entry.id))
                          }
                          className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded cursor-pointer"
                          title="Delete Crew Row"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={addCrewRow}
                className="inline-flex items-center gap-1.5 rounded border border-dashed border-amber-500/60 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Crew Change Row
              </button>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B111A]">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save &amp; Update Board
          </button>
        </div>
      </div>
    </div>
  );
};
