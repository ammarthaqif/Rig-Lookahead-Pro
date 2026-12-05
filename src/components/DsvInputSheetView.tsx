import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  FileSpreadsheet,
  Lock,
  Plus,
  RefreshCw,
  Scissors,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  ActEstType,
  ActivityRowKind,
  CampaignState,
  DrillingActivity,
} from '../types/operations';
import { diffDaysISO, formatDayWithWeekday, minutesToHHMM } from '../utils/dateUtils';
import { FREE_DSV_ACTIVITY_LIMIT } from '../storage/offlineEntitlement';
import { DsvImportModal } from './DsvImportModal';

interface DsvInputSheetViewProps {
  state: CampaignState;
  highlightedActivityId?: string | null;
  isPaidUser?: boolean;
  freeRowLimit?: number;
  onOpenSubscriptionModal?: () => void;
  onReplaceAllActivities: (activities: DrillingActivity[], summary: string) => void;
  onImportActivities?: (activities: DrillingActivity[], mode: 'append' | 'replace') => void;
  onPopulateSampleData?: () => void;
  onSplitActivity: (id: string, firstPartMinutes: number) => void;
  onRecalculateSequence: () => void;
}

interface HoursCellInputProps {
  valueMinutes: number;
  blankWhenZero?: boolean;
  placeholder?: string;
  className?: string;
  onCommitMinutes: (minutes: number) => void;
}

