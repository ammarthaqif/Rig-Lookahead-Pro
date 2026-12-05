import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import {
  CampaignState,
  CrewGroupTone,
  PobMovement,
  TransportMode,
} from '../types/operations';
import {
  findMatchingColumn,
  normalizeExcelDate,
  parseExcelWorkbook,
} from '../utils/excelImportUtils';
import { addDaysISO, formatShortDate } from '../utils/dateUtils';
import {
  getAllCrewTransportOptions,
  inferCrewRouteGroupAndTone,
  mergeUniqueTransportTypes,
} from '../utils/transportTypes';
import { SpreadsheetPasteBox } from './SpreadsheetPasteBox';

interface CrewImportTabProps {
  state: CampaignState;
  onImportCrewMovements: (entries: PobMovement[], mode: 'append' | 'replace-dates') => void;
}

interface ParsedCrewDraft {
  id: string;
  selected: boolean;
  date: string;
  transportMode: TransportMode;
  routeGroup: string;
  groupTone: CrewGroupTone;
  contractorName: string;
  roleDiscipline: string;
  mobCount: number;
  demobCount: number;
  flightOrVesselRef: string;
}

function inferGroupTone(routeGroup: string, mode: TransportMode): CrewGroupTone {
  return inferCrewRouteGroupAndTone(mode, routeGroup).groupTone;
}

function inferTransportMode(
  rawMode: string,
  routeGroup: string,
  knownModes: string[]
): TransportMode {
  const trimmedRaw = rawMode.trim();
  if (trimmedRaw) {
    const matchedKnown = knownModes.find(
      (k) => k.toLowerCase() === trimmedRaw.toLowerCase()
    );
    if (matchedKnown) return matchedKnown;
    const low = trimmedRaw.toLowerCase();
    if (low.includes('chop') || low.includes('heli')) return 'Chopper';
    if (low === 'fcb' || low.includes('crew boat')) return 'FCB';
    return trimmedRaw;
  }

  const lowRoute = routeGroup.toLowerCase();
  const routeMatched = knownModes.find((k) =>
    lowRoute.includes(k.toLowerCase())
  );
  if (routeMatched) return routeMatched;
  if (lowRoute.includes('chop') || lowRoute.includes('heli')) return 'Chopper';
  if (lowRoute.includes('fcb') || lowRoute.includes('terminal-a') || lowRoute.includes('crew boat')) {
    return 'FCB';
  }
  return 'Vessel/Other';
}

