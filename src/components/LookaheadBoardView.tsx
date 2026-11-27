import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, ImagePlus, Link2, Pencil, Printer, SlidersHorizontal, Sparkles } from 'lucide-react';
import {
  CampaignState,
  CrewGroupTone,
  DailyVesselPlacement,
  EquipmentPackageTransfer,
  LookaheadHorizon,
  PobMovement,
  RigDetails,
  WeatherRating,
} from '../types/operations';
import { computeLookaheadWindow } from '../engine/lookaheadEngine';
import {
  formatDashDate,
  formatLongDayColumnHeader,
  minutesToHHMM,
} from '../utils/dateUtils';
import { BoardCellEditModal, BoardEditModalMode } from './BoardCellEditModal';
import { BoardHeaderEditModal } from './BoardHeaderEditModal';

interface LookaheadBoardViewProps {
  state: CampaignState;
  horizon: LookaheadHorizon;
  readOnly?: boolean;
  hasActiveShare?: boolean;
  onShareClick?: () => void;
  onSaveBoardHeader?: (rig: RigDetails, asOfDate: string) => void;
  onGoToDsvSheet?: () => void;
  onPopulateSampleData?: () => void;
  onSelectOperationRow: (activityId: string) => void;
  onUpdateWeather: (date: string, rating: WeatherRating) => void;
  onReplaceEquipmentDay?: (
    date: string,
    direction: 'TO_RIG' | 'FROM_RIG',
    items: EquipmentPackageTransfer[]
  ) => void;
  onReplaceVesselsDay?: (date: string, items: DailyVesselPlacement[]) => void;
  onReplaceCrewDay?: (date: string, items: PobMovement[]) => void;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

const WEATHER_ORDER: WeatherRating[] = [
  'Good',
  'Marginal-Good',
  'Marginal',
  'Marginal-Bad',
  'Bad',
];

function weatherBgClass(rating: WeatherRating): string {
  switch (rating) {
    case 'Good':
      return 'bg-[#00B050] text-white';
    case 'Marginal-Good':
      return 'bg-[#92D050] text-slate-950';
    case 'Marginal':
      return 'bg-[#FFFF00] text-slate-950';
    case 'Marginal-Bad':
      return 'bg-[#FFC000] text-slate-950';
    case 'Bad':
      return 'bg-[#FF0000] text-white';
  }
}

function vesselPlacementClass(tone: 'cyan' | 'yellow' | 'green' | 'neutral'): string {
  switch (tone) {
    case 'cyan':
      return 'bg-[#00B0F0] text-slate-950';
    case 'yellow':
      return 'bg-[#E2EFDA] text-slate-900';
    case 'green':
      return 'bg-[#A9D08E] text-slate-950';
    default:
      return 'bg-slate-100 text-slate-900';
  }
}

function crewGroupHeaderClass(tone: CrewGroupTone): string {
  switch (tone) {
    case 'green':
      return 'bg-[#00B050] text-white';
    case 'blue':
      return 'bg-[#0070C0] text-white';
    case 'red':
      return 'bg-[#FF3B30] text-white';
    case 'cyan':
      return 'bg-[#00B0F0] text-slate-950';
  }
}

export const LookaheadBoardView: React.FC<LookaheadBoardViewProps> = ({
  state,
  horizon,
  readOnly = false,
  hasActiveShare = false,
  onShareClick,
  onSaveBoardHeader,
  onGoToDsvSheet,
  onPopulateSampleData,
  onSelectOperationRow,
  onUpdateWeather,
  onReplaceEquipmentDay,
  onReplaceVesselsDay,
  onReplaceCrewDay,
}) => {
  const [selectedPageIdx, setSelectedPageIdx] = useState<number | 'ALL'>(0);
  const [editTarget, setEditTarget] = useState<{
    mode: BoardEditModalMode;
    date: string;
  } | null>(null);
  const [headerEditSection, setHeaderEditSection] = useState<'logo' | 'details' | null>(null);

  const windowDays = useMemo(
    () => computeLookaheadWindow(state, horizon, 0),
    [state, horizon]
  );

  const maxPobNextWindow = useMemo(
    () => windowDays.reduce((max, d) => Math.max(max, d.pob?.closingPob ?? 0), 0),
    [windowDays]
  );

  // Split into 7-day pages for authentic Image 1 & clean PDF pagination
  const pages = useMemo(() => {
    const chunks: typeof windowDays[] = [];
    for (let i = 0; i < windowDays.length; i += 7) {
      chunks.push(windowDays.slice(i, i + 7));
    }
    return chunks;
  }, [windowDays]);

  const weatherMap = useMemo(
    () => new Map(state.dailyWeather.map((w) => [w.date, w.rating])),
    [state.dailyWeather]
  );

  const visiblePages = useMemo(() => {
    if (selectedPageIdx === 'ALL') return pages.map((days, idx) => ({ days, pageNum: idx + 1 }));
    const safeIdx = Math.min(selectedPageIdx, pages.length - 1);
    return [{ days: pages[safeIdx] || [], pageNum: safeIdx + 1 }];
  }, [pages, selectedPageIdx]);

  const cycleWeather = (date: string) => {
    if (readOnly) return;
    const current = weatherMap.get(date) || 'Marginal';
    const nextIdx = (WEATHER_ORDER.indexOf(current) + 1) % WEATHER_ORDER.length;
    onUpdateWeather(date, WEATHER_ORDER[nextIdx]);
  };

  const openCellEditor = (mode: BoardEditModalMode, date: string) => {
    if (readOnly) return;
    setEditTarget({ mode, date });
  };

  const activeEditDayPob = useMemo(() => {
    if (!editTarget || editTarget.mode !== 'CREWCHANGE') return undefined;
    return windowDays.find((d) => d.date === editTarget.date)?.pob;
  }, [editTarget, windowDays]);

  return (
    <div className="space-y-4">
      {/* Screen-only Board Controls (Hidden in Print PDF) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-500" />
            Lookahead Board Pages (7 Days / Page):
          </span>
          <div className="inline-flex items-center rounded border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
            {pages.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setSelectedPageIdx(idx)}
                className={`px-2.5 py-1 rounded-sm font-mono font-semibold cursor-pointer ${
                  selectedPageIdx === idx
                    ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Page {idx + 1} (D{idx * 7 + 1}–D{Math.min((idx + 1) * 7, horizon)})
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedPageIdx('ALL')}
              className={`px-2.5 py-1 rounded-sm font-mono font-semibold cursor-pointer ${
                selectedPageIdx === 'ALL'
                  ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              All {horizon} Days
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && onShareClick && (
            <button
              type="button"
              onClick={onShareClick}
              className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                hasActiveShare
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              {hasActiveShare ? 'Live Share Active' : 'Share Live Link'}
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Export PDF
          </button>
        </div>
      </div>

      {/* Empty Campaign Quick-Start Banner (Screen-only) */}
      {!readOnly &&
        state.activities.length === 0 &&
        state.equipmentTransfers.length === 0 &&
        state.pobMovements.length === 0 && (
          <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111926] px-4 py-3 text-xs">
            <div>
              <span className="font-bold text-slate-900 dark:text-slate-100">
                Clean Campaign Database Ready.
              </span>{' '}
              <span className="text-slate-600 dark:text-slate-400">
                Import your DSV activities, crew, or equipment from Excel/Clipboard, click any day band below to edit directly, or load sample offshore campaign data.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onGoToDsvSheet && (
                <button
                  type="button"
                  onClick={onGoToDsvSheet}
                  className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Import / Edit DSV Sheet
                </button>
              )}
              {onPopulateSampleData && (
                <button
                  type="button"
                  onClick={onPopulateSampleData}
                  className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Populate Sample Data
                </button>
              )}
            </div>
          </div>
        )}

