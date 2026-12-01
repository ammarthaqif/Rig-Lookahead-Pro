import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Package,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CampaignState,
  EquipmentItem,
  EquipmentPackageTransfer,
  EquipmentWhereabouts,
  LoadoutReadinessStatus,
} from '../types/operations';
import {
  findMatchingColumn,
  normalizeExcelDate,
  parseExcelWorkbook,
} from '../utils/excelImportUtils';
import { addDaysISO, formatShortDate } from '../utils/dateUtils';
import { SpreadsheetPasteBox } from './SpreadsheetPasteBox';

interface EquipmentImportTabProps {
  state: CampaignState;
  onImportEquipmentTransfers: (
    transfers: EquipmentPackageTransfer[],
    catalogAdditions: EquipmentItem[],
    mode: 'append' | 'replace-dates'
  ) => void;
}

interface ParsedEquipDraft {
  id: string;
  selected: boolean;
  date: string;
  direction: 'TO_RIG' | 'FROM_RIG';
  contractorName: string;
  vesselName: string;
  packageDescription: string;
  quantity: number;
  unit: string;
  leadTimeDays: number;
  whereabouts: EquipmentWhereabouts;
  readinessStatus: LoadoutReadinessStatus;
}

function inferDirection(raw: string): 'TO_RIG' | 'FROM_RIG' {
  const low = raw.toLowerCase();
  if (
    low.includes('from') ||
    low.includes('demob') ||
    low.includes('backload') ||
    low.includes('offload') ||
    low.includes('return')
  ) {
    return 'FROM_RIG';
  }
  return 'TO_RIG';
}