const HoursCellInput: React.FC<HoursCellInputProps> = ({
  valueMinutes,
  blankWhenZero = false,
  placeholder = '0.00',
  className = '',
  onCommitMinutes,
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const cancelEscapeRef = React.useRef(false);

  const formattedDisplay =
    blankWhenZero && valueMinutes === 0 ? '' : (valueMinutes / 60).toFixed(2);

  const commitDraft = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === '') {
      if (valueMinutes !== 0) onCommitMinutes(0);
      return;
    }
    const parsed = parseFloat(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return;
    }
    const nextMinutes = Math.round(parsed * 60);
    if (nextMinutes !== valueMinutes) {
      onCommitMinutes(nextMinutes);
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={isFocused ? draft : formattedDisplay}
      placeholder={placeholder}
      onFocus={(e) => {
        cancelEscapeRef.current = false;
        setIsFocused(true);
        const initial =
          valueMinutes === 0
            ? blankWhenZero
              ? ''
              : '0'
            : String(Number((valueMinutes / 60).toFixed(2)));
        setDraft(initial);
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => {
        const next = e.target.value;
        if (/^\d*\.?\d*$/.test(next)) {
          setDraft(next);
        }
      }}
      onBlur={() => {
        if (!cancelEscapeRef.current) {
          commitDraft(draft);
        }
        cancelEscapeRef.current = false;
        setIsFocused(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          cancelEscapeRef.current = true;
          setIsFocused(false);
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
};


export const DsvInputSheetView: React.FC<DsvInputSheetViewProps> = ({
  state,
  highlightedActivityId,
  isPaidUser = false,
  freeRowLimit = FREE_DSV_ACTIVITY_LIMIT,
  onOpenSubscriptionModal,
  onReplaceAllActivities,
  onImportActivities,
  onPopulateSampleData,
  onSplitActivity,
  onRecalculateSequence,
}) => {
  const [splittingRow, setSplittingRow] = useState<DrillingActivity | null>(null);
  const [splitHours, setSplitHours] = useState<number>(2);
  const [showImportModal, setShowImportModal] = useState(false);
  const [clipboardImportSeed, setClipboardImportSeed] = useState<string | undefined>(undefined);

  const sortedActivities = useMemo(
    () => [...state.activities].sort((a, b) => a.orderIndex - b.orderIndex),
    [state.activities]
  );

  const atRowLimit = !isPaidUser && sortedActivities.length >= freeRowLimit;

  // Compute cumulative days and summary totals
  const totals = useMemo(() => {
    let afeMin = 0;
    let actMin = 0;
    let iltMin = 0;
    let nptMin = 0;
    for (const a of sortedActivities) {
      if (a.rowKind === 'section') continue;
      afeMin += a.plannedDurationMinutes;
      actMin += a.durationMinutes;
      iltMin += a.iltMinutes || 0;
      nptMin += a.nptMinutes || 0;
    }
    return {
      afeHrs: (afeMin / 60).toFixed(2),
      actHrs: (actMin / 60).toFixed(2),
      iltHrs: (iltMin / 60).toFixed(2),
      nptHrs: (nptMin / 60).toFixed(2),
      cumDays: (actMin / 1440).toFixed(2),
    };
  }, [sortedActivities]);

  const updateRowField = (
    id: string,
    patch: Partial<DrillingActivity>,
    summaryLabel: string
  ) => {
    const next = sortedActivities.map((a) => (a.id === id ? { ...a, ...patch } : a));
    onReplaceAllActivities(next, summaryLabel);
  };

  const insertRowAfter = (afterIndex: number, kind: ActivityRowKind) => {
    if (!isPaidUser && sortedActivities.length >= freeRowLimit) {
      onOpenSubscriptionModal?.();
      return;
    }
    const ref = sortedActivities[afterIndex];
    const newRow: DrillingActivity = {
      id: `act-${Date.now().toString(36)}`,
      date: ref?.date || state.project.asOfDate,
      orderIndex: afterIndex + 1,
      title:
        kind === 'section'
          ? 'NEW PHASE / SECTION HEADER'
          : kind === 'weather'
            ? 'Wait on Weather (WOW)'
            : 'New Rig Operation',
      holeSection: ref?.holeSection || '12 ¼" Intermediate',
      rigState: kind === 'weather' ? 'NPT / WOW' : 'Drilling',
      rowKind: kind,
      startMinute: 0,
      durationMinutes: kind === 'section' ? 0 : 240,
      endMinute: kind === 'section' ? 0 : 240,
      plannedDurationMinutes: kind === 'section' ? 0 : 240,
      actEst: 'EST',
      iltMinutes: 0,
      nptMinutes: kind === 'weather' ? 240 : 0,
      offlineNote: '',
      baselineDate: ref?.date || state.project.asOfDate,
      status: kind === 'weather' ? 'Delayed/Contingency' : 'Planned',
      contractorId: ref?.contractorId,
      isTimeLocked: false,
      equipmentRequirements: [],
      notes: '',
    };

    const next = [
      ...sortedActivities.slice(0, afterIndex + 1),
      newRow,
      ...sortedActivities.slice(afterIndex + 1),
    ].map((a, idx) => ({ ...a, orderIndex: idx }));

    onReplaceAllActivities(next, `Inserted ${kind} row in DSV sheet`);
  };

  const moveRow = (idx: number, dir: 'up' | 'down') => {
    const swap = dir === 'up' ? idx - 1 : idx + 1;
    if (swap < 0 || swap >= sortedActivities.length) return;
    const copy = [...sortedActivities];
    [copy[idx], copy[swap]] = [copy[swap], copy[idx]];
    const reindexed = copy.map((a, i) => ({ ...a, orderIndex: i }));
    onReplaceAllActivities(reindexed, `Reordered row in DSV sheet`);
  };

  const deleteRow = (id: string) => {
    const remaining = sortedActivities
      .filter((a) => a.id !== id)
      .map((a, i) => ({ ...a, orderIndex: i }));
    onReplaceAllActivities(remaining, `Deleted operation row from DSV sheet`);
  };

  // Running cumulative hours per row
  let runningMinutes = 0;

  const handleDirectClipboardPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (!onImportActivities || showImportModal || splittingRow) return;
    const pasted = e.clipboardData.getData('text/plain') || e.clipboardData.getData('text');
    if (!pasted) return;
    const hasTabs = pasted.includes('\t');
    const nonEmptyLines = pasted
      .replace(/^[\r\n]+|[\r\n]+$/g, '')
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '').length;
    if (hasTabs || nonEmptyLines > 1) {
      e.preventDefault();
      e.stopPropagation();
      setClipboardImportSeed(pasted);
      setShowImportModal(true);
    }
  };

  return (
    <div className="space-y-4" onPasteCapture={handleDirectClipboardPaste}>
      {/* Top DSV Input Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] px-4 py-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            DSV Operations Sequence & Time Log Input ({state.rig.wellId} · {state.rig.rigName})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Edits to Actual/EST hours automatically recalculate all downstream Start Times. Tip: Paste copied Excel rows (Ctrl+V / Cmd+V) directly anywhere on this sheet to map Operation Description &amp; AFE Time columns.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="hidden xl:flex items-center gap-3 mr-2 font-mono tabular-nums text-slate-600 dark:text-slate-300">
            <span>AFE: <strong>{totals.afeHrs}h</strong></span>
            <span>ACT/EST: <strong>{totals.actHrs}h</strong></span>
            <span>NPT: <strong className="text-rose-500">{totals.nptHrs}h</strong></span>
            <span>Cum: <strong>{totals.cumDays}d</strong></span>
          </div>

          {onImportActivities && (
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="inline-flex items-center gap-1 rounded border border-emerald-600/50 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 px-2.5 py-1.5 font-semibold hover:bg-emerald-600/20 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Import Excel / Clipboard
            </button>
          )}
          <button
            type="button"
            onClick={onRecalculateSequence}
            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 font-medium hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Recalculate
          </button>
          <button
            type="button"
            disabled={atRowLimit}
            onClick={() => insertRowAfter(sortedActivities.length - 1, 'section')}
            title={atRowLimit ? `Free plan limit (${freeRowLimit} rows) reached` : 'Add Section Header'}
            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-900 text-white px-2.5 py-1.5 font-semibold hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Section Header
          </button>
          <button
            type="button"
            disabled={atRowLimit}
            onClick={() => insertRowAfter(sortedActivities.length - 1, 'weather')}
            title={atRowLimit ? `Free plan limit (${freeRowLimit} rows) reached` : 'Add WOW / Weather Row'}
            className="inline-flex items-center gap-1 rounded border border-blue-800 bg-[#1F4E78] text-white px-2.5 py-1.5 font-semibold hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            WOW / Weather
          </button>
          <button
            type="button"
            disabled={atRowLimit}
            onClick={() => insertRowAfter(sortedActivities.length - 1, 'operation')}
            title={atRowLimit ? `Free plan limit (${freeRowLimit} rows) reached` : 'Add Operation Row'}
            className="inline-flex items-center gap-1 rounded bg-amber-500 text-slate-950 px-3 py-1.5 font-bold hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Operation
          </button>
        </div>
      </div>

      {!isPaidUser && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2 text-xs ${
            atRowLimit
              ? 'border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300'
          }`}
        >
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>
              <strong>Free Plan DSV Limit:</strong>{' '}
              <span className="font-mono font-bold tabular-nums">
                {sortedActivities.length} / {freeRowLimit}
              </span>{' '}
              activity rows used.
              {atRowLimit &&
                ' Limit reached — delete existing rows or upgrade to a paid plan for unlimited activities.'}
            </span>
          </div>
          {onOpenSubscriptionModal && (
            <button
              type="button"
              onClick={onOpenSubscriptionModal}
              className="rounded bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer shrink-0"
            >
              Upgrade Plan
            </button>
          )}
        </div>
      )}

      {sortedActivities.length === 0 && (
        <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111926] p-6 text-center space-y-3">
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
            No Operations Logged Yet
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
            Start with a clean drilling sequence by importing your well program activities and AFE hours from Excel or Clipboard, adding rows manually, or loading sample offshore data.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-xs">
            {onImportActivities && (
              <button
                type="button"
                onClick={() => setShowImportModal(true)}
                className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3.5 py-2 font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Import from Excel / Clipboard
              </button>
            )}
            <button
              type="button"
              onClick={() => insertRowAfter(-1, 'operation')}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add First Operation
            </button>
            {onPopulateSampleData && (
              <button
                type="button"
                onClick={onPopulateSampleData}
                className="inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Populate Sample Data
              </button>
            )}
          </div>
        </div>
      )}

      {/* Image 2 Spreadsheet Grid */}
      <div className="rounded-lg border border-slate-400 bg-white text-slate-950 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#CCFFCC] border-b-2 border-slate-500 text-slate-950 font-bold italic">
                <th className="py-2 px-2 border-r border-slate-400 w-32">Start Time</th>
                <th className="py-2 px-2 border-r border-slate-400 min-w-[280px]">Operation Description</th>
                <th className="py-2 px-2 border-r border-slate-400 w-20 text-center">AFE Time (hrs)</th>
                <th className="py-2 px-2 border-r border-slate-400 w-24 text-center">Actual Time (hrs)</th>
                <th className="py-2 px-2 border-r border-slate-400 w-16 text-center">ACT / EST</th>
                <th className="py-2 px-2 border-r border-slate-400 w-16 text-center">Cum Days</th>
                <th className="py-2 px-2 border-r border-slate-400 w-16 text-center">ILT Time</th>
                <th className="py-2 px-2 border-r border-slate-400 w-16 text-center">NPT</th>
                <th className="py-2 px-2 border-r border-slate-400 w-44 text-center">OFFLINE</th>
                <th className="py-2 px-2 border-r border-slate-400 min-w-[220px] text-center">Comment / Equipment Requirement</th>
                <th className="py-2 px-2 w-28 text-center not-italic">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300">
              {sortedActivities.map((act, idx) => {
                if (act.rowKind !== 'section') {
                  runningMinutes += act.durationMinutes;
                }
                const cumDaysVal = (runningMinutes / 1440).toFixed(2);
                const startTimeStr = `${minutesToHHMM(act.startMinute)} ${formatDayWithWeekday(act.date)}`;
                const isHighlighted = highlightedActivityId === act.id;

                // Section Header Row (Black bar matching Image 2)
                if (act.rowKind === 'section') {
                  return (
                    <tr key={act.id} className="bg-black text-white font-bold">
                      <td className="py-1.5 px-2 border-r border-slate-600 bg-[#D9E1F2] text-slate-950 font-mono text-[11px] tabular-nums">
                        {startTimeStr}
                      </td>
                      <td colSpan={3} className="py-1.5 px-2 border-r border-slate-600">
                        <input
                          type="text"
                          value={act.title}
                          onChange={(e) =>
                            updateRowField(act.id, { title: e.target.value }, 'Updated section header')
                          }
                          className="w-full bg-transparent text-white font-bold uppercase tracking-wide focus:outline-none"
                        />
                      </td>
                      <td className="py-1.5 px-2 border-r border-slate-600 bg-[#D9E1F2] text-red-700 font-bold italic text-center">
                        {act.actEst}
                      </td>
                      <td colSpan={5} className="py-1.5 px-2 border-r border-slate-600 bg-black" />
                      <td className="py-1 px-2 bg-slate-900 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={atRowLimit}
                            onClick={() => insertRowAfter(idx, 'operation')}
                            className="p-1 text-amber-400 hover:text-amber-300 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            title={
                              atRowLimit
                                ? `Free plan limit (${freeRowLimit} rows) reached`
                                : 'Insert Operation Below'
                            }
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteRow(act.id)}
                            className="p-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                            title="Delete Header"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }

                const isWeatherRow = act.rowKind === 'weather' || act.status === 'Delayed/Contingency';
                const rowBg = isHighlighted
                  ? 'bg-amber-100'
                  : isWeatherRow
                    ? 'bg-[#1F538D] text-white'
                    : idx % 2 === 0
                      ? 'bg-[#EEF5FC]'
                      : 'bg-white';

                return (
                  <tr key={act.id} className={rowBg}>
                    {/* Start Time (Auto-calculated) */}
                    <td
                      className={`py-1 px-2 border-r border-slate-300 font-mono text-[11px] tabular-nums whitespace-nowrap ${
                        isWeatherRow ? 'bg-[#DCE6F1] text-slate-950 font-semibold' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>{startTimeStr}</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateRowField(
                              act.id,
                              { isTimeLocked: !act.isTimeLocked },
                              `${act.isTimeLocked ? 'Unlocked' : 'Locked'} time window`
                            )
                          }
                          title={act.isTimeLocked ? 'Fixed Window Locked' : 'Auto-Flow'}
                          className={`cursor-pointer ${
                            act.isTimeLocked ? 'text-amber-600' : 'text-slate-400 hover:text-slate-700'
                          }`}
                        >
                          {act.isTimeLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                        </button>
                      </div>
                    </td>

                    {/* Operation Description */}
                    <td className="py-1 px-2 border-r border-slate-300">
                      <input
                        type="text"
                        value={act.title}
                        onChange={(e) =>
                          updateRowField(act.id, { title: e.target.value }, `Edited "${e.target.value}"`)
                        }
                        className={`w-full bg-transparent focus:outline-none focus:ring-1 focus:ring-amber-500 rounded px-1 py-0.5 font-medium ${
                          isWeatherRow ? 'text-white placeholder-slate-300' : 'text-slate-950'
                        }`}
                      />
                    </td>

                    {/* AFE Time (hrs) */}
                    <td className="py-1 px-1.5 border-r border-slate-300 text-right">
                      <HoursCellInput
                        valueMinutes={act.plannedDurationMinutes}
                        onCommitMinutes={(mins) =>
                          updateRowField(
                            act.id,
                            { plannedDurationMinutes: mins },
                            `Updated AFE hrs (${(mins / 60).toFixed(2)}h) for "${act.title}"`
                          )
                        }
                        className={`w-full text-right font-mono tabular-nums bg-transparent focus:outline-none focus:ring-1 focus:ring-amber-500 rounded px-1 ${
                          isWeatherRow ? 'text-white' : 'text-slate-800'
                        }`}
                      />
                    </td>

                    {/* Actual Time (hrs) */}
                    <td className="py-1 px-1.5 border-r border-slate-300 text-right">
                      <HoursCellInput
                        valueMinutes={act.durationMinutes}
                        onCommitMinutes={(mins) =>
                          updateRowField(
                            act.id,
                            { durationMinutes: mins },
                            `Updated duration to ${(mins / 60).toFixed(2)}h for "${act.title}"`
                          )
                        }
                        className={`w-full text-right font-mono font-bold italic tabular-nums bg-transparent focus:outline-none focus:ring-1 focus:ring-amber-500 rounded px-1 ${
                          isWeatherRow ? 'text-white' : 'text-slate-950'
                        }`}
                      />
                    </td>

                    {/* ACT / EST */}
                    <td className="py-1 px-1 border-r border-slate-300 text-center bg-white">
                      <select
                        value={act.actEst}
                        onChange={(e) =>
                          updateRowField(
                            act.id,
                            { actEst: e.target.value as ActEstType },
                            `Marked "${act.title}" as ${e.target.value}`
                          )
                        }
                        className="w-full text-center font-bold italic text-red-600 bg-transparent focus:outline-none cursor-pointer"
                      >
                        <option value="ACT">ACT</option>
                        <option value="EST">EST</option>
                      </select>
                    </td>

                    {/* Cum Days */}
                    <td className="py-1 px-2 border-r border-slate-300 text-right font-mono text-[11px] tabular-nums bg-white text-slate-700">
                      {cumDaysVal}
                    </td>

                    {/* ILT Time */}
                    <td className="py-1 px-1 border-r border-slate-300 text-right bg-white">
                      <HoursCellInput
                        valueMinutes={act.iltMinutes || 0}
                        blankWhenZero
                        placeholder="0.00"
                        onCommitMinutes={(mins) =>
                          updateRowField(
                            act.id,
                            { iltMinutes: mins },
                            `Updated ILT time`
                          )
                        }
                        className="w-full text-right font-mono tabular-nums text-slate-800 bg-transparent focus:outline-none focus:ring-1 focus:ring-amber-500 rounded px-1"
                      />
                    </td>

                    {/* NPT */}
                    <td className="py-1 px-1 border-r border-slate-300 text-right bg-white">
                      <HoursCellInput
                        valueMinutes={act.nptMinutes || 0}
                        blankWhenZero
                        placeholder="0.00"
                        onCommitMinutes={(mins) =>
                          updateRowField(
                            act.id,
                            { nptMinutes: mins },
                            `Updated NPT time`
                          )
                        }
                        className="w-full text-right font-mono tabular-nums text-rose-700 font-semibold bg-transparent focus:outline-none focus:ring-1 focus:ring-amber-500 rounded px-1"
                      />
                    </td>

                    {/* OFFLINE */}
                    <td className="py-1 px-1.5 border-r border-slate-300 bg-white">
                      <input
                        type="text"
                        value={act.offlineNote || ''}
                        onChange={(e) =>
                          updateRowField(
                            act.id,
                            { offlineNote: e.target.value },
                            `Updated offline note`
                          )
                        }
                        className="w-full text-slate-800 bg-transparent focus:outline-none px-1"
                      />
                    </td>

                    {/* Comment / Equipment Requirement */}
                    <td className="py-1 px-1.5 border-r border-slate-300 bg-white">
                      <input
                        type="text"
                        value={act.notes || ''}
                        onChange={(e) =>
                          updateRowField(act.id, { notes: e.target.value }, `Updated comment`)
                        }
                        className="w-full text-blue-700 font-bold italic bg-transparent focus:outline-none px-1"
                      />
                    </td>

                    {/* Row Actions */}
                    <td className="py-1 px-1.5 bg-white text-right">
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => moveRow(idx, 'up')}
                          disabled={idx === 0}
                          className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-25 cursor-pointer"
                          title="Move Up"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveRow(idx, 'down')}
                          disabled={idx === sortedActivities.length - 1}
                          className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-25 cursor-pointer"
                          title="Move Down"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={atRowLimit}
                          onClick={() => insertRowAfter(idx, 'operation')}
                          className="p-1 text-emerald-600 hover:text-emerald-800 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                          title={
                            atRowLimit
                              ? `Free plan limit (${freeRowLimit} rows) reached`
                              : 'Insert Operation Below'
                          }
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={act.durationMinutes < 120 || atRowLimit}
                          onClick={() => {
                            setSplittingRow(act);
                            setSplitHours(Math.max(0.5, Math.floor(act.durationMinutes / 120)));
                          }}
                          className="p-1 text-slate-600 hover:text-slate-900 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                          title={
                            atRowLimit
                              ? `Free plan limit (${freeRowLimit} rows) reached`
                              : 'Split Operation'
                          }
                        >
                          <Scissors className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteRow(act.id)}
                          className="p-1 text-rose-600 hover:text-rose-800 cursor-pointer"
                          title="Delete Row"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Note on Time Delta */}
      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between px-1">
        <span>
          Total Campaign Span: {diffDaysISO(state.project.campaignStartDate, state.project.campaignEndDate) + 1} days
        </span>
        <span>
          Any row edit updates Start Times sequentially and syncs directly to the Lookahead Board.
        </span>
      </div>

      {/* Split Modal */}
      {splittingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Split Sequential Operation
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Split &ldquo;{splittingRow.title}&rdquo; ({(splittingRow.durationMinutes / 60).toFixed(2)} hrs) into two sequential entries.
            </p>
            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Part 1 Duration (Hours)
              </label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                max={splittingRow.durationMinutes / 60 - 0.5}
                value={splitHours}
                onChange={(e) => setSplitHours(parseFloat(e.target.value) || 0.5)}
                className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSplittingRow(null)}
                className="rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onSplitActivity(splittingRow.id, Math.round(splitHours * 60));
                  setSplittingRow(null);
                }}
                className="rounded bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                Split Row
              </button>
            </div>
          </div>
        </div>
      )}
      {showImportModal && onImportActivities && (
        <DsvImportModal
          state={state}
          isPaidUser={isPaidUser}
          freeRowLimit={freeRowLimit}
          initialClipboardText={clipboardImportSeed}
          onOpenSubscriptionModal={onOpenSubscriptionModal}
          onImportActivities={(activities, mode) => onImportActivities(activities, mode)}
          onClose={() => {
            setShowImportModal(false);
            setClipboardImportSeed(undefined);
          }}
        />
      )}
    </div>
  );
};
