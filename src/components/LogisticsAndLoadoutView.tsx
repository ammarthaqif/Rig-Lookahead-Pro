import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  CheckCircle2,
  ClipboardPaste,
  CloudRain,
  Download,
  FileSpreadsheet,
  PackageCheck,
  Plus,
  Ship,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import {
  CampaignState,
  DailyVesselPlacement,
  EquipmentItem,
  EquipmentPackageTransfer,
  EquipmentWhereabouts,
  LoadoutReadinessStatus,
  LookaheadHorizon,
  PobMovement,
  VesselMovement,
  VesselMovementStatus,
  WeatherRating,
} from '../types/operations';
import { addDaysISO, getDateRangeISO, formatShortDate } from '../utils/dateUtils';
import {
  findMatchingColumn,
  normalizeExcelDate,
  parseExcelWorkbook,
} from '../utils/excelImportUtils';
import {
  getAllCrewTransportOptions,
  getAllVesselTypeOptions,
  mergeUniqueTransportTypes,
} from '../utils/transportTypes';
import { CrewImportTab } from './CrewImportTab';
import { EquipmentImportTab } from './EquipmentImportTab';
import { EquipmentLoadoutView } from './EquipmentLoadoutView';
import { PobMarineView } from './PobMarineView';
import { SpreadsheetPasteBox } from './SpreadsheetPasteBox';

interface LogisticsAndLoadoutViewProps {
  state: CampaignState;
  horizon: LookaheadHorizon;
  onUpdateCustomTransportTypes?: (types: string[]) => void;
  onUpdateWeather: (date: string, rating: WeatherRating) => void;
  onUpsertVesselPlacement: (placement: DailyVesselPlacement) => void;
  onDeleteVesselPlacement: (id: string) => void;
  onBulkImportBoardLogistics?: (
    weatherUpdates: { date: string; rating: WeatherRating }[],
    vesselPlacements: DailyVesselPlacement[],
    mode: 'append' | 'replace-dates'
  ) => void;
  onImportCrewMovements: (entries: PobMovement[], mode: 'append' | 'replace-dates') => void;
  onImportEquipmentTransfers: (
    transfers: EquipmentPackageTransfer[],
    catalogAdditions: EquipmentItem[],
    mode: 'append' | 'replace-dates'
  ) => void;
  onAddEquipmentTransfer: (transfer: Omit<EquipmentPackageTransfer, 'id'>) => void;
  onDeleteEquipmentTransfer: (id: string) => void;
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
  onAddPobMovement: (entry: Omit<PobMovement, 'id'>) => void;
  onDeletePobMovement: (id: string) => void;
  onAddVesselMovement: (entry: Omit<VesselMovement, 'id'>) => void;
  onUpdateVesselMovementStatus: (id: string, status: VesselMovementStatus) => void;
  onDeleteVesselMovement: (id: string) => void;
}

function parseWeatherRating(raw: string): WeatherRating | null {
  const low = raw.trim().toLowerCase();
  if (!low) return null;
  if (low.includes('marginal-good') || low.includes('marginal good')) return 'Marginal-Good';
  if (low.includes('marginal-bad') || low.includes('marginal bad')) return 'Marginal-Bad';
  if (low.includes('marginal')) return 'Marginal';
  if (low.includes('good')) return 'Good';
  if (low.includes('bad') || low.includes('poor') || low.includes('rough')) return 'Bad';
  return null;
}

function parseVesselTone(raw: string): DailyVesselPlacement['tone'] {
  const low = raw.trim().toLowerCase();
  if (low.includes('cyan') || low.includes('blue') || low.includes('standby') || low.includes('floatel')) {
    return 'cyan';
  }
  if (low.includes('yellow') || low.includes('transit') || low.includes('>>')) {
    return 'yellow';
  }
  if (low.includes('green') || low.includes('@')) {
    return 'green';
  }
  return 'neutral';
}

interface ParsedLogisticsRow {
  id: string;
  selected: boolean;
  date: string;
  vesselName: string;
  statusText: string;
  tone: DailyVesselPlacement['tone'];
  weatherRating: WeatherRating | null;
}