export const CrewImportTab: React.FC<CrewImportTabProps> = ({
  state,
  onImportCrewMovements,
}) => {
  const [sourceMode, setSourceMode] = useState<'excel' | 'clipboard'>('excel');
  const [fileName, setFileName] = useState<string>('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [rawSheets, setRawSheets] = useState<
    Record<string, { headers: string[]; rows: Record<string, unknown>[] }>
  >({});

  // Column mapping state
  const [colDate, setColDate] = useState('');
  const [colMode, setColMode] = useState('');
  const [colRoute, setColRoute] = useState('');
  const [colCompany, setColCompany] = useState('');
  const [colRole, setColRole] = useState('');
  const [colOn, setColOn] = useState('');
  const [colOff, setColOff] = useState('');
  const [colRef, setColRef] = useState('');

  const [drafts, setDrafts] = useState<ParsedCrewDraft[]>([]);
  const [importMode, setImportMode] = useState<'append' | 'replace-dates'>('append');
  const [importBanner, setImportBanner] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const buildDraftsFromMapping = (
    rows: Record<string, unknown>[],
    mapping: {
      date: string;
      mode: string;
      route: string;
      company: string;
      role: string;
      on: string;
      off: string;
      ref: string;
    }
  ) => {
    const knownModes = getAllCrewTransportOptions(state);
    const mapped: ParsedCrewDraft[] = rows
      .map((r, idx) => {
        const date = normalizeExcelDate(mapping.date ? r[mapping.date] : '', state.project.asOfDate);
        const rawMode = mapping.mode ? String(r[mapping.mode] ?? '').trim() : '';
        const routeGroupRaw = mapping.route ? String(r[mapping.route] ?? '').trim() : '';
        const transportMode = inferTransportMode(rawMode, routeGroupRaw, knownModes);
        const routeGroup =
          routeGroupRaw || inferCrewRouteGroupAndTone(transportMode).routeGroup;
        const company = mapping.company ? String(r[mapping.company] ?? '').trim() : '';
        const role = mapping.role ? String(r[mapping.role] ?? '').trim() : '';
        const roleDiscipline =
          company && role && !role.toLowerCase().includes(company.toLowerCase())
            ? `${company} - ${role}`
            : role || company || 'Rig Crew';
        const mobCount = Math.max(0, parseInt(String(mapping.on ? r[mapping.on] : 0), 10) || 0);
        const demobCount = Math.max(0, parseInt(String(mapping.off ? r[mapping.off] : 0), 10) || 0);
        const flightOrVesselRef = mapping.ref ? String(r[mapping.ref] ?? '').trim() : transportMode;

        return {
          id: `crew-imp-${idx}-${Date.now().toString(36)}`,
          selected: mobCount > 0 || demobCount > 0 || Boolean(role || company),
          date,
          transportMode,
          routeGroup,
          groupTone: inferGroupTone(routeGroup, transportMode),
          contractorName: company || 'Contractor',
          roleDiscipline,
          mobCount,
          demobCount,
          flightOrVesselRef,
        };
      })
      .filter((d) => d.mobCount > 0 || d.demobCount > 0 || d.roleDiscipline !== 'Rig Crew');

    setDrafts(mapped);
  };

  const applySheet = (
    name: string,
    sheetsMap: Record<string, { headers: string[]; rows: Record<string, unknown>[] }>
  ) => {
    setSelectedSheet(name);
    const sheet = sheetsMap[name];
    if (!sheet) return;
    const h = sheet.headers;
    const m = {
      date: findMatchingColumn(h, ['Date', 'Crew Change Date', 'Op Date']),
      mode: findMatchingColumn(h, ['Transport Mode', 'Mode', 'Transport']),
      route: findMatchingColumn(h, ['Route Group', 'Route', 'Hub', 'Helibase / Jetty', 'Via']),
      company: findMatchingColumn(h, ['Company', 'Contractor', 'Employer']),
      role: findMatchingColumn(h, ['Crew / Role / Pax', 'Crew Role', 'Role', 'Passenger', 'Name', 'Crewchange']),
      on: findMatchingColumn(h, ['ON', 'Mob', 'In', 'Sign On']),
      off: findMatchingColumn(h, ['OFF', 'Demob', 'Out', 'Sign Off']),
      ref: findMatchingColumn(h, ['Flight / Vessel Ref', 'Flight', 'Vessel', 'Ref']),
    };
    setColDate(m.date);
    setColMode(m.mode);
    setColRoute(m.route);
    setColCompany(m.company);
    setColRole(m.role);
    setColOn(m.on);
    setColOff(m.off);
    setColRef(m.ref);
    buildDraftsFromMapping(sheet.rows, m);
  };

  const handleFileUpload = async (file: File) => {
    setParseError(null);
    setImportBanner(null);
    try {
      const parsed = await parseExcelWorkbook(file);
      if (parsed.sheetNames.length === 0) {
        setParseError('No worksheets found in uploaded Excel file.');
        return;
      }
      setFileName(file.name);
      setSheetNames(parsed.sheetNames);
      setRawSheets(parsed.sheets);
      applySheet(parsed.sheetNames[0], parsed.sheets);
    } catch {
      setParseError('Failed to read Excel file. Please upload a valid .xlsx, .xls, or .csv file.');
    }
  };

  const handleClipboardParsed = (parsed: {
    headers: string[];
    rows: Record<string, unknown>[];
  }) => {
    setParseError(null);
    setImportBanner(null);
    const sheets = { 'Clipboard Paste': parsed };
    setFileName('Clipboard Paste');
    setSheetNames(['Clipboard Paste']);
    setRawSheets(sheets);
    applySheet('Clipboard Paste', sheets);
  };

  const handleDownloadSampleTemplate = () => {
    const asOf = state.project.asOfDate;
    const sampleRows = [
      {
        Date: asOf,
        'Transport Mode': 'FCB',
        'Route Group': 'FCB via Terminal-A',
        Company: 'Sample Operator',
        'Crew / Role / Pax': 'Marine Captains',
        ON: 2,
        OFF: 0,
        'Flight / Vessel Ref': 'FCB Vessel-1',
      },
      {
        Date: asOf,
        'Transport Mode': 'FCB',
        'Route Group': 'FCB via Terminal-A',
        Company: 'Beta Completions',
        'Crew / Role / Pax': 'Completions Crew',
        ON: 0,
        OFF: 4,
        'Flight / Vessel Ref': 'FCB Vessel-1',
      },
      {
        Date: addDaysISO(asOf, 3),
        'Transport Mode': 'Chopper',
        'Route Group': 'Chopper via Harbor Helibase',
        Company: 'Alpha Drilling',
        'Crew / Role / Pax': 'Drilling Crew + Deck Crew',
        ON: 5,
        OFF: 5,
        'Flight / Vessel Ref': 'HELI-01',
      },
      {
        Date: addDaysISO(asOf, 3),
        'Transport Mode': 'Chopper',
        'Route Group': 'Chopper via Harbor Helibase',
        Company: 'Omega Catering',
        'Crew / Role / Pax': 'Catering Crew',
        ON: 4,
        OFF: 4,
        'Flight / Vessel Ref': 'HELI-01',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'RadioOp_CrewManifest');
    XLSX.writeFile(wb, `RadioOp_Crew_Manifest_Template_${asOf}.xlsx`);
  };

  const handleConfirmImport = () => {
    const chosen = drafts.filter((d) => d.selected);
    if (chosen.length === 0) return;

    const contractorLookup = new Map(
      state.contractors.map((c) => [c.name.toLowerCase(), c.id])
    );

    const newEntries: PobMovement[] = chosen.map((d, i) => {
      const matchedId =
        Array.from(contractorLookup.entries()).find(([name]) =>
          name.includes(d.contractorName.toLowerCase()) ||
          d.contractorName.toLowerCase().includes(name.split(' ')[0])
        )?.[1] ||
        state.contractors[0]?.id ||
        'c-aoe';

      return {
        id: `pob-xls-${Date.now().toString(36)}-${i}`,
        date: d.date,
        contractorId: matchedId,
        contractorName: d.contractorName,
        roleDiscipline: d.roleDiscipline,
        mobCount: d.mobCount,
        demobCount: d.demobCount,
        transportMode: d.transportMode,
        routeGroup: d.routeGroup,
        groupTone: d.groupTone,
        flightOrVesselRef: d.flightOrVesselRef || d.transportMode,
        notes: `Imported from Radio Op Excel (${fileName || 'manifest'})`,
      };
    });

    onImportCrewMovements(newEntries, importMode);
    setImportBanner(
      `Imported ${newEntries.length} crew movement rows (${newEntries.reduce((s, e) => s + e.mobCount, 0)} ON / ${newEntries.reduce((s, e) => s + e.demobCount, 0)} OFF) into the Lookahead Board.`
    );
  };

  const currentHeaders = selectedSheet ? rawSheets[selectedSheet]?.headers || [] : [];
  const transportModeOptions = mergeUniqueTransportTypes([
    ...getAllCrewTransportOptions(state),
    ...drafts.map((d) => d.transportMode),
  ]);

  return (
    <div className="space-y-5">
      {/* Header & Upload Dropzone */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-500" />
              Crew Manifest Import (From Radio Operator Excel)
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Upload `.xlsx`, `.xls`, or `.csv` crew change lists received from the Radio Operator. Mapped ON / OFF rows automatically populate the Lookahead Board&apos;s CREWCHANGE section and recalculate daily POB.
            </p>
          </div>

          <button
            type="button"
            onClick={handleDownloadSampleTemplate}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Sample Radio Op Excel (.xlsx)
          </button>
        </div>

        <div className="mt-4 inline-flex items-center rounded border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900 text-xs">
          <button
            type="button"
            onClick={() => setSourceMode('excel')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-semibold cursor-pointer ${
              sourceMode === 'excel'
                ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Upload Excel File
          </button>
          <button
            type="button"
            onClick={() => setSourceMode('clipboard')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-semibold cursor-pointer ${
              sourceMode === 'clipboard'
                ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Paste from Excel / Clipboard
          </button>
        </div>

        {sourceMode === 'excel' ? (
          <label className="mt-3 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 p-6 text-center cursor-pointer hover:border-amber-500 transition-colors">
            <FileSpreadsheet className="w-8 h-8 text-amber-500 mb-2" />
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {fileName && fileName !== 'Clipboard Paste'
                ? `Loaded: ${fileName}`
                : 'Click to upload Radio Operator Crew Excel (.xlsx / .xls / .csv)'}
            </span>
            <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              100% client-side offline parsing — works without internet connectivity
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
        ) : (
          <div className="mt-3">
            <SpreadsheetPasteBox
              formatHint="Recommended columns: Date | Transport Mode | Route Group | Company | Crew / Role / Pax | ON | OFF | Flight / Vessel Ref"
              onParsed={handleClipboardParsed}
            />
          </div>
        )}

        {parseError && (
          <div className="mt-3 rounded border border-rose-300 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {parseError}
          </div>
        )}

        {importBanner && (
          <div className="mt-3 flex items-center gap-2 rounded border border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {importBanner}
          </div>
        )}
      </div>

      {/* Column Mapper (shown once Excel file is loaded) */}
      {sheetNames.length > 0 && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">Worksheet:</span>
              <select
                value={selectedSheet}
                onChange={(e) => applySheet(e.target.value, rawSheets)}
                className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-xs font-medium"
              >
                {sheetNames.map((sn) => (
                  <option key={sn} value={sn}>
                    {sn}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() =>
                buildDraftsFromMapping(rawSheets[selectedSheet]?.rows || [], {
                  date: colDate,
                  mode: colMode,
                  route: colRoute,
                  company: colCompany,
                  role: colRole,
                  on: colOn,
                  off: colOff,
                  ref: colRef,
                })
              }
              className="rounded border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Re-apply Column Mapping
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            {[
              { label: 'Date Column', val: colDate, set: setColDate },
              { label: 'Mode (Chopper/FCB)', val: colMode, set: setColMode },
              { label: 'Route / Helibase / Jetty', val: colRoute, set: setColRoute },
              { label: 'Company / Contractor', val: colCompany, set: setColCompany },
              { label: 'Crew Role / Name', val: colRole, set: setColRole },
              { label: 'ON Count (Mob)', val: colOn, set: setColOn },
              { label: 'OFF Count (Demob)', val: colOff, set: setColOff },
              { label: 'Flight / Vessel Ref', val: colRef, set: setColRef },
            ].map((field) => (
              <div key={field.label}>
                <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {field.label}
                </label>
                <select
                  value={field.val}
                  onChange={(e) => field.set(e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5"
                >
                  <option value="">-- Not Mapped --</option>
                  {currentHeaders.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Preview & Confirm Table */}
      {drafts.length > 0 && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <strong className="text-slate-900 dark:text-slate-100">
                Preview Parsed Crew Manifest ({drafts.filter((d) => d.selected).length} selected)
              </strong>
              <span className="ml-2 text-slate-500 font-mono tabular-nums">
                Total ON: +{drafts.filter((d) => d.selected).reduce((s, d) => s + d.mobCount, 0)} · Total OFF: -
                {drafts.filter((d) => d.selected).reduce((s, d) => s + d.demobCount, 0)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as 'append' | 'replace-dates')}
                className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5"
              >
                <option value="append">Append to Existing Crew Change</option>
                <option value="replace-dates">Replace Crew Change on Matching Dates</option>
              </select>

              <button
                type="button"
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Import to Lookahead Board
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1520] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2 px-3 w-10">Use</th>
                  <th className="py-2 px-3 w-32">Date</th>
                  <th className="py-2 px-3 w-28">Mode</th>
                  <th className="py-2 px-3 w-48">Route Group</th>
                  <th className="py-2 px-3">Crew / Role / Pax</th>
                  <th className="py-2 px-3 w-20 text-right">ON</th>
                  <th className="py-2 px-3 w-20 text-right">OFF</th>
                  <th className="py-2 px-3 w-12 text-right">Del</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {drafts.map((row, idx) => (
                  <tr key={row.id}>
                    <td className="py-2 px-3">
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
                    <td className="py-2 px-3 font-mono tabular-nums">
                      <input
                        type="date"
                        value={row.date}
                        onChange={(e) => {
                          const next = [...drafts];
                          next[idx] = { ...row, date: e.target.value };
                          setDrafts(next);
                        }}
                        className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-0.5 text-xs"
                      />
                      <div className="text-[10px] text-slate-400">{formatShortDate(row.date)}</div>
                    </td>
                    <td className="py-2 px-3">
                      <select
                        value={row.transportMode}
                        onChange={(e) => {
                          const next = [...drafts];
                          const mode = e.target.value as TransportMode;
                          next[idx] = {
                            ...row,
                            transportMode: mode,
                            groupTone: inferGroupTone(row.routeGroup, mode),
                          };
                          setDrafts(next);
                        }}
                        className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-1.5 py-1"
                      >
                        {transportModeOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={row.routeGroup}
                        onChange={(e) => {
                          const next = [...drafts];
                          next[idx] = {
                            ...row,
                            routeGroup: e.target.value,
                            groupTone: inferGroupTone(e.target.value, row.transportMode),
                          };
                          setDrafts(next);
                        }}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={row.roleDiscipline}
                        onChange={(e) => {
                          const next = [...drafts];
                          next[idx] = { ...row, roleDiscipline: e.target.value };
                          setDrafts(next);
                        }}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1"
                      />
                    </td>
                    <td className="py-2 px-3 text-right">
                      <input
                        type="number"
                        min="0"
                        value={row.mobCount}
                        onChange={(e) => {
                          const next = [...drafts];
                          next[idx] = { ...row, mobCount: parseInt(e.target.value, 10) || 0 };
                          setDrafts(next);
                        }}
                        className="w-16 text-right font-mono rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-0.5"
                      />
                    </td>
                    <td className="py-2 px-3 text-right">
                      <input
                        type="number"
                        min="0"
                        value={row.demobCount}
                        onChange={(e) => {
                          const next = [...drafts];
                          next[idx] = { ...row, demobCount: parseInt(e.target.value, 10) || 0 };
                          setDrafts(next);
                        }}
                        className="w-16 text-right font-mono rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-0.5"
                      />
                    </td>
                    <td className="py-2 px-3 text-right">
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
  );
};
