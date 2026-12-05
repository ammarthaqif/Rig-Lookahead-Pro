import React, { useCallback, useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Lock,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ActEstType,
  ActivityRowKind,
  CampaignState,
  DrillingActivity,
} from '../types/operations';
import {
  findMatchingColumn,
  inferDsvColumnsFromContent,
  parseDurationToHours,
  parseExcelWorkbook,
} from '../utils/excelImportUtils';
import { FREE_DSV_ACTIVITY_LIMIT } from '../storage/offlineEntitlement';
import { SpreadsheetPasteBox } from './SpreadsheetPasteBox';

interface DsvImportModalProps {
  state: CampaignState;
  isPaidUser?: boolean;
  freeRowLimit?: number;
  initialClipboardText?: string;
  onOpenSubscriptionModal?: () => void;
  onImportActivities: (activities: DrillingActivity[], mode: 'append' | 'replace') => void;
  onClose: () => void;
}

interface ParsedDsvDraft {
  id: string;
  selected: boolean;
  rowKind: ActivityRowKind;
  title: string;
  holeSection: string;
  afeHours: number;
  actualHours: number;
  actEst: ActEstType;
  iltHours: number;
  nptHours: number;
  offlineNote: string;
  notes: string;
}

function inferRowKind(
  title: string,
  rawKind: string,
  afeHours: number,
  actualHours: number
): ActivityRowKind {
  const k = rawKind.toLowerCase();
  if (k.includes('sec') || k.includes('header') || k.includes('phase')) return 'section';
  if (k.includes('wow') || k.includes('weather')) return 'weather';

  const trimmed = title.trim();
  if (/\b(wow|wait on weather)\b/i.test(trimmed)) return 'weather';
  if (
    afeHours === 0 &&
    actualHours === 0 &&
    trimmed.length > 0 &&
    trimmed === trimmed.toUpperCase() &&
    /[A-Z]/.test(trimmed)
  ) {
    return 'section';
  }
  return 'operation';
}

interface SheetEntry {
  headers: string[];
  rows: Record<string, unknown>[];
  hasHeaderRow?: boolean;
  columnSamples?: Record<string, string>;
}