      {/* Render Pages (In Print mode, always print ALL 7-day pages cleanly) */}
      {pages.map((days, idx) => {
        const pageNum = idx + 1;
        const isScreenVisible = selectedPageIdx === 'ALL' || selectedPageIdx === idx;
        return (
          <div
            key={pageNum}
            className={`${isScreenVisible ? '' : 'hidden print:block'} bg-white text-slate-950 border border-slate-400 shadow-sm overflow-x-auto print:overflow-visible print:border-0 print:shadow-none ${
              pageNum > 1 ? 'print-page-break' : ''
            }`}
          >
          <div className="min-w-[1260px] print:min-w-0 w-full">
            {/* Image 1 Top Stakeholder Header Block */}
            <div className="px-4 py-2.5 border-b border-slate-400 bg-white">
              <div className="text-center">
                <div className="font-display text-xl font-extrabold italic tracking-tight text-slate-950 uppercase leading-tight">
                  {horizon} DAYS LOOKAHEAD
                </div>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => !readOnly && setHeaderEditSection('details')}
                  title={readOnly ? undefined : 'Click to edit Rig Name & Board Details'}
                  className={`inline-flex items-center gap-1 text-xs font-bold italic text-slate-800 rounded px-1.5 py-0.5 ${
                    readOnly ? 'cursor-default' : 'cursor-pointer hover:bg-sky-50 hover:ring-1 hover:ring-sky-500/60'
                  }`}
                >
                  <span>{state.rig.rigName || 'Rig Name'}</span>
                  {!readOnly && <Pencil className="no-print w-2.5 h-2.5 text-slate-400" />}
                </button>
              </div>

              <div className="mt-1.5 grid grid-cols-12 gap-2 items-center text-[11px] leading-snug">
                {/* Operator Logo & Well Meta */}
                <div className="col-span-4 flex items-center gap-3">
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => !readOnly && setHeaderEditSection('logo')}
                    title={readOnly ? undefined : 'Click to upload or replace company logo'}
                    className={`group relative flex flex-col items-center justify-center px-2 py-1 min-w-[68px] min-h-[46px] border border-slate-300 bg-slate-50/70 rounded-sm shrink-0 ${
                      readOnly
                        ? 'cursor-default'
                        : 'cursor-pointer hover:border-sky-500 hover:bg-sky-50/60'
                    }`}
                  >
                    {state.rig.companyLogoDataUrl ? (
                      <>
                        <img
                          src={state.rig.companyLogoDataUrl}
                          alt={state.rig.operatorName || 'Company Logo'}
                          referrerPolicy="no-referrer"
                          className="max-w-[78px] max-h-[34px] object-contain"
                        />
                        {state.rig.operatorName && (
                          <span className="text-[8px] font-extrabold tracking-wider text-slate-700 mt-0.5 leading-none">
                            {state.rig.operatorName}
                          </span>
                        )}
                      </>
                    ) : state.rig.operatorName ? (
                      <>
                        <svg viewBox="0 0 32 32" className="w-6 h-6 text-[#008C8C]" fill="currentColor">
                          <path d="M16 2C11 9 7 15 7 20.5C7 25.2 11 29 16 29C21 29 25 25.2 25 20.5C25 15 21 9 16 2ZM16 24.5C13.5 24.5 11.5 22.6 11.5 20.2C11.5 18 13.5 14.5 16 10.8C18.5 14.5 20.5 18 20.5 20.2C20.5 22.6 18.5 24.5 16 24.5Z" />
                        </svg>
                        <span className="text-[9px] font-extrabold tracking-wider text-[#006B6B]">
                          {state.rig.operatorName}
                        </span>
                      </>
                    ) : (
                      <div className="flex flex-col items-center text-slate-400 px-1 py-0.5">
                        <ImagePlus className="w-4 h-4" />
                        <span className="text-[8px] font-semibold mt-0.5">
                          {readOnly ? 'Operator' : 'Add Logo'}
                        </span>
                      </div>
                    )}
                    {!readOnly && (
                      <span className="no-print hidden group-hover:inline-flex items-center gap-0.5 absolute -top-2 -right-2 rounded bg-slate-900 text-white px-1 py-0.5 text-[8px] font-semibold shadow">
                        <Pencil className="w-2.5 h-2.5" />
                        Logo
                      </span>
                    )}
                  </button>

                  <div
                    role={readOnly ? undefined : 'button'}
                    tabIndex={readOnly ? undefined : 0}
                    onClick={() => !readOnly && setHeaderEditSection('details')}
                    onKeyDown={(e) => {
                      if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        setHeaderEditSection('details');
                      }
                    }}
                    title={readOnly ? undefined : 'Click to edit Well Name, Date & Initial POB'}
                    className={`group relative grid grid-cols-2 gap-x-3 gap-y-0.5 rounded px-1.5 py-1 ${
                      readOnly ? '' : 'cursor-pointer hover:bg-sky-50/70 hover:ring-1 hover:ring-sky-500/60'
                    }`}
                  >
                    {!readOnly && (
                      <span className="no-print hidden group-hover:inline-flex items-center gap-0.5 absolute -top-2 right-0 rounded bg-slate-900 text-white px-1 py-0.5 text-[8px] font-semibold">
                        <Pencil className="w-2 h-2" />
                        Edit
                      </span>
                    )}
                    <span className="text-slate-600">Well Name:</span>
                    <span className="font-bold text-slate-950">{state.rig.wellId || '—'}</span>

                    <span className="text-slate-600">Date:</span>
                    <span className="font-bold font-mono tabular-nums text-slate-950">
                      {formatDashDate(state.project.asOfDate)}
                    </span>

                    <span className="text-slate-600">Initial POB:</span>
                    <span className="font-bold font-mono tabular-nums text-center border border-slate-500 bg-[#D9E1F2] px-2">
                      {state.rig.openingPob}
                    </span>
                  </div>
                </div>

                {/* Capacity & Chopper / FCB Schedule */}
                <div
                  role={readOnly ? undefined : 'button'}
                  tabIndex={readOnly ? undefined : 0}
                  onClick={() => !readOnly && setHeaderEditSection('details')}
                  onKeyDown={(e) => {
                    if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      setHeaderEditSection('details');
                    }
                  }}
                  title={readOnly ? undefined : 'Click to edit Max Beds, Chopper Day & FCB Day'}
                  className={`group relative col-span-4 grid grid-cols-2 gap-x-4 gap-y-0.5 rounded px-2 py-1 ${
                    readOnly ? '' : 'cursor-pointer hover:bg-sky-50/70 hover:ring-1 hover:ring-sky-500/60'
                  }`}
                >
                  {!readOnly && (
                    <span className="no-print hidden group-hover:inline-flex items-center gap-0.5 absolute -top-2 right-1 rounded bg-slate-900 text-white px-1 py-0.5 text-[8px] font-semibold">
                      <Pencil className="w-2 h-2" />
                      Edit
                    </span>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="font-bold text-slate-800">Maximum beds on rig:</span>
                    <span className="font-mono font-bold tabular-nums">{state.rig.pobCapacity}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="font-bold text-slate-800">Chopper Day:</span>
                    <span className="font-semibold text-slate-900 truncate">
                      {state.rig.chopperScheduleLabel || '—'}
                    </span>
                  </div>

                  <div className="flex justify-between gap-2">
                    <span className="font-bold text-slate-800">Max POB next {horizon} days:</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        maxPobNextWindow > state.rig.pobCapacity ? 'text-rose-600' : 'text-slate-950'
                      }`}
                    >
                      {maxPobNextWindow}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="font-bold text-slate-800">FCB Day:</span>
                    <span className="font-semibold text-slate-900 truncate">
                      {state.rig.fcbScheduleLabel || '—'}
                    </span>
                  </div>
                </div>

                {/* DSV / MatCo */}
                <div className="col-span-4 flex items-center justify-end">
                  <div
                    role={readOnly ? undefined : 'button'}
                    tabIndex={readOnly ? undefined : 0}
                    onClick={() => !readOnly && setHeaderEditSection('details')}
                    onKeyDown={(e) => {
                      if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        setHeaderEditSection('details');
                      }
                    }}
                    title={readOnly ? undefined : 'Click to edit DSV & MatCo'}
                    className={`group relative grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-left rounded px-2 py-1 ${
                      readOnly ? '' : 'cursor-pointer hover:bg-sky-50/70 hover:ring-1 hover:ring-sky-500/60'
                    }`}
                  >
                    {!readOnly && (
                      <span className="no-print hidden group-hover:inline-flex items-center gap-0.5 absolute -top-2 right-1 rounded bg-slate-900 text-white px-1 py-0.5 text-[8px] font-semibold">
                        <Pencil className="w-2 h-2" />
                        Edit
                      </span>
                    )}
                    <span className="font-bold text-slate-800">DSV :</span>
                    <span className="font-bold text-slate-950">{state.rig.dsvNames || '—'}</span>
                    <span className="font-bold text-slate-800">MatCo :</span>
                    <span className="font-bold text-slate-950">{state.rig.matCoName || '—'}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* 7-Column Daily Board */}
            <div
              className="grid border-collapse"
              style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
            >
              {days.map((day) => {
                const weatherRating = weatherMap.get(day.date) || 'Marginal';
                const eqToRig = state.equipmentTransfers.filter(
                  (e) => e.date === day.date && e.direction === 'TO_RIG'
                );
                const eqFromRig = state.equipmentTransfers.filter(
                  (e) => e.date === day.date && e.direction === 'FROM_RIG'
                );
                const dayVessels = state.dailyVesselPlacements.filter(
                  (v) => v.date === day.date
                );
                const dayCrews = state.pobMovements.filter((p) => p.date === day.date);

                // Group crew entries by routeGroup preserving order
                const crewGroups = Array.from(
                  dayCrews.reduce((map, entry) => {
                    const list = map.get(entry.routeGroup) || [];
                    list.push(entry);
                    map.set(entry.routeGroup, list);
                    return map;
                  }, new Map<string, PobMovement[]>())
                );

                return (
                  <div
                    key={day.date}
                    className="border-r border-slate-400 last:border-r-0 flex flex-col text-[10px]"
                  >
                    {/* Top Day Column Header */}
                    <div
                      className={`py-1 px-1 text-center font-bold border-b border-slate-400 ${
                        day.isAsOfToday
                          ? 'bg-[#005A7A] text-amber-200'
                          : 'bg-[#007096] text-white'
                      }`}
                    >
                      {formatLongDayColumnHeader(day.date)}
                    </div>

                    {/* Band 1: 24-Hour Grid (0:00 – 23:00) with Overlaid Operations */}
                    <div className="relative border-b border-slate-400 bg-white">
                      {HOURS.map((hr) => (
                        <div
                          key={hr}
                          className="h-[18px] border-b border-slate-200 flex items-center"
                        >
                          <span className="w-8 px-1 text-right font-mono text-[9px] text-slate-600 border-r border-slate-300 h-full flex items-center justify-end shrink-0 tabular-nums">
                            {hr}:00
                          </span>
                          <div className="flex-1 h-full" />
                        </div>
                      ))}

                      {/* Operation Blocks positioned precisely by startMinuteOnDay / endMinuteOnDay */}
                      {day.daySlices.map((slice, sIdx) => {
                        const topPx = (slice.startMinuteOnDay / 60) * 18;
                        const heightPx = Math.max(
                          16,
                          ((slice.endMinuteOnDay - slice.startMinuteOnDay) / 60) * 18
                        );
                        const isWeather = slice.rowKind === 'weather' || slice.status === 'Delayed/Contingency';
                        const isCompleted = slice.status === 'Completed';
                        const blockStyle = isWeather
                          ? 'bg-[#1F4E78] text-white border-[#0F2C47]'
                          : isCompleted
                            ? 'bg-[#E2EFDA] text-slate-900 border-[#70AD47]'
                            : 'bg-[#D9E1F2] text-slate-950 border-[#4472C4]';

                        return (
                          <button
                            key={`${slice.activityId}-${sIdx}`}
                            type="button"
                            onClick={() => {
                              if (!readOnly) onSelectOperationRow(slice.activityId);
                            }}
                            style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                            title={`${minutesToHHMM(slice.startMinuteOnDay)}–${minutesToHHMM(slice.endMinuteOnDay)} · ${slice.title}`}
                            className={`absolute left-8 right-0.5 border px-1 py-0.5 text-left overflow-hidden flex flex-col justify-start leading-tight transition-opacity ${
                              readOnly ? 'cursor-default' : 'hover:opacity-90 cursor-pointer'
                            } ${blockStyle}`}
                          >
                            <span className="font-semibold text-[9px] line-clamp-2">
                              {slice.title}
                            </span>
                            {heightPx >= 32 && (
                              <span className="font-mono text-[8px] opacity-80 tabular-nums">
                                {minutesToHHMM(slice.startMinuteOnDay)}–{minutesToHHMM(slice.endMinuteOnDay)} ({slice.actEst})
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Band 2: EQUIPMENT TO RIG */}
                    <div className="bg-[#00829B] text-white font-bold text-center py-0.5 border-b border-slate-400 tracking-wide text-[9px]">
                      EQUIPMENT TO RIG
                    </div>
                    <div
                      role={readOnly ? undefined : 'button'}
                      tabIndex={readOnly ? undefined : 0}
                      onClick={() => openCellEditor('TO_RIG', day.date)}
                      onKeyDown={(e) => {
                        if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          openCellEditor('TO_RIG', day.date);
                        }
                      }}
                      title={
                        readOnly
                          ? undefined
                          : `Click to edit Equipment To Rig for ${formatLongDayColumnHeader(day.date)}`
                      }
                      className={`group relative min-h-[78px] border-b border-slate-400 bg-white flex flex-col justify-between ${
                        readOnly
                          ? ''
                          : 'cursor-pointer hover:bg-sky-50/70 hover:ring-1 hover:ring-inset hover:ring-sky-500/70'
                      }`}
                    >
                      {!readOnly && (
                        <span className="no-print hidden group-hover:inline-flex items-center gap-0.5 absolute top-0.5 right-0.5 z-10 rounded bg-slate-900/80 text-white px-1 py-0.5 text-[8px] font-semibold">
                          <Pencil className="w-2.5 h-2.5" />
                          Edit
                        </span>
                      )}
                      {eqToRig.length === 0 ? (
                        <div className="flex-1 flex items-center justify-center">
                          {!readOnly && (
                            <span className="no-print opacity-0 group-hover:opacity-60 text-[9px] text-slate-500 font-medium">
                              + Add Equipment
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200">
                          {eqToRig.map((item) =>
                            item.isStandbyHighlight ? (
                              <div
                                key={item.id}
                                className="bg-[#00B0F0] text-slate-950 font-bold text-center py-1 px-1 text-[9px]"
                              >
                                {item.packageDescription}
                              </div>
                            ) : (
                              <div key={item.id} className="text-center">
                                <div className="bg-[#C6E0B4] text-slate-950 font-bold py-0.5 px-1 text-[9px]">
                                  {item.vesselName}
                                </div>
                                <div className="px-1 py-0.5 text-[9px] text-slate-900 leading-tight">
                                  {item.packageDescription}
                                </div>
                              </div>
                            )
                          )}
                        </div>
                      )}
                    </div>

                    {/* Band 3: Weather */}
                    <div className="bg-[#00829B] text-white font-bold text-center py-0.5 border-b border-slate-400 text-[9px]">
                      Weather
                    </div>
                    <button
                      type="button"
                      onClick={() => cycleWeather(day.date)}
                      disabled={readOnly}
                      title={readOnly ? undefined : 'Click to cycle weather forecast rating'}
                      className={`py-0.5 px-1 text-center font-bold border-b border-slate-400 text-[9px] ${
                        readOnly ? 'cursor-default' : 'cursor-pointer'
                      } ${weatherBgClass(weatherRating)}`}
                    >
                      {weatherRating}
                    </button>

                    {/* Band 4: EQUIPMENT FROM RIG */}
                    <div className="bg-[#00829B] text-white font-bold text-center py-0.5 border-b border-slate-400 tracking-wide text-[9px]">
                      EQUIPMENT FROM RIG
                    </div>
                    <div
                      role={readOnly ? undefined : 'button'}
                      tabIndex={readOnly ? undefined : 0}
                      onClick={() => openCellEditor('FROM_RIG', day.date)}
                      onKeyDown={(e) => {
                        if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          openCellEditor('FROM_RIG', day.date);
                        }
                      }}
                      title={
                        readOnly
                          ? undefined
                          : `Click to edit Equipment From Rig for ${formatLongDayColumnHeader(day.date)}`
                      }
                      className={`group relative min-h-[74px] border-b border-slate-400 bg-white flex flex-col ${
                        readOnly
                          ? ''
                          : 'cursor-pointer hover:bg-sky-50/70 hover:ring-1 hover:ring-inset hover:ring-sky-500/70'
                      }`}
                    >
                      {!readOnly && (
                        <span className="no-print hidden group-hover:inline-flex items-center gap-0.5 absolute top-0.5 right-0.5 z-10 rounded bg-slate-900/80 text-white px-1 py-0.5 text-[8px] font-semibold">
                          <Pencil className="w-2.5 h-2.5" />
                          Edit
                        </span>
                      )}
                      {eqFromRig.length === 0 ? (
                        <div className="flex-1 flex items-center justify-center">
                          {!readOnly && (
                            <span className="no-print opacity-0 group-hover:opacity-60 text-[9px] text-slate-500 font-medium">
                              + Add Backload
                            </span>
                          )}
                        </div>
                      ) : (
                        eqFromRig.map((item) => (
                          <div key={item.id} className="text-center border-b border-slate-200 last:border-b-0">
                            <div
                              className={`font-bold py-0.5 px-1 text-[9px] ${
                                item.bannerTone === 'blue'
                                  ? 'bg-[#00B0F0] text-slate-950'
                                  : 'bg-[#C6E0B4] text-slate-950'
                              }`}
                            >
                              {item.vesselName}
                            </div>
                            <div className="px-1 py-0.5 text-[9px] text-slate-900 leading-tight">
                              {item.packageDescription}
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Band 5: VESSELS */}
                    <div className="bg-[#00829B] text-white font-bold text-center py-0.5 border-b border-slate-400 tracking-wide text-[9px]">
                      VESSELS
                    </div>
                    <div
                      role={readOnly ? undefined : 'button'}
                      tabIndex={readOnly ? undefined : 0}
                      onClick={() => openCellEditor('VESSELS', day.date)}
                      onKeyDown={(e) => {
                        if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          openCellEditor('VESSELS', day.date);
                        }
                      }}
                      title={
                        readOnly
                          ? undefined
                          : `Click to edit Vessel Placements for ${formatLongDayColumnHeader(day.date)}`
                      }
                      className={`group relative border-b border-slate-400 divide-y divide-slate-300 ${
                        readOnly
                          ? ''
                          : 'cursor-pointer hover:ring-1 hover:ring-inset hover:ring-sky-500/70'
                      }`}
                    >
                      {!readOnly && (
                        <span className="no-print hidden group-hover:inline-flex items-center gap-0.5 absolute top-0.5 right-0.5 z-10 rounded bg-slate-900/80 text-white px-1 py-0.5 text-[8px] font-semibold">
                          <Pencil className="w-2.5 h-2.5" />
                        </span>
                      )}
                      {dayVessels.length === 0 ? (
                        <div className="py-2 text-center text-slate-400 text-[9px]">—</div>
                      ) : (
                        dayVessels.map((vp) => (
                          <div
                            key={vp.id}
                            className={`py-0.5 px-1 text-center font-medium text-[9px] truncate ${vesselPlacementClass(
                              vp.tone
                            )}`}
                          >
                            {vp.statusText}
                          </div>
                        ))
                      )}
                    </div>

                    {/* Band 6: CREWCHANGE (ON | CREWCHANGE | OFF) */}
                    <div className="bg-[#00829B] text-white font-bold grid grid-cols-[24px_1fr_24px] items-center text-center py-0.5 border-b border-slate-400 text-[9px]">
                      <span>ON</span>
                      <span>CREWCHANGE</span>
                      <span>OFF</span>
                    </div>

                    <div
                      role={readOnly ? undefined : 'button'}
                      tabIndex={readOnly ? undefined : 0}
                      onClick={() => openCellEditor('CREWCHANGE', day.date)}
                      onKeyDown={(e) => {
                        if (!readOnly && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          openCellEditor('CREWCHANGE', day.date);
                        }
                      }}
                      title={
                        readOnly
                          ? undefined
                          : `Click to edit Crewchange & POB for ${formatLongDayColumnHeader(day.date)}`
                      }
                      className={`group relative flex-1 min-h-[165px] bg-white flex flex-col justify-between ${
                        readOnly
                          ? ''
                          : 'cursor-pointer hover:bg-sky-50/50 hover:ring-1 hover:ring-inset hover:ring-sky-500/70'
                      }`}
                    >
                      {!readOnly && (
                        <span className="no-print hidden group-hover:inline-flex items-center gap-0.5 absolute top-0.5 right-0.5 z-10 rounded bg-slate-900/80 text-white px-1 py-0.5 text-[8px] font-semibold">
                          <Pencil className="w-2.5 h-2.5" />
                          Edit Crew
                        </span>
                      )}
                      <div className="divide-y divide-slate-200 flex-1 flex flex-col">
                        {crewGroups.length === 0 && !readOnly && (
                          <div className="flex-1 flex items-center justify-center">
                            <span className="no-print opacity-0 group-hover:opacity-60 text-[9px] text-slate-500 font-medium">
                              + Edit Crewchange
                            </span>
                          </div>
                        )}
                        {crewGroups.map(([groupName, items]) => (
                          <div key={groupName}>
                            <div
                              className={`py-0.5 px-1 text-center font-bold text-[9px] ${crewGroupHeaderClass(
                                items[0]?.groupTone || 'green'
                              )}`}
                            >
                              {groupName}
                            </div>
                            {items.map((item) => (
                              <div
                                key={item.id}
                                className="grid grid-cols-[24px_1fr_24px] items-center border-b border-slate-200 text-[9px]"
                              >
                                <span className="font-mono text-center border-r border-slate-200 py-0.5 font-semibold text-slate-900 tabular-nums">
                                  {item.mobCount > 0 ? item.mobCount : ''}
                                </span>
                                <span className="px-1 py-0.5 text-center text-slate-900 leading-tight truncate">
                                  {item.roleDiscipline}
                                </span>
                                <span className="font-mono text-center border-l border-slate-200 py-0.5 font-semibold text-slate-900 tabular-nums">
                                  {item.demobCount > 0 ? item.demobCount : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>

                      {/* Bottom ON / OFF / POB Summary Row */}
                      <div className="border-t border-slate-400 bg-slate-50 grid grid-cols-[24px_1fr_24px] items-center text-[9px] font-bold">
                        <span className="font-mono text-center py-1 border-r border-slate-300 tabular-nums">
                          {day.pob?.totalMob ?? 0}
                        </span>
                        <div className="flex items-center justify-between px-1.5 py-1">
                          <span className="text-slate-600">POB</span>
                          <span
                            className={`font-mono text-[10px] font-extrabold tabular-nums ${
                              day.pob && day.pob.closingPob > day.pob.capacity
                                ? 'text-rose-600'
                                : 'text-slate-950'
                            }`}
                          >
                            {day.pob?.closingPob ?? state.rig.openingPob}
                          </span>
                        </div>
                        <span className="font-mono text-center py-1 border-l border-slate-300 tabular-nums">
                          {day.pob?.totalDemob ?? 0}
                        </span>
                      </div>
                    </div>

                    {/* Bottom Day Footer */}
                    <div className="bg-[#007096] text-white font-bold text-center py-0.5 border-t border-slate-400 text-[9px]">
                      {formatLongDayColumnHeader(day.date)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        );
      })}

      {/* Direct Click-to-Edit Popup Modal */}
      {!readOnly && editTarget && (
        <BoardCellEditModal
          mode={editTarget.mode}
          date={editTarget.date}
          state={state}
          dayPob={activeEditDayPob}
          onClose={() => setEditTarget(null)}
          onSaveEquipmentDay={(date, direction, items) => {
            onReplaceEquipmentDay?.(date, direction, items);
          }}
          onSaveVesselsDay={(date, items) => {
            onReplaceVesselsDay?.(date, items);
          }}
          onSaveCrewDay={(date, items) => {
            onReplaceCrewDay?.(date, items);
          }}
        />
      )}
      {/* Direct Click-to-Edit Board Header & Logo Popup Modal */}
      {!readOnly && headerEditSection && (
        <BoardHeaderEditModal
          rig={state.rig}
          asOfDate={state.project.asOfDate}
          initialSection={headerEditSection}
          onSave={(updatedRig, updatedAsOfDate) => {
            onSaveBoardHeader?.(updatedRig, updatedAsOfDate);
          }}
          onClose={() => setHeaderEditSection(null)}
        />
      )}
    </div>
  );
};