export const EquipmentImportTab: React.FC<EquipmentImportTabProps> = ({
  state,
  onImportEquipmentTransfers,
}) => {
  const [sourceMode, setSourceMode] = useState<'excel' | 'clipboard'>('excel');
  const [fileName, setFileName] = useState('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [rawSheets, setRawSheets] = useState<
    Record<string, { headers: string[]; rows: Record<string, unknown>[] }>
  >({});

  const [colDate, setColDate] = useState('');
  const [colDirection, setColDirection] = useState('');
  const [colContractor, setColContractor] = useState('');
  const [colVessel, setColVessel] = useState('');
  const [colDesc, setColDesc] = useState('');
  const [colQty, setColQty] = useState('');
  const [colUnit, setColUnit] = useState('');
  const [colLead, setColLead] = useState('');

  const [defaultContractor, setDefaultContractor] = useState(
    state.contractors[0]?.name || 'Contractor'
  );
  const [defaultDirection, setDefaultDirection] = useState<'AUTO' | 'TO_RIG' | 'FROM_RIG'>('AUTO');
  const [drafts, setDrafts] = useState<ParsedEquipDraft[]>([]);
  const [importMode, setImportMode] = useState<'append' | 'replace-dates'>('append');
  const [importBanner, setImportBanner] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const buildDrafts = (
    rows: Record<string, unknown>[],
    m: {
      date: string;
      direction: string;
      contractor: string;
      vessel: string;
      desc: string;
      qty: string;
      unit: string;
      lead: string;
    }
  ) => {
    const mapped: ParsedEquipDraft[] = rows
      .map((r, idx) => {
        const desc = m.desc ? String(r[m.desc] ?? '').trim() : '';
        if (!desc) return null;

        const dirRaw = m.direction ? String(r[m.direction] ?? '').trim() : '';
        const direction =
          defaultDirection !== 'AUTO' ? defaultDirection : inferDirection(dirRaw);
        const contractorName =
          (m.contractor ? String(r[m.contractor] ?? '').trim() : '') || defaultContractor;
        const vesselName =
          (m.vessel ? String(r[m.vessel] ?? '').trim() : '') ||
          state.vessels[0]?.name ||
          'Supply Vessel';
        const date = normalizeExcelDate(
          m.date ? r[m.date] : '',
          state.project.asOfDate
        );
        const quantity = Math.max(1, parseInt(String(m.qty ? r[m.qty] : 1), 10) || 1);
        const unit = (m.unit ? String(r[m.unit] ?? '').trim() : '') || 'Package';
        const leadTimeDays = Math.max(0, parseInt(String(m.lead ? r[m.lead] : 2), 10) || 2);

        return {
          id: `eq-imp-${idx}-${Date.now().toString(36)}`,
          selected: true,
          date,
          direction,
          contractorName,
          vesselName,
          packageDescription: desc,
          quantity,
          unit,
          leadTimeDays,
          whereabouts: direction === 'FROM_RIG' ? 'On Rig Deck' : 'Supply Base',
          readinessStatus: direction === 'FROM_RIG' ? 'Staging at Base' : 'Called Out',
        };
      })
      .filter((x): x is ParsedEquipDraft => x !== null);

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
      date: findMatchingColumn(h, ['Date', 'Required Date', 'Loadout Date', 'Demob Date']),
      direction: findMatchingColumn(h, ['Direction', 'Type', 'Call-Out / Demob', 'Movement']),
      contractor: findMatchingColumn(h, ['Contractor', 'Company', 'Vendor']),
      vessel: findMatchingColumn(h, ['Vessel', 'Assigned Vessel', 'Boat']),
      desc: findMatchingColumn(h, ['Equipment / Package', 'Description', 'Equipment', 'Item', 'Package']),
      qty: findMatchingColumn(h, ['Qty', 'Quantity', 'Count']),
      unit: findMatchingColumn(h, ['Unit', 'UOM']),
      lead: findMatchingColumn(h, ['Lead Time', 'Lead Days', 'Lead']),
    };
    setColDate(m.date);
    setColDirection(m.direction);
    setColContractor(m.contractor);
    setColVessel(m.vessel);
    setColDesc(m.desc);
    setColQty(m.qty);
    setColUnit(m.unit);
    setColLead(m.lead);
    buildDrafts(sheet.rows, m);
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
      setParseError('Could not read Excel file. Upload a valid .xlsx, .xls, or .csv file.');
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
    const rows = [
      {
        Date: addDaysISO(asOf, 1),
        Direction: 'TO RIG (Call-Out)',
        Contractor: 'Beta Completions',
        Vessel: 'Supply Vessel Bravo',
        'Equipment / Package': '12 1/4" RSS/LWD Directional BHA Basket + Spare Collars',
        Qty: 2,
        Unit: 'Baskets',
        'Lead Time (Days)': 2,
      },
      {
        Date: addDaysISO(asOf, 2),
        Direction: 'TO RIG (Call-Out)',
        Contractor: 'Gamma Fluids',
        Vessel: 'Supply Vessel Echo',
        'Equipment / Package': 'Class G Cement + Retarder Bulk Silo',
        Qty: 50,
        Unit: 'MT',
        'Lead Time (Days)': 2,
      },
      {
        Date: addDaysISO(asOf, 4),
        Direction: 'FROM RIG (Demob)',
        Contractor: 'Delta Testing',
        Vessel: 'Support Floatel A (Floatel)',
        'Equipment / Package': 'Surface Well Test Package (Separator, Surge Tank, DAQ & Pumps)',
        Qty: 5,
        Unit: 'Skids',
        'Lead Time (Days)': 2,
      },
      {
        Date: addDaysISO(asOf, 5),
        Direction: 'FROM RIG (Demob)',
        Contractor: 'Beta Completions',
        Vessel: 'Supply Vessel Echo',
        'Equipment / Package': 'Empty Nitrogen Tanks & Excess Completion Tools Backload',
        Qty: 4,
        Unit: 'Tanks',
        'Lead Time (Days)': 1,
      },
    ];
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Contractor_Equipment');
    XLSX.writeFile(wb, `Contractor_Equipment_Callout_Demob_Template_${asOf}.xlsx`);
  };

  const handleConfirmImport = () => {
    const chosen = drafts.filter((d) => d.selected);
    if (chosen.length === 0) return;

    const transfers: EquipmentPackageTransfer[] = chosen.map((d, i) => ({
      id: `eqt-xls-${Date.now().toString(36)}-${i}`,
      date: d.date,
      direction: d.direction,
      vesselName: d.vesselName,
      contractorName: d.contractorName,
      packageDescription: `${d.packageDescription}${d.quantity > 1 ? ` (${d.quantity} ${d.unit})` : ''}`,
      quantity: d.quantity,
      unit: d.unit,
      leadTimeDays: d.leadTimeDays,
      whereabouts: d.whereabouts,
      readinessStatus: d.readinessStatus,
      bannerTone:
        d.vesselName.toLowerCase().includes('aurora') || d.vesselName.toLowerCase().includes('floatel')
          ? 'blue'
          : 'green',
    }));

    const catalogAdditions: EquipmentItem[] = chosen.map((d, i) => ({
      id: `eq-cat-${Date.now().toString(36)}-${i}`,
      code: `${d.contractorName.slice(0, 4).toUpperCase()}-${100 + i}`,
      name: d.packageDescription,
      category: 'Deck / Containers',
      unit: d.unit,
      quantityOnHand: d.quantity,
      leadTimeDays: d.leadTimeDays,
      loadoutBase: 'Sample Supply Base',
      whereabouts: d.whereabouts,
      contractorName: d.contractorName,
      notes: `Imported from ${d.contractorName} Excel (${d.direction === 'TO_RIG' ? 'Call-Out' : 'Demob'})`,
    }));

    onImportEquipmentTransfers(transfers, catalogAdditions, importMode);
    setImportBanner(
      `Imported ${transfers.length} equipment packages (${transfers.filter((t) => t.direction === 'TO_RIG').length} TO RIG / ${transfers.filter((t) => t.direction === 'FROM_RIG').length} FROM RIG) onto the Lookahead Board & Catalog.`
    );
  };

  const currentHeaders = selectedSheet ? rawSheets[selectedSheet]?.headers || [] : [];

  return (
    <div className="space-y-5">
      {/* Header & Dropzone */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Package className="w-4 h-4 text-amber-500" />
              Contractor Equipment / Package Import (Call-Out & Demob)
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Import equipment and package manifests from each contractor for either <strong>Call-Out from Supply Base (EQUIPMENT TO RIG)</strong> or <strong>Backload / Demob from Rig (EQUIPMENT FROM RIG)</strong>.
            </p>
          </div>

          <button
            type="button"
            onClick={handleDownloadSampleTemplate}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Sample Contractor Excel (.xlsx)
          </button>
        </div>

        {/* Default Contractor & Direction Controls */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Default Contractor (if file omits Contractor column)
            </label>
            <input
              type="text"
              list="equip-contractor-list"
              value={defaultContractor}
              onChange={(e) => setDefaultContractor(e.target.value)}
              placeholder="e.g., Beta Completions, Gamma Fluids"
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2"
            />
            <datalist id="equip-contractor-list">
              {state.contractors.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.discipline}
                </option>
              ))}
            </datalist>
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Direction Override
            </label>
            <select
              value={defaultDirection}
              onChange={(e) =>
                setDefaultDirection(e.target.value as 'AUTO' | 'TO_RIG' | 'FROM_RIG')
              }
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2"
            >
              <option value="AUTO">Auto-Detect from Sheet (TO RIG vs FROM RIG / Demob)</option>
              <option value="TO_RIG">Force All: Call-Out from Supply Base (EQUIPMENT TO RIG)</option>
              <option value="FROM_RIG">Force All: Demob / Backload from Rig (EQUIPMENT FROM RIG)</option>
            </select>
          </div>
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
                : 'Click to upload Contractor Equipment / Backload Excel (.xlsx / .xls / .csv)'}
            </span>
            <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Automatically maps packages into Lookahead Board &amp; Equipment Loadout Planner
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
              formatHint="Recommended columns: Date | Direction | Contractor | Vessel | Equipment / Package | Qty | Unit | Lead Time"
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

      {/* Column Mapping */}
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
                buildDrafts(rawSheets[selectedSheet]?.rows || [], {
                  date: colDate,
                  direction: colDirection,
                  contractor: colContractor,
                  vessel: colVessel,
                  desc: colDesc,
                  qty: colQty,
                  unit: colUnit,
                  lead: colLead,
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
              { label: 'Direction (To/From Rig)', val: colDirection, set: setColDirection },
              { label: 'Contractor Column', val: colContractor, set: setColContractor },
              { label: 'Assigned Vessel', val: colVessel, set: setColVessel },
              { label: 'Equipment / Package', val: colDesc, set: setColDesc },
              { label: 'Quantity', val: colQty, set: setColQty },
              { label: 'Unit', val: colUnit, set: setColUnit },
              { label: 'Lead Time (Days)', val: colLead, set: setColLead },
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

      {/* Preview Table */}
      {drafts.length > 0 && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Preview Equipment Packages ({drafts.filter((d) => d.selected).length} selected)
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={importMode}
                onChange={(e) => setImportMode(e.target.value as 'append' | 'replace-dates')}
                className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5"
              >
                <option value="append">Append to Existing Transfers</option>
                <option value="replace-dates">Replace Transfers on Matching Dates</option>
              </select>

              <button
                type="button"
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Packages to Lookahead Board
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1520] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2 px-3 w-10">Use</th>
                  <th className="py-2 px-3 w-32">Target Date</th>
                  <th className="py-2 px-3 w-36">Direction</th>
                  <th className="py-2 px-3 w-32">Contractor</th>
                  <th className="py-2 px-3 w-36">Vessel</th>
                  <th className="py-2 px-3">Equipment / Package Description</th>
                  <th className="py-2 px-3 w-20 text-right">Qty</th>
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
                        value={row.direction}
                        onChange={(e) => {
                          const next = [...drafts];
                          const dir = e.target.value as 'TO_RIG' | 'FROM_RIG';
                          next[idx] = {
                            ...row,
                            direction: dir,
                            whereabouts: dir === 'FROM_RIG' ? 'On Rig Deck' : 'Supply Base',
                          };
                          setDrafts(next);
                        }}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-1.5 py-1 font-semibold"
                      >
                        <option value="TO_RIG">TO RIG (Call-Out)</option>
                        <option value="FROM_RIG">FROM RIG (Demob)</option>
                      </select>
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={row.contractorName}
                        onChange={(e) => {
                          const next = [...drafts];
                          next[idx] = { ...row, contractorName: e.target.value };
                          setDrafts(next);
                        }}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={row.vesselName}
                        onChange={(e) => {
                          const next = [...drafts];
                          next[idx] = { ...row, vesselName: e.target.value };
                          setDrafts(next);
                        }}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={row.packageDescription}
                        onChange={(e) => {
                          const next = [...drafts];
                          next[idx] = { ...row, packageDescription: e.target.value };
                          setDrafts(next);
                        }}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1"
                      />
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {row.quantity} {row.unit}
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