export const LogisticsAndLoadoutView: React.FC<LogisticsAndLoadoutViewProps> = ({
  state,
  horizon,
  onUpdateCustomTransportTypes,
  onUpdateWeather,
  onUpsertVesselPlacement,
  onDeleteVesselPlacement,
  onBulkImportBoardLogistics,
  onImportCrewMovements,
  onImportEquipmentTransfers,
  onAddEquipmentTransfer,
  onDeleteEquipmentTransfer,
  onUpdateCalloutReadiness,
  onUpdateEquipmentWhereabouts,
  onLinkEquipmentToActivity,
  onAddPobMovement,
  onDeletePobMovement,
  onAddVesselMovement,
  onUpdateVesselMovementStatus,
  onDeleteVesselMovement,
}) => {
  const [section, setSection] = useState<
    'board-logistics' | 'crew-import' | 'equip-import' | 'callouts' | 'pob-marine'
  >('board-logistics');
  const [selectedDay, setSelectedDay] = useState(state.project.asOfDate);
  const [newTransportInput, setNewTransportInput] = useState('');

  const allTransportTypes = useMemo(
    () =>
      mergeUniqueTransportTypes([
        ...getAllVesselTypeOptions(state),
        ...getAllCrewTransportOptions(state),
      ]),
    [state]
  );

  const carrierDropdownOptions = useMemo(
    () =>
      mergeUniqueTransportTypes([
        ...state.vessels.map((v) => v.name),
        ...allTransportTypes,
      ]),
    [state.vessels, allTransportTypes]
  );

  // Add transfer form
  const [trDirection, setTrDirection] = useState<'TO_RIG' | 'FROM_RIG'>('TO_RIG');
  const [trVessel, setTrVessel] = useState(state.vessels[0]?.name || 'Supply Vessel');
  const [trContractor, setTrContractor] = useState('Contractor');
  const [trDesc, setTrDesc] = useState('');

  // Add vessel placement form
  const [vpVesselName, setVpVesselName] = useState(state.vessels[0]?.name || 'Supply Vessel');
  const [vpStatusText, setVpStatusText] = useState(
    `${state.vessels[0]?.name || 'Supply Vessel'} @ ${state.rig.rigName.replace('Rig ', '')}`
  );
  const [vpTone, setVpTone] = useState<DailyVesselPlacement['tone']>('yellow');

  // Bulk Excel / Clipboard Import state for Vessels & Weather
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkSourceMode, setBulkSourceMode] = useState<'clipboard' | 'excel'>('clipboard');
  const [bulkDrafts, setBulkDrafts] = useState<ParsedLogisticsRow[]>([]);
  const [bulkMode, setBulkMode] = useState<'append' | 'replace-dates'>('append');
  const [bulkBanner, setBulkBanner] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const windowDates = useMemo(
    () => getDateRangeISO(state.project.asOfDate, horizon),
    [state.project.asOfDate, horizon]
  );

  const processBulkRows = (headers: string[], rows: Record<string, unknown>[]) => {
    setBulkError(null);
    setBulkBanner(null);
    const colDate = findMatchingColumn(headers, ['Date', 'Day', 'Op Date']);
    const colVessel = findMatchingColumn(headers, ['Vessel', 'Vessel Name', 'Boat']);
    const colStatus = findMatchingColumn(headers, ['Status', 'Placement', 'Status Text', 'Location']);
    const colTone = findMatchingColumn(headers, ['Tone', 'Color', 'Highlight']);
    const colWeather = findMatchingColumn(headers, ['Weather', 'Weather Rating', 'Sea State']);

    const mapped: ParsedLogisticsRow[] = rows
      .map((r, idx) => {
        const date = normalizeExcelDate(colDate ? r[colDate] : '', state.project.asOfDate);
        const vesselName = colVessel ? String(r[colVessel] ?? '').trim() : '';
        const statusText = colStatus ? String(r[colStatus] ?? '').trim() : '';
        const rawTone = colTone ? String(r[colTone] ?? '').trim() : '';
        const rawWeather = colWeather ? String(r[colWeather] ?? '').trim() : '';
        const weatherRating = parseWeatherRating(rawWeather);

        if (!vesselName && !statusText && !weatherRating) return null;

        const finalStatus = statusText || (vesselName ? `${vesselName} @ ${state.rig.rigName}` : '');
        return {
          id: `log-imp-${idx}-${Date.now().toString(36)}`,
          selected: true,
          date,
          vesselName: vesselName || finalStatus.split(/[@>]/)[0].trim() || 'Vessel',
          statusText: finalStatus,
          tone: parseVesselTone(rawTone || finalStatus),
          weatherRating,
        };
      })
      .filter((x): x is ParsedLogisticsRow => x !== null);

    if (mapped.length === 0) {
      setBulkError('No vessel placement or weather rows detected. Check column names (Date, Vessel, Status, Weather).');
    }
    setBulkDrafts(mapped);
  };

  const handleBulkExcelUpload = async (file: File) => {
    try {
      const parsed = await parseExcelWorkbook(file);
      const first = parsed.sheetNames[0];
      if (!first) {
        setBulkError('No worksheets found in Excel file.');
        return;
      }
      processBulkRows(parsed.sheets[first].headers, parsed.sheets[first].rows);
    } catch {
      setBulkError('Failed to read Excel file.');
    }
  };

  const handleDownloadLogisticsSample = () => {
    const asOf = state.project.asOfDate;
    const sample = [
      {
        Date: asOf,
        Vessel: 'Supply Vessel Bravo',
        Status: 'Supply Vessel Bravo @ Sample Supply Base (loadout)',
        Tone: 'yellow',
        Weather: 'Marginal-Bad',
      },
      {
        Date: addDaysISO(asOf, 1),
        Vessel: 'Supply Vessel Bravo',
        Status: 'Supply Vessel Bravo >> Rig',
        Tone: 'yellow',
        Weather: 'Marginal',
      },
      {
        Date: addDaysISO(asOf, 2),
        Vessel: 'Supply Vessel Echo',
        Status: 'Supply Vessel Echo @ Rig',
        Tone: 'green',
        Weather: 'Good',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Vessels_Weather');
    XLSX.writeFile(wb, `Board_Vessels_Weather_Template_${asOf}.xlsx`);
  };

  const handleConfirmBulkLogistics = () => {
    if (!onBulkImportBoardLogistics) return;
    const chosen = bulkDrafts.filter((d) => d.selected);
    if (chosen.length === 0) return;

    const weatherMap = new Map<string, WeatherRating>();
    const placements: DailyVesselPlacement[] = [];

    chosen.forEach((row, idx) => {
      if (row.weatherRating) {
        weatherMap.set(row.date, row.weatherRating);
      }
      if (row.statusText.trim()) {
        placements.push({
          id: `dvp-imp-${Date.now().toString(36)}-${idx}`,
          date: row.date,
          vesselName: row.vesselName,
          statusText: row.statusText.trim(),
          tone: row.tone,
        });
      }
    });

    const weatherUpdates = Array.from(weatherMap.entries()).map(([date, rating]) => ({
      date,
      rating,
    }));

    onBulkImportBoardLogistics(weatherUpdates, placements, bulkMode);
    setBulkBanner(
      `Imported ${placements.length} vessel placements and ${weatherUpdates.length} weather ratings onto the Lookahead Board.`
    );
    setBulkDrafts([]);
  };

  const weatherMap = useMemo(
    () => new Map(state.dailyWeather.map((w) => [w.date, w.rating])),
    [state.dailyWeather]
  );

  const dayTransfers = state.equipmentTransfers.filter((t) => t.date === selectedDay);
  const dayVessels = state.dailyVesselPlacements.filter((v) => v.date === selectedDay);

  return (
    <div className="space-y-5">
      {/* Sub-Section Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] px-4 py-2.5">
        <div className="inline-flex flex-wrap items-center rounded border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900 text-xs">
          <button
            type="button"
            onClick={() => setSection('board-logistics')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-semibold whitespace-nowrap cursor-pointer ${
              section === 'board-logistics'
                ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <CloudRain className="w-3.5 h-3.5" />
            Board Logistics
          </button>
          <button
            type="button"
            onClick={() => setSection('crew-import')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-semibold whitespace-nowrap cursor-pointer ${
              section === 'crew-import'
                ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Crew Import
          </button>
          <button
            type="button"
            onClick={() => setSection('equip-import')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-semibold whitespace-nowrap cursor-pointer ${
              section === 'equip-import'
                ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Equipment Import
          </button>
          <button
            type="button"
            onClick={() => setSection('callouts')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-semibold whitespace-nowrap cursor-pointer ${
              section === 'callouts'
                ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <PackageCheck className="w-3.5 h-3.5" />
            Call-Out Loadout
          </button>
          <button
            type="button"
            onClick={() => setSection('pob-marine')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-semibold whitespace-nowrap cursor-pointer ${
              section === 'pob-marine'
                ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Ship className="w-3.5 h-3.5" />
            POB &amp; Marine
          </button>
        </div>
        {onBulkImportBoardLogistics && section === 'board-logistics' && (
          <button
            type="button"
            onClick={() => setShowBulkImport((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded border border-emerald-600/50 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 px-3 py-1.5 text-xs font-semibold hover:bg-emerald-600/20 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {showBulkImport ? 'Hide Excel / Clipboard Import' : 'Import Vessels & Weather (Excel / Clipboard)'}
          </button>
        )}
      </div>

      {section === 'board-logistics' && (
        <div className="space-y-4">
          {showBulkImport && onBulkImportBoardLogistics && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Bulk Import Daily Vessels &amp; Weather (Excel or Clipboard)
                  </h3>
                  <p className="text-slate-500 dark:text-slate-400">
                    Paste rows or upload a spreadsheet with columns: Date | Vessel | Status | Tone | Weather.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadLogisticsSample}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 font-semibold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Sample Excel (.xlsx)
                </button>
              </div>

              <div className="inline-flex items-center rounded border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setBulkSourceMode('clipboard')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-semibold cursor-pointer ${
                    bulkSourceMode === 'clipboard'
                      ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  Paste from Clipboard
                </button>
                <button
                  type="button"
                  onClick={() => setBulkSourceMode('excel')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-semibold cursor-pointer ${
                    bulkSourceMode === 'excel'
                      ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Upload Excel (.xlsx / .csv)
                </button>
              </div>

              {bulkSourceMode === 'clipboard' ? (
                <SpreadsheetPasteBox
                  formatHint="Columns: Date | Vessel | Status | Tone (cyan/yellow/green) | Weather (Good/Marginal/Bad)"
                  onParsed={({ headers, rows }) => processBulkRows(headers, rows)}
                />
              ) : (
                <label className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 p-5 text-center cursor-pointer hover:border-amber-500">
                  <FileSpreadsheet className="w-7 h-7 text-amber-500 mb-1.5" />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Click to upload Vessels &amp; Weather Excel (.xlsx / .xls / .csv)
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleBulkExcelUpload(f);
                    }}
                  />
                </label>
              )}

              {bulkError && (
                <div className="rounded border border-rose-300 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-rose-700 dark:text-rose-300">
                  {bulkError}
                </div>
              )}

              {bulkBanner && (
                <div className="flex items-center gap-2 rounded border border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 font-medium text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {bulkBanner}
                </div>
              )}

              {bulkDrafts.length > 0 && (
                <div className="rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 dark:bg-[#0E1520] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">
                      Preview ({bulkDrafts.filter((d) => d.selected).length} rows)
                    </span>
                    <div className="flex items-center gap-2">
                      <select
                        value={bulkMode}
                        onChange={(e) => setBulkMode(e.target.value as 'append' | 'replace-dates')}
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                      >
                        <option value="append">Append Vessels &amp; Update Weather</option>
                        <option value="replace-dates">Replace Vessels on Matching Dates</option>
                      </select>
                      <button
                        type="button"
                        onClick={handleConfirmBulkLogistics}
                        className="inline-flex items-center gap-1 rounded bg-amber-500 px-3 py-1 font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Import to Lookahead Board
                      </button>
                    </div>
                  </div>
                  <div className="max-h-52 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100 dark:bg-slate-900 text-[11px] text-slate-500">
                          <th className="py-1.5 px-2 w-8">Use</th>
                          <th className="py-1.5 px-2 w-28">Date</th>
                          <th className="py-1.5 px-2 w-32">Vessel</th>
                          <th className="py-1.5 px-2">Board Status Text</th>
                          <th className="py-1.5 px-2 w-24">Tone</th>
                          <th className="py-1.5 px-2 w-28">Weather</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {bulkDrafts.map((row, idx) => (
                          <tr key={row.id}>
                            <td className="py-1 px-2">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                onChange={(e) => {
                                  const next = [...bulkDrafts];
                                  next[idx] = { ...row, selected: e.target.checked };
                                  setBulkDrafts(next);
                                }}
                              />
                            </td>
                            <td className="py-1 px-2 font-mono">{row.date}</td>
                            <td className="py-1 px-2 font-medium">{row.vesselName}</td>
                            <td className="py-1 px-2">{row.statusText}</td>
                            <td className="py-1 px-2">{row.tone}</td>
                            <td className="py-1 px-2">{row.weatherRating || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Transportation Types Manager */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  Transportation &amp; Carrier Types
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Define custom transport modes or craft (e.g. AHTS, Chopper, Barge, LCT, Workboat) to populate logistics, crew change &amp; vessel dropdowns.
                </p>
              </div>
              {onUpdateCustomTransportTypes && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newTransportInput}
                    onChange={(e) => setNewTransportInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const trimmed = newTransportInput.trim();
                        if (!trimmed) return;
                        onUpdateCustomTransportTypes(
                          mergeUniqueTransportTypes([
                            ...(state.project.customTransportTypes || []),
                            trimmed,
                          ])
                        );
                        setNewTransportInput('');
                      }
                    }}
                    placeholder="Add transport type (e.g. Barge, LCT)"
                    className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-xs"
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
                    className="inline-flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add Type
                  </button>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allTransportTypes.map((t) => {
                const isCustom = (state.project.customTransportTypes || []).some(
                  (c) => c.toLowerCase() === t.toLowerCase()
                );
                return (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                  >
                    {t}
                    {isCustom && onUpdateCustomTransportTypes && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCustomTransportTypes(
                            (state.project.customTransportTypes || []).filter(
                              (c) => c.toLowerCase() !== t.toLowerCase()
                            )
                          )
                        }
                        className="text-slate-400 hover:text-rose-500 cursor-pointer"
                        title={`Remove ${t}`}
                      >
                        ×
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          </div>

          {/* Date Picker Strip */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3.5">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              Select Lookahead Day to Update Weather, Vessels &amp; Equipment To/From Rig:
            </div>
            <div className="flex items-center gap-1 overflow-x-auto pb-1">
              {windowDates.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSelectedDay(d)}
                  className={`px-2.5 py-1 rounded text-xs font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer border ${
                    d === selectedDay
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500 font-semibold'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {formatShortDate(d)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
            {/* Weather Card */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-4 space-y-3">
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                Weather Rating ({formatShortDate(selectedDay)})
              </h3>
              <select
                value={weatherMap.get(selectedDay) || 'Marginal'}
                onChange={(e) => onUpdateWeather(selectedDay, e.target.value as WeatherRating)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-semibold"
              >
                <option value="Good">Good</option>
                <option value="Marginal-Good">Marginal-Good</option>
                <option value="Marginal">Marginal</option>
                <option value="Marginal-Bad">Marginal-Bad</option>
                <option value="Bad">Bad</option>
              </select>
              <p className="text-slate-500 dark:text-slate-400">
                Updates the color-coded Weather band on the Lookahead Board & PDF.
              </p>
            </div>

            {/* Equipment To / From Rig */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-4 space-y-3">
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                Equipment To / From Rig ({formatShortDate(selectedDay)})
              </h3>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {dayTransfers.length === 0 ? (
                  <p className="text-slate-400">No equipment transfers on this day.</p>
                ) : (
                  dayTransfers.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 p-2"
                    >
                      <div>
                        <span className="font-bold text-amber-600 dark:text-amber-400">
                          {t.direction === 'TO_RIG' ? 'TO RIG' : 'FROM RIG'}
                        </span>{' '}
                        · <strong>{t.vesselName}</strong>
                        <div className="text-slate-600 dark:text-slate-300">
                          {t.packageDescription}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteEquipmentTransfer(t.id)}
                        className="text-rose-500 hover:text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={trDirection}
                    onChange={(e) => setTrDirection(e.target.value as 'TO_RIG' | 'FROM_RIG')}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5"
                  >
                    <option value="TO_RIG">EQUIPMENT TO RIG</option>
                    <option value="FROM_RIG">EQUIPMENT FROM RIG</option>
                  </select>
                  <select
                    value={carrierDropdownOptions.includes(trVessel) ? trVessel : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        setTrVessel(e.target.value);
                      }
                    }}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5"
                  >
                    {carrierDropdownOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                    {!carrierDropdownOptions.includes(trVessel) && (
                      <option value="__custom__">{trVessel || 'Custom Carrier'}</option>
                    )}
                  </select>
                </div>
                <input
                  type="text"
                  list="logistics-vessels-list"
                  value={trVessel}
                  onChange={(e) => setTrVessel(e.target.value)}
                  placeholder="Or type specific vessel / flight / transport name"
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5"
                />
                <datalist id="logistics-vessels-list">
                  {carrierDropdownOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
                <input
                  type="text"
                  value={trContractor}
                  onChange={(e) => setTrContractor(e.target.value)}
                  placeholder="Contractor (e.g., Beta Completions / Delta Testing)"
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={trDesc}
                    onChange={(e) => setTrDesc(e.target.value)}
                    placeholder="Package / Backload Description"
                    className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!trDesc.trim()) return;
                      onAddEquipmentTransfer({
                        date: selectedDay,
                        direction: trDirection,
                        vesselName: trVessel,
                        contractorName: trContractor,
                        packageDescription: trDesc.trim(),
                        quantity: 1,
                        unit: 'Package',
                        leadTimeDays: 1,
                        whereabouts: trDirection === 'FROM_RIG' ? 'On Rig Deck' : 'Onboard Vessel',
                        readinessStatus: 'Called Out',
                        bannerTone:
                          trVessel.toLowerCase().includes('aurora') ||
                          trVessel.toLowerCase().includes('floatel')
                            ? 'blue'
                            : 'green',
                      });
                      setTrDesc('');
                    }}
                    className="inline-flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1.5 font-bold text-slate-950 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>
              </div>
            </div>

            {/* Daily Vessels Placement */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-4 space-y-3">
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Ship className="w-4 h-4 text-amber-500" />
                Vessels Band ({formatShortDate(selectedDay)})
              </h3>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {dayVessels.length === 0 ? (
                  <p className="text-slate-400">No vessel placements set for this day.</p>
                ) : (
                  dayVessels.map((vp) => (
                    <div
                      key={vp.id}
                      className="flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 px-2.5 py-1.5"
                    >
                      <span className="font-medium">{vp.statusText}</span>
                      <button
                        type="button"
                        onClick={() => onDeleteVesselPlacement(vp.id)}
                        className="text-rose-500 hover:text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={carrierDropdownOptions.includes(vpVesselName) ? vpVesselName : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        const val = e.target.value;
                        setVpVesselName(val);
                        setVpStatusText(`${val} @ ${state.rig.rigName.replace('Rig ', '')}`);
                      }
                    }}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5"
                  >
                    {carrierDropdownOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                    {!carrierDropdownOptions.includes(vpVesselName) && (
                      <option value="__custom__">{vpVesselName || 'Custom Carrier'}</option>
                    )}
                  </select>
                  <select
                    value={vpTone}
                    onChange={(e) => setVpTone(e.target.value as DailyVesselPlacement['tone'])}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5"
                  >
                    <option value="cyan">Cyan (Floatel / Standby)</option>
                    <option value="yellow">Light Green/Yellow (Transit/Ops)</option>
                    <option value="green">Green (On Location)</option>
                  </select>
                </div>
                <input
                  type="text"
                  list="logistics-vessels-list"
                  value={vpVesselName}
                  onChange={(e) => {
                    setVpVesselName(e.target.value);
                    setVpStatusText(`${e.target.value} @ ${state.rig.rigName.replace('Rig ', '')}`);
                  }}
                  placeholder="Or type specific vessel / transport name"
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={vpStatusText}
                    onChange={(e) => setVpStatusText(e.target.value)}
                    placeholder="e.g., Supply Vessel Bravo >> Rig Alpha-01"
                    className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!vpStatusText.trim()) return;
                      onUpsertVesselPlacement({
                        id: `dvp-${Date.now().toString(36)}`,
                        date: selectedDay,
                        vesselName: vpVesselName,
                        statusText: vpStatusText.trim(),
                        tone: vpTone,
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1.5 font-bold text-slate-950 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {section === 'crew-import' && (
        <CrewImportTab
          state={state}
          onImportCrewMovements={onImportCrewMovements}
        />
      )}

      {section === 'equip-import' && (
        <EquipmentImportTab
          state={state}
          onImportEquipmentTransfers={onImportEquipmentTransfers}
        />
      )}

      {section === 'callouts' && (
        <EquipmentLoadoutView
          state={state}
          horizon={horizon}
          onUpdateCalloutReadiness={onUpdateCalloutReadiness}
          onUpdateEquipmentWhereabouts={onUpdateEquipmentWhereabouts}
          onLinkEquipmentToActivity={onLinkEquipmentToActivity}
        />
      )}

      {section === 'pob-marine' && (
        <PobMarineView
          state={state}
          horizon={horizon}
          onUpdateCustomTransportTypes={onUpdateCustomTransportTypes}
          onAddPobMovement={onAddPobMovement}
          onDeletePobMovement={onDeletePobMovement}
          onAddVesselMovement={onAddVesselMovement}
          onUpdateVesselMovementStatus={onUpdateVesselMovementStatus}
          onDeleteVesselMovement={onDeleteVesselMovement}
          onUpdateEquipmentWhereabouts={onUpdateEquipmentWhereabouts}
        />
      )}
    </div>
  );
};