export const DsvImportModal: React.FC<DsvImportModalProps> = ({
  state,
  isPaidUser = false,
  freeRowLimit = FREE_DSV_ACTIVITY_LIMIT,
  initialClipboardText,
  onOpenSubscriptionModal,
  onImportActivities,
  onClose,
}) => {
  const [sourceTab, setSourceTab] = useState<'clipboard' | 'excel'>('clipboard');
  const [fileName, setFileName] = useState('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [rawSheets, setRawSheets] = useState<Record<string, SheetEntry>>({});

  // Column mappings
  const [colDesc, setColDesc] = useState('');
  const [colAfe, setColAfe] = useState('');
  const [colActual, setColActual] = useState('');
  const [colActEst, setColActEst] = useState('');
  const [colKind, setColKind] = useState('');
  const [colHoleSection, setColHoleSection] = useState('');
  const [colIlt, setColIlt] = useState('');
  const [colNpt, setColNpt] = useState('');
  const [colOffline, setColOffline] = useState('');
  const [colComment, setColComment] = useState('');

  const [drafts, setDrafts] = useState<ParsedDsvDraft[]>([]);
  const [importMode, setImportMode] = useState<'append' | 'replace'>(
    state.activities.length === 0 ? 'replace' : 'append'
  );
  const [anchorDate, setAnchorDate] = useState(state.project.asOfDate);
  const [parseError, setParseError] = useState<string | null>(null);

  const buildDrafts = useCallback(
    (
    rows: Record<string, unknown>[],
    m: {
      desc: string;
      afe: string;
      actual: string;
      actEst: string;
      kind: string;
      holeSection: string;
      ilt: string;
      npt: string;
      offline: string;
      comment: string;
    }
  ) => {
    const parsed: ParsedDsvDraft[] = rows
      .map((r, idx) => {
        const title = m.desc ? String(r[m.desc] ?? '').trim() : '';
        if (!title) return null;

        const afeHours = m.afe ? parseDurationToHours(r[m.afe], 0) : 0;
        const rawActualVal = m.actual ? r[m.actual] : '';
        const hasExplicitActual =
          m.actual !== '' && rawActualVal !== '' && rawActualVal !== null && rawActualVal !== undefined;
        const actualHours = hasExplicitActual
          ? parseDurationToHours(rawActualVal, afeHours)
          : afeHours;

        const rawKind = m.kind ? String(r[m.kind] ?? '').trim() : '';
        const rowKind = inferRowKind(title, rawKind, afeHours, actualHours);

        const rawActEst = m.actEst ? String(r[m.actEst] ?? '').trim().toUpperCase() : '';
        const actEst: ActEstType = rawActEst === 'ACT' ? 'ACT' : 'EST';

        const holeSection =
          (m.holeSection ? String(r[m.holeSection] ?? '').trim() : '') || 'Operations';
        const iltHours = m.ilt ? parseDurationToHours(r[m.ilt], 0) : 0;
        const nptHours = m.npt
          ? parseDurationToHours(r[m.npt], 0)
          : rowKind === 'weather'
            ? actualHours
            : 0;
        const offlineNote = m.offline ? String(r[m.offline] ?? '').trim() : '';
        const notes = m.comment ? String(r[m.comment] ?? '').trim() : '';

        return {
          id: `dsv-imp-${idx}-${Date.now().toString(36)}`,
          selected: true,
          rowKind,
          title,
          holeSection,
          afeHours: rowKind === 'section' ? 0 : Number(afeHours.toFixed(2)),
          actualHours: rowKind === 'section' ? 0 : Number(actualHours.toFixed(2)),
          actEst,
          iltHours: Number(iltHours.toFixed(2)),
          nptHours: Number(nptHours.toFixed(2)),
          offlineNote,
          notes,
        };
      })
      .filter((x): x is ParsedDsvDraft => x !== null);

    setDrafts(parsed);
  },
    []
  );

  const applySheet = (name: string, sheetsMap: Record<string, SheetEntry>) => {
    setSelectedSheet(name);
    const sheet = sheetsMap[name];
    if (!sheet) return;
    const h = sheet.headers;
    const inferred = inferDsvColumnsFromContent(h, sheet.rows);
    const m = {
      desc:
        findMatchingColumn(h, [
          'Operation Description',
          'Operation',
          'Activity Description',
          'Activity',
          'Description',
          'Task',
        ]) || inferred.desc,
      afe:
        findMatchingColumn(h, [
          'AFE Time (hrs)',
          'AFE Time',
          'AFE Hrs',
          'AFE',
          'Planned Hrs',
          'Plan Hrs',
        ]) || inferred.afe,
      actual:
        findMatchingColumn(h, [
          'Actual Time (hrs)',
          'Actual Time',
          'Actual Hrs',
          'Actual',
          'Duration',
          'Hours',
          'Hrs',
        ]) || inferred.actual,
      actEst: findMatchingColumn(h, ['ACT / EST', 'ACT/EST', 'Type', 'Basis']),
      kind: findMatchingColumn(h, ['Row Type', 'Row Kind', 'Kind', 'Category']),
      holeSection: findMatchingColumn(h, ['Hole Section', 'Section', 'Phase']),
      ilt: findMatchingColumn(h, ['ILT Time', 'ILT', 'ILT Hrs']),
      npt: findMatchingColumn(h, ['NPT', 'NPT Time', 'NPT Hrs']),
      offline: findMatchingColumn(h, ['OFFLINE', 'Offline Note', 'Offline']),
      comment: findMatchingColumn(h, [
        'Comment / Equipment Requirement',
        'Comment',
        'Comments',
        'Equipment',
        'Notes',
        'Remarks',
      ]),
    };

    if (!m.desc && h.length > 0) m.desc = h[0];

    setColDesc(m.desc);
    setColAfe(m.afe);
    setColActual(m.actual);
    setColActEst(m.actEst);
    setColKind(m.kind);
    setColHoleSection(m.holeSection);
    setColIlt(m.ilt);
    setColNpt(m.npt);
    setColOffline(m.offline);
    setColComment(m.comment);
    buildDrafts(sheet.rows, m);
  };

  useEffect(() => {
    if (!selectedSheet || !rawSheets[selectedSheet]) return;
    buildDrafts(rawSheets[selectedSheet].rows, {
      desc: colDesc,
      afe: colAfe,
      actual: colActual,
      actEst: colActEst,
      kind: colKind,
      holeSection: colHoleSection,
      ilt: colIlt,
      npt: colNpt,
      offline: colOffline,
      comment: colComment,
    });
  }, [
    buildDrafts,
    rawSheets,
    selectedSheet,
    colDesc,
    colAfe,
    colActual,
    colActEst,
    colKind,
    colHoleSection,
    colIlt,
    colNpt,
    colOffline,
    colComment,
  ]);

  const handleFileUpload = async (file: File) => {
    setParseError(null);
    try {
      const parsed = await parseExcelWorkbook(file);
      if (parsed.sheetNames.length === 0) {
        setParseError('No worksheets found in Excel file.');
        return;
      }
      setFileName(file.name);
      setSheetNames(parsed.sheetNames);
      setRawSheets(parsed.sheets);
      applySheet(parsed.sheetNames[0], parsed.sheets);
    } catch {
      setParseError('Failed to read Excel file. Upload a valid .xlsx, .xls, or .csv file.');
    }
  };

  const handleClipboardParsed = (parsed: SheetEntry) => {
    setParseError(null);
    const sheets: Record<string, SheetEntry> = { 'Clipboard Paste': parsed };
    setFileName('Clipboard Paste');
    setSheetNames(['Clipboard Paste']);
    setRawSheets(sheets);
    applySheet('Clipboard Paste', sheets);
  };

  const handleDownloadSample = () => {
    const sampleRows = [
      {
        'Row Type': 'Section',
        'Operation Description': '12 1/4" INTERMEDIATE SECTION',
        'AFE Time (hrs)': 0,
        'Actual Time (hrs)': 0,
        'ACT / EST': 'EST',
        'ILT Time': 0,
        NPT: 0,
        OFFLINE: '',
        'Comment / Equipment Requirement': '',
      },
      {
        'Row Type': 'Operation',
        'Operation Description': 'Rig up & MU 12 1/4" RSS/LWD BHA, RIH to shoe',
        'AFE Time (hrs)': 8.0,
        'Actual Time (hrs)': 7.5,
        'ACT / EST': 'ACT',
        'ILT Time': 0,
        NPT: 0,
        OFFLINE: 'Prepare 9 5/8" casing tally',
        'Comment / Equipment Requirement': 'Sample BHA Basket on deck',
      },
      {
        'Row Type': 'Operation',
        'Operation Description': 'Drill out shoe track, perform FIT & drill 12 1/4" hole to TD',
        'AFE Time (hrs)': 24.0,
        'Actual Time (hrs)': 24.0,
        'ACT / EST': 'EST',
        'ILT Time': 0,
        NPT: 0,
        OFFLINE: 'Load cement bulk tanks on Supply Vessel Echo',
        'Comment / Equipment Requirement': 'Call-out 9 5/8" casing via Supply Vessel Bravo',
      },
      {
        'Row Type': 'Weather',
        'Operation Description': 'Wait on Weather (WOW) - Swell > 2.5m',
        'AFE Time (hrs)': 0,
        'Actual Time (hrs)': 6.0,
        'ACT / EST': 'EST',
        'ILT Time': 0,
        NPT: 6.0,
        OFFLINE: '',
        'Comment / Equipment Requirement': 'Monitor marine forecast',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'DSV_Sequence');
    XLSX.writeFile(wb, `DSV_Operations_Sequence_Template_${state.project.asOfDate}.xlsx`);
  };

  const currentCount = state.activities.length;
  const maxImportable = isPaidUser
    ? Number.POSITIVE_INFINITY
    : importMode === 'replace'
      ? freeRowLimit
      : Math.max(0, freeRowLimit - currentCount);
  const selectedDraftsCount = drafts.filter((d) => d.selected && d.title.trim().length > 0).length;
  const appendNoSlots = !isPaidUser && importMode === 'append' && currentCount >= freeRowLimit;
  const exceedsFreeLimit = !isPaidUser && selectedDraftsCount > maxImportable;

  const handleConfirmImport = () => {
    const chosen = drafts.filter((d) => d.selected && d.title.trim().length > 0);
    if (chosen.length === 0 || appendNoSlots) return;

    const boundedChosen = isPaidUser ? chosen : chosen.slice(0, maxImportable);
    if (boundedChosen.length === 0) return;

    const existingSorted = [...state.activities].sort((a, b) => a.orderIndex - b.orderIndex);
    const startIdx = importMode === 'append' ? existingSorted.length : 0;

    const activities: DrillingActivity[] = boundedChosen.map((d, i) => {
      const afeMin = d.rowKind === 'section' ? 0 : Math.round(d.afeHours * 60);
      const actMin = d.rowKind === 'section' ? 0 : Math.round(d.actualHours * 60);
      return {
        id: `act-imp-${Date.now().toString(36)}-${i}`,
        date: anchorDate,
        orderIndex: startIdx + i,
        title: d.title.trim(),
        holeSection: d.holeSection || 'Operations',
        rigState: d.rowKind === 'weather' ? 'NPT / WOW' : d.rowKind === 'section' ? 'Phase' : 'Drilling',
        rowKind: d.rowKind,
        startMinute: 0,
        durationMinutes: actMin,
        endMinute: actMin,
        plannedDurationMinutes: afeMin,
        actEst: d.actEst,
        iltMinutes: Math.round(d.iltHours * 60),
        nptMinutes: Math.round(d.nptHours * 60),
        offlineNote: d.offlineNote,
        baselineDate: anchorDate,
        status:
          d.rowKind === 'weather'
            ? 'Delayed/Contingency'
            : d.actEst === 'ACT'
              ? 'Completed'
              : 'Planned',
        isTimeLocked: false,
        equipmentRequirements: [],
        notes: d.notes,
      };
    });

    onImportActivities(activities, importMode);
    onClose();
  };

  const activeSheet = selectedSheet ? rawSheets[selectedSheet] : undefined;
  const currentHeaders = activeSheet?.headers || [];
  const getColumnSample = (header: string): string => {
    if (!activeSheet) return '';
    if (activeSheet.columnSamples?.[header]) return activeSheet.columnSamples[header];
    for (const row of activeSheet.rows) {
      const val = String(row[header] ?? '').trim();
      if (val) return val;
    }
    return '';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 overflow-y-auto">
      <div className="w-full max-w-5xl rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111926] shadow-2xl my-4 flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Import DSV Activities &amp; AFE Time (Excel or Clipboard)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Copy-paste cells directly from your Excel drilling program or upload an .xlsx / .csv file. Start Times auto-cascade sequentially.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSample}
              className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Sample Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          {!isPaidUser && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  {appendNoSlots ? (
                    <>
                      <strong>Free Plan Limit Reached ({currentCount}/{freeRowLimit} rows):</strong>{' '}
                      Switch import mode to &ldquo;Replace All Existing Operations&rdquo; (up to {freeRowLimit} rows) or upgrade for unlimited rows.
                    </>
                  ) : exceedsFreeLimit ? (
                    <>
                      <strong>Free Plan Cap ({freeRowLimit} rows max):</strong>{' '}
                      {selectedDraftsCount} rows selected — only the first {maxImportable} row(s) will be imported.
                    </>
                  ) : (
                    <>
                      <strong>Free Plan Limit:</strong> DSV Input Sheet allows up to {freeRowLimit} total rows ({currentCount}/{freeRowLimit} currently used).
                    </>
                  )}
                </span>
              </div>
              {onOpenSubscriptionModal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSubscriptionModal();
                  }}
                  className="rounded bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer shrink-0"
                >
                  Upgrade Plan
                </button>
              )}
            </div>
          )}

          {/* Source Switcher */}
          <div className="inline-flex items-center rounded border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setSourceTab('clipboard')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-semibold cursor-pointer ${
                sourceTab === 'clipboard'
                  ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              Paste from Excel / Clipboard
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('excel')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-semibold cursor-pointer ${
                sourceTab === 'excel'
                  ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Upload Excel File (.xlsx / .csv)
            </button>
          </div>

          {sourceTab === 'clipboard' ? (
            <SpreadsheetPasteBox
              formatHint="Copy any range from Excel (with or without headers) and paste below — you can assign Operation Description and AFE Time columns right underneath."
              initialText={initialClipboardText}
              onParsed={handleClipboardParsed}
            />
          ) : (
            <label className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 p-6 text-center cursor-pointer hover:border-amber-500 transition-colors">
              <FileSpreadsheet className="w-8 h-8 text-amber-500 mb-2" />
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {fileName && fileName !== 'Clipboard Paste'
                  ? `Loaded: ${fileName}`
                  : 'Click to upload DSV Operations Sequence (.xlsx / .xls / .csv)'}
              </span>
              <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Supports decimal hours (e.g., 12.5) and HH:MM durations (e.g., 12:30)
              </span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileUpload(f);
                }}
              />
            </label>
          )}

          {parseError && (
            <div className="rounded border border-rose-300 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-rose-700 dark:text-rose-300">
              {parseError}
            </div>
          )}

          {/* Column Mapping */}
          {sheetNames.length > 0 && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Source:</span>
                  <select
                    value={selectedSheet}
                    onChange={(e) => applySheet(e.target.value, rawSheets)}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 font-medium"
                  >
                    {sheetNames.map((sn) => (
                      <option key={sn} value={sn}>
                        {sn}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Selecting any column below updates the preview immediately.
                </span>
              </div>

              {currentHeaders.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {currentHeaders.map((h) => {
                    const sample = getColumnSample(h);
                    return (
                      <span
                        key={h}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-[10px] text-slate-600 dark:text-slate-300"
                      >
                        <strong className="text-slate-900 dark:text-slate-100">{h}:</strong>
                        <span className="truncate max-w-[160px] font-mono">
                          {sample || '(empty)'}
                        </span>
                      </span>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
                {[
                  { label: 'Operation Description *', val: colDesc, set: setColDesc, primary: true },
                  { label: 'AFE Time (hrs)', val: colAfe, set: setColAfe, primary: true },
                  { label: 'Actual Time (hrs)', val: colActual, set: setColActual, primary: false },
                  { label: 'ACT / EST', val: colActEst, set: setColActEst, primary: false },
                  { label: 'Comment / Equipment', val: colComment, set: setColComment, primary: false },
                  { label: 'Row Type (Op/Sec/WOW)', val: colKind, set: setColKind, primary: false },
                  { label: 'Hole Section', val: colHoleSection, set: setColHoleSection, primary: false },
                  { label: 'ILT Time (hrs)', val: colIlt, set: setColIlt, primary: false },
                  { label: 'NPT (hrs)', val: colNpt, set: setColNpt, primary: false },
                  { label: 'OFFLINE Note', val: colOffline, set: setColOffline, primary: false },
                ].map((f) => (
                  <div key={f.label}>
                    <label
                      className={`block text-[11px] mb-1 ${
                        f.primary
                          ? 'font-bold text-amber-700 dark:text-amber-300'
                          : 'font-medium text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {f.label}
                    </label>
                    <select
                      value={f.val}
                      onChange={(e) => f.set(e.target.value)}
                      className={`w-full rounded border bg-white dark:bg-slate-900 px-2 py-1 ${
                        f.primary
                          ? 'border-amber-500/60 ring-1 ring-amber-500/30 font-semibold'
                          : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      <option value="">-- Not Mapped --</option>
                      {currentHeaders.map((h) => {
                        const sample = getColumnSample(h);
                        const shortSample =
                          sample.length > 24 ? `${sample.slice(0, 24)}…` : sample;
                        return (
                          <option key={h} value={h}>
                            {shortSample ? `${h} — "${shortSample}"` : h}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Preview Table */}
          {drafts.length > 0 && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#0E1520] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Preview Operations ({drafts.filter((d) => d.selected).length} selected ·{' '}
                  <span className="font-mono tabular-nums">
                    AFE {drafts.filter((d) => d.selected).reduce((s, d) => s + d.afeHours, 0).toFixed(2)}h
                  </span>
                  {' / '}
                  <span className="font-mono tabular-nums">
                    ACT/EST {drafts.filter((d) => d.selected).reduce((s, d) => s + d.actualHours, 0).toFixed(2)}h
                  </span>
                  )
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {importMode === 'replace' && (
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      <span>Start Date:</span>
                      <input
                        type="date"
                        value={anchorDate}
                        onChange={(e) => setAnchorDate(e.target.value)}
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono"
                      />
                    </label>
                  )}
                  <select
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as 'append' | 'replace')}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                  >
                    <option value="append">Append After Existing Rows</option>
                    <option value="replace">Replace All Existing Operations</option>
                  </select>
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      <th className="py-1.5 px-2 w-8">Use</th>
                      <th className="py-1.5 px-2 w-28">Kind</th>
                      <th className="py-1.5 px-2 min-w-[240px]">Operation Description</th>
                      <th className="py-1.5 px-2 w-20 text-right">AFE Hrs</th>
                      <th className="py-1.5 px-2 w-20 text-right">ACT Hrs</th>
                      <th className="py-1.5 px-2 w-20 text-center">ACT/EST</th>
                      <th className="py-1.5 px-2 w-36">Comment</th>
                      <th className="py-1.5 px-2 w-8 text-right">Del</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {drafts.map((row, idx) => (
                      <tr key={row.id}>
                        <td className="py-1.5 px-2">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={(e) => {
                              const next = [...drafts];
                              next[idx] = { ...row, selected: e.target.checked };
                              setDrafts(next);
                            }}
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={row.rowKind}
                            onChange={(e) => {
                              const next = [...drafts];
                              next[idx] = { ...row, rowKind: e.target.value as ActivityRowKind };
                              setDrafts(next);
                            }}
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5"
                          >
                            <option value="operation">Operation</option>
                            <option value="section">Section</option>
                            <option value="weather">WOW / Weather</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={row.title}
                            onChange={(e) => {
                              const next = [...drafts];
                              next[idx] = { ...row, title: e.target.value };
                              setDrafts(next);
                            }}
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-0.5"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="0.25"
                            min="0"
                            disabled={row.rowKind === 'section'}
                            value={row.afeHours}
                            onChange={(e) => {
                              const next = [...drafts];
                              next[idx] = {
                                ...row,
                                afeHours: Math.max(0, parseFloat(e.target.value) || 0),
                              };
                              setDrafts(next);
                            }}
                            className="w-16 text-right font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-0.5"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <input
                            type="number"
                            step="0.25"
                            min="0"
                            disabled={row.rowKind === 'section'}
                            value={row.actualHours}
                            onChange={(e) => {
                              const next = [...drafts];
                              next[idx] = {
                                ...row,
                                actualHours: Math.max(0, parseFloat(e.target.value) || 0),
                              };
                              setDrafts(next);
                            }}
                            className="w-16 text-right font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-0.5"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <select
                            value={row.actEst}
                            onChange={(e) => {
                              const next = [...drafts];
                              next[idx] = { ...row, actEst: e.target.value as ActEstType };
                              setDrafts(next);
                            }}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 font-bold"
                          >
                            <option value="EST">EST</option>
                            <option value="ACT">ACT</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={row.notes}
                            onChange={(e) => {
                              const next = [...drafts];
                              next[idx] = { ...row, notes: e.target.value };
                              setDrafts(next);
                            }}
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-0.5"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <button
                            type="button"
                            onClick={() => setDrafts(drafts.filter((x) => x.id !== row.id))}
                            className="text-rose-500 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={drafts.filter((d) => d.selected).length === 0 || appendNoSlots}
            onClick={handleConfirmImport}
            className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Operations &amp; Recalculate
          </button>
        </div>
      </div>
    </div>
  );
};
