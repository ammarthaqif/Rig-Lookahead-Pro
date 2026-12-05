import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CampaignState,
  Contractor,
  EquipmentCategory,
  EquipmentItem,
  EquipmentWhereabouts,
  LookaheadHorizon,
  ProjectDetails,
  RigDetails,
  RigType,
  SyncLogEntry,
  SyncQueueItem,
  Vessel,
  VesselStatus,
  VesselType,
} from '../types/operations';
import { findMatchingColumn, parseExcelWorkbook } from '../utils/excelImportUtils';
import { getAllVesselTypeOptions, mergeUniqueTransportTypes } from '../utils/transportTypes';
import { SpreadsheetPasteBox } from './SpreadsheetPasteBox';

type MasterImportScope = 'vessels' | 'contractors' | 'equipment';

function normalizeVesselType(raw: unknown): VesselType {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return 'PSV';
  const s = trimmed.toLowerCase();
  if (s === 'ahts' || s.includes('anchor handling')) return 'AHTS';
  if (s === 'fcb' || s.includes('fast crew')) return 'FCB';
  if (s === 'floatel' || s.includes('accommodation')) return 'Floatel';
  if (s === 'supply boat') return 'Supply Boat';
  if (s === 'chopper' || s === 'helicopter') return 'Chopper';
  if (s === 'psv' || s.includes('platform supply')) return 'PSV';
  return trimmed;
}

function normalizeVesselStatus(raw: unknown): VesselStatus {
  const s = String(raw || '').toLowerCase();
  if (s.includes('loc') || s.includes('rig')) return 'On Location';
  if (s.includes('transit') || s.includes('sail') || s.includes('enroute')) return 'In Transit';
  if (s.includes('standby')) return 'Standby';
  if (s.includes('maint') || s.includes('dock')) return 'Maintenance';
  return 'At Base';
}

function normalizeEquipmentCategory(raw: unknown): EquipmentCategory {
  const s = String(raw || '').toLowerCase();
  if (s.includes('tubular') || s.includes('casing') || s.includes('pipe')) return 'Tubulars & Casing';
  if (s.includes('mud') || s.includes('chem') || s.includes('bulk') || s.includes('cement')) return 'Mud & Chemicals';
  if (s.includes('wellhead') || s.includes('bop') || s.includes('xmas') || s.includes('tree')) return 'Wellhead / BOP';
  if (s.includes('wire') || s.includes('slick') || s.includes('test') || s.includes('log')) return 'Wireline / Testing';
  if (s.includes('complet') || s.includes('liner') || s.includes('packer')) return 'Completion';
  if (s.includes('deck') || s.includes('contain') || s.includes('basket') || s.includes('ccu')) return 'Deck / Containers';
  return 'BHA / Directional';
}

function normalizeEquipmentWhereabouts(raw: unknown): EquipmentWhereabouts {
  const s = String(raw || '').toLowerCase();
  if (s.includes('yard') || s.includes('quay')) return 'Quayside / Loadout Yard';
  if (s.includes('vessel') || s.includes('boat') || s.includes('psv') || s.includes('ahts')) return 'Onboard Vessel';
  if (s.includes('transit') || s.includes('sail')) return 'In Transit';
  if (s.includes('rig') || s.includes('deck')) return 'On Rig Deck';
  if (s.includes('downhole') || s.includes('hole')) return 'Downhole';
  return 'Supply Base';
}

interface CampaignSetupModalProps {
  state: CampaignState;
  syncQueue: SyncQueueItem[];
  syncLogs: SyncLogEntry[];
  isPaidUser?: boolean;
  onOpenSubscriptionModal?: () => void;
  onClose: () => void;
  onSaveRigAndProject: (rig: RigDetails, project: ProjectDetails) => void;
  onSaveVessels: (vessels: Vessel[]) => void;
  onSaveContractors: (contractors: Contractor[]) => void;
  onSaveEquipment: (equipment: EquipmentItem[]) => void;
  onSaveSetupAll?: (payload: {
    rig: RigDetails;
    project: ProjectDetails;
    vessels: Vessel[];
    contractors: Contractor[];
    equipment: EquipmentItem[];
  }) => void;
  onClearAllData: () => void;
  onPopulateSampleData: () => void;
  onImportStateJson: (state: CampaignState) => void;
  onClearSyncLogs?: () => void;
}

export const CampaignSetupModal: React.FC<CampaignSetupModalProps> = ({
  state,
  syncQueue,
  syncLogs,
  isPaidUser = false,
  onOpenSubscriptionModal,
  onClose,
  onSaveRigAndProject,
  onSaveVessels,
  onSaveContractors,
  onSaveEquipment,
  onSaveSetupAll,
  onClearAllData,
  onPopulateSampleData,
  onImportStateJson,
  onClearSyncLogs,
}) => {
  const [tab, setTab] = useState<'rig' | 'vessels' | 'contractors' | 'equipment' | 'data'>('rig');
  const [confirmClear, setConfirmClear] = useState(false);

  const [rigForm, setRigForm] = useState<RigDetails>({ ...state.rig });
  const [projForm, setProjForm] = useState<ProjectDetails>({
    ...state.project,
    customTransportTypes: state.project.customTransportTypes || [],
  });
  const [vesselsList, setVesselsList] = useState<Vessel[]>(state.vessels);
  const [contractorsList, setContractorsList] = useState<Contractor[]>(state.contractors);
  const [equipmentList, setEquipmentList] = useState<EquipmentItem[]>(state.equipment);
  const [newTransportInput, setNewTransportInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  // Master data Excel / Clipboard importer state
  const [openMasterImport, setOpenMasterImport] = useState<MasterImportScope | null>(null);
  const [masterInputMode, setMasterInputMode] = useState<'excel' | 'clipboard'>('clipboard');
  const [parsedSheets, setParsedSheets] = useState<{
    sheetNames: string[];
    activeSheet: string;
    sheets: Record<string, { headers: string[]; rows: Record<string, unknown>[] }>;
  } | null>(null);
  const [masterImportNotice, setMasterImportNotice] = useState<string | null>(null);

  const toggleMasterImport = (scope: MasterImportScope) => {
    if (openMasterImport === scope) {
      setOpenMasterImport(null);
      setParsedSheets(null);
      return;
    }
    setOpenMasterImport(scope);
    setParsedSheets(null);
    setMasterImportNotice(null);
  };

  const handleMasterExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMasterImportNotice(null);
    const wb = await parseExcelWorkbook(file);
    if (wb.sheetNames.length > 0) {
      setParsedSheets({
        sheetNames: wb.sheetNames,
        activeSheet: wb.sheetNames[0],
        sheets: wb.sheets,
      });
    }
    e.target.value = '';
  };

  const handleMasterClipboardParsed = (parsed: {
    headers: string[];
    rows: Record<string, unknown>[];
  }) => {
    setMasterImportNotice(null);
    setParsedSheets({
      sheetNames: ['Clipboard'],
      activeSheet: 'Clipboard',
      sheets: { Clipboard: parsed },
    });
  };

  const activeMasterTable = parsedSheets ? parsedSheets.sheets[parsedSheets.activeSheet] : null;

  const downloadMasterSampleExcel = (scope: MasterImportScope) => {
    let sampleRows: Record<string, unknown>[] = [];
    let sheetName = 'Master';
    let fileName = 'riglookahead-sample.xlsx';
    if (scope === 'vessels') {
      sheetName = 'Vessels';
      fileName = 'vessels-master-sample.xlsx';
      sampleRows = [
        {
          'Vessel Name': 'Supply Vessel Bravo',
          Type: 'PSV',
          Status: 'On Location',
          'Home Base': 'Sample Supply Base',
          'Deck Capacity (MT)': 1000,
          Notes: 'Primary supply run',
        },
        {
          'Vessel Name': 'Support Floatel A',
          Type: 'AHTS',
          Status: 'At Base',
          'Home Base': 'Sample Supply Base',
          'Deck Capacity (MT)': 750,
          Notes: 'Rig move support',
        },
      ];
    } else if (scope === 'contractors') {
      sheetName = 'Contractors';
      fileName = 'contractors-master-sample.xlsx';
      sampleRows = [
        {
          Company: 'Beta Completions Ltd',
          Discipline: 'Directional Drilling & MWD/LWD',
          'Focal Contact': 'Liam Brooks',
          'Phone / Email': 'liam.brooks@example.com',
        },
        {
          Company: 'Gamma Fluids & Cement',
          Discipline: 'Mud Engineering & Solid Control',
          'Focal Contact': 'Noah Grant',
          'Phone / Email': 'noah.grant@example.com',
        },
      ];
    } else {
      sheetName = 'Equipment';
      fileName = 'equipment-catalog-sample.xlsx';
      sampleRows = [
        {
          Code: 'BHA-1225',
          'Item Name': '12-1/4" RSS Directional BHA',
          Category: 'BHA / Directional',
          Unit: 'Set',
          Qty: 2,
          'Lead Time (Days)': 2,
          'Loadout Base': 'Sample Supply Base',
          Whereabouts: 'Supply Base',
          Contractor: 'Beta Completions Ltd',
          Notes: 'Verify stabilizer gauge',
        },
        {
          Code: 'CSG-9625',
          'Item Name': '9-5/8" 47# L80 Production Casing',
          Category: 'Tubulars & Casing',
          Unit: 'Joints',
          Qty: 100,
          'Lead Time (Days)': 3,
          'Loadout Base': 'Sample Supply Base',
          Whereabouts: 'Quayside / Loadout Yard',
          Contractor: 'Sample Tubular Services',
          Notes: 'Drifted & tallied',
        },
      ];
    }
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, fileName);
  };

  const applyMasterImport = (scope: MasterImportScope, mode: 'append' | 'replace') => {
    if (!activeMasterTable || activeMasterTable.rows.length === 0) return;
    const { headers, rows } = activeMasterTable;
    const stamp = Date.now().toString(36);

    if (scope === 'vessels') {
      const colName = findMatchingColumn(headers, ['Vessel Name', 'Vessel', 'Name', 'Boat']);
      const colType = findMatchingColumn(headers, ['Type', 'Vessel Type', 'Class']);
      const colStatus = findMatchingColumn(headers, ['Status', 'Current Status', 'State']);
      const colBase = findMatchingColumn(headers, ['Home Base', 'Base', 'Port', 'Location']);
      const colCap = findMatchingColumn(headers, ['Deck Capacity (MT)', 'Deck Capacity', 'Capacity', 'MT']);
      const colNotes = findMatchingColumn(headers, ['Notes', 'Remarks', 'Comments']);

      const imported: Vessel[] = rows
        .map((r, idx): Vessel | null => {
          const name = String(
            (colName ? r[colName] : '') || Object.values(r)[0] || ''
          ).trim();
          if (!name) return null;
          const capRaw = colCap ? parseInt(String(r[colCap] ?? ''), 10) : 900;
          return {
            id: `v-${stamp}-${idx}`,
            name,
            type: normalizeVesselType(colType ? r[colType] : 'PSV'),
            status: normalizeVesselStatus(colStatus ? r[colStatus] : 'At Base'),
            homeBase: String((colBase ? r[colBase] : '') || 'Supply Base').trim(),
            deckCapacityMt: Number.isFinite(capRaw) && capRaw > 0 ? capRaw : 900,
            notes: colNotes ? String(r[colNotes] ?? '').trim() : '',
          };
        })
        .filter((x): x is Vessel => Boolean(x));

      if (imported.length === 0) {
        setMasterImportNotice('No valid vessel names found in imported rows.');
        return;
      }
      setVesselsList((prev) => (mode === 'replace' ? imported : [...prev, ...imported]));
      setMasterImportNotice(
        `${mode === 'replace' ? 'Replaced list with' : 'Appended'} ${imported.length} vessels. Click Save Configuration to persist.`
      );
      setParsedSheets(null);
      setOpenMasterImport(null);
      return;
    }

    if (scope === 'contractors') {
      const colCompany = findMatchingColumn(headers, [
        'Company Name',
        'Company',
        'Contractor',
        'Name',
        'Vendor',
      ]);
      const colDiscipline = findMatchingColumn(headers, [
        'Discipline',
        'Service',
        'Category',
        'Scope',
      ]);
      const colFocal = findMatchingColumn(headers, [
        'Focal Contact',
        'Focal Person',
        'Focal',
        'Contact Person',
        'PIC',
      ]);
      const colPhone = findMatchingColumn(headers, [
        'Phone / Email',
        'Contact',
        'Phone',
        'Email',
      ]);

      const imported: Contractor[] = rows
        .map((r, idx): Contractor | null => {
          const name = String(
            (colCompany ? r[colCompany] : '') || Object.values(r)[0] || ''
          ).trim();
          if (!name) return null;
          return {
            id: `c-${stamp}-${idx}`,
            name,
            discipline: String((colDiscipline ? r[colDiscipline] : '') || 'Well Services').trim(),
            focalContact: String((colFocal ? r[colFocal] : '') || 'Focal Engineer').trim(),
            phoneOrEmail: String((colPhone ? r[colPhone] : '') || '').trim(),
          };
        })
        .filter((x): x is Contractor => Boolean(x));

      if (imported.length === 0) {
        setMasterImportNotice('No valid company names found in imported rows.');
        return;
      }
      setContractorsList((prev) => (mode === 'replace' ? imported : [...prev, ...imported]));
      setMasterImportNotice(
        `${mode === 'replace' ? 'Replaced list with' : 'Appended'} ${imported.length} contractors. Click Save Configuration to persist.`
      );
      setParsedSheets(null);
      setOpenMasterImport(null);
      return;
    }

    // equipment
    const colCode = findMatchingColumn(headers, ['Code', 'Item Code', 'Part No', 'Tag']);
    const colName = findMatchingColumn(headers, [
      'Item Name',
      'Equipment',
      'Name',
      'Description',
      'Package',
      'Tool',
    ]);
    const colCategory = findMatchingColumn(headers, ['Category', 'Type', 'Group']);
    const colUnit = findMatchingColumn(headers, ['Unit', 'UOM']);
    const colQty = findMatchingColumn(headers, ['Qty', 'Quantity', 'Quantity On Hand']);
    const colLead = findMatchingColumn(headers, ['Lead Time', 'Lead Time (Days)', 'Lead']);
    const colBase = findMatchingColumn(headers, ['Loadout Base', 'Base', 'Yard']);
    const colWhere = findMatchingColumn(headers, ['Whereabouts', 'Location', 'Status']);
    const colNotes = findMatchingColumn(headers, ['Notes', 'Remarks']);

    const imported: EquipmentItem[] = rows
      .map((r, idx): EquipmentItem | null => {
        const name = String(
          (colName ? r[colName] : '') || Object.values(r)[1] || Object.values(r)[0] || ''
        ).trim();
        if (!name) return null;
        const qtyRaw = colQty ? parseInt(String(r[colQty] ?? ''), 10) : 1;
        const leadRaw = colLead ? parseInt(String(r[colLead] ?? ''), 10) : 3;
        return {
          id: `eq-${stamp}-${idx}`,
          code: String(
            (colCode ? r[colCode] : '') || `EQ-${equipmentList.length + idx + 10}`
          ).trim(),
          name,
          category: normalizeEquipmentCategory(colCategory ? r[colCategory] : ''),
          unit: String((colUnit ? r[colUnit] : '') || 'Each').trim(),
          quantityOnHand: Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1,
          leadTimeDays: Number.isFinite(leadRaw) && leadRaw >= 0 ? leadRaw : 3,
          loadoutBase: String((colBase ? r[colBase] : '') || 'Sample Supply Base').trim(),
          whereabouts: normalizeEquipmentWhereabouts(colWhere ? r[colWhere] : 'Supply Base'),
          notes: colNotes ? String(r[colNotes] ?? '').trim() : '',
        };
      })
      .filter((x): x is EquipmentItem => Boolean(x));

    if (imported.length === 0) {
      setMasterImportNotice('No valid equipment names found in imported rows.');
      return;
    }
    setEquipmentList((prev) => (mode === 'replace' ? imported : [...prev, ...imported]));
    setMasterImportNotice(
      `${mode === 'replace' ? 'Replaced catalog with' : 'Appended'} ${imported.length} equipment items. Click Save Configuration to persist.`
    );
    setParsedSheets(null);
    setOpenMasterImport(null);
  };

  const renderMasterImportBox = (scope: MasterImportScope, formatHint: string) => {
    if (openMasterImport !== scope) return null;
    return (
      <div className="rounded-lg border border-sky-500/40 bg-sky-500/5 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setMasterInputMode('clipboard')}
              className={`inline-flex items-center gap-1 rounded-sm px-2.5 py-1 cursor-pointer ${
                masterInputMode === 'clipboard'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ClipboardPaste className="w-3 h-3" />
              Paste Clipboard
            </button>
            <button
              type="button"
              onClick={() => setMasterInputMode('excel')}
              className={`inline-flex items-center gap-1 rounded-sm px-2.5 py-1 cursor-pointer ${
                masterInputMode === 'excel'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <FileSpreadsheet className="w-3 h-3" />
              Upload Excel / CSV
            </button>
          </div>

          <button
            type="button"
            onClick={() => toggleMasterImport(scope)}
            className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            Close Importer
          </button>
        </div>

        {masterInputMode === 'clipboard' ? (
          <SpreadsheetPasteBox
            title="Paste Rows from Excel / Google Sheets"
            formatHint={formatHint}
            onParsed={handleMasterClipboardParsed}
          />
        ) : (
          <div className="rounded border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11px] text-slate-600 dark:text-slate-300">
              <div className="font-semibold text-slate-800 dark:text-slate-100">
                Select .xlsx, .xls, or .csv spreadsheet
              </div>
              <div className="text-slate-500 mt-0.5">{formatHint}</div>
            </div>
            <label className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Choose File
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleMasterExcelUpload}
                className="hidden"
              />
            </label>
          </div>
        )}

        {parsedSheets && activeMasterTable && (
          <div className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  Ready: {activeMasterTable.rows.length} rows detected
                </span>
                {parsedSheets.sheetNames.length > 1 && (
                  <select
                    value={parsedSheets.activeSheet}
                    onChange={(e) =>
                      setParsedSheets({ ...parsedSheets, activeSheet: e.target.value })
                    }
                    className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-[11px]"
                  >
                    {parsedSheets.sheetNames.map((n) => (
                      <option key={n} value={n}>
                        Sheet: {n}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => applyMasterImport(scope, 'append')}
                  className="rounded bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  Append Rows
                </button>
                <button
                  type="button"
                  onClick={() => applyMasterImport(scope, 'replace')}
                  className="rounded border border-rose-400/60 bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                >
                  Replace Existing List
                </button>
              </div>
            </div>

            <div className="max-h-36 overflow-auto rounded border border-slate-200 dark:border-slate-800">
              <table className="w-full text-[11px] text-left border-collapse">
                <thead className="bg-slate-100 dark:bg-slate-900 sticky top-0">
                  <tr>
                    {activeMasterTable.headers.slice(0, 6).map((h) => (
                      <th key={h} className="px-2 py-1 border-b border-slate-200 dark:border-slate-800 font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {activeMasterTable.rows.slice(0, 4).map((r, i) => (
                    <tr key={i} className="border-b border-slate-100 dark:border-slate-800/60">
                      {activeMasterTable.headers.slice(0, 6).map((h) => (
                        <td key={h} className="px-2 py-1 truncate max-w-[160px]">
                          {String(r[h] ?? '')}
                        </td>
                      ))}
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

  const handleSaveAll = () => {
    if (onSaveSetupAll) {
      onSaveSetupAll({
        rig: rigForm,
        project: projForm,
        vessels: vesselsList,
        contractors: contractorsList,
        equipment: equipmentList,
      });
    } else {
      onSaveRigAndProject(rigForm, projForm);
      onSaveVessels(vesselsList);
      onSaveContractors(contractorsList);
      onSaveEquipment(equipmentList);
    }
    onClose();
  };

  const vesselTypeOptions = getAllVesselTypeOptions({
    project: projForm,
    vessels: vesselsList,
    pobMovements: state.pobMovements,
  });

  const handleAddTransportType = () => {
    const trimmed = newTransportInput.trim();
    if (!trimmed) return;
    setProjForm((prev) => ({
      ...prev,
      customTransportTypes: mergeUniqueTransportTypes([
        ...(prev.customTransportTypes || []),
        trimmed,
      ]),
    }));
    setNewTransportInput('');
  };

  const handleRemoveCustomTransportType = (typeName: string) => {
    setProjForm((prev) => ({
      ...prev,
      customTransportTypes: (prev.customTransportTypes || []).filter(
        (t) => t.toLowerCase() !== typeName.toLowerCase()
      ),
    }));
  };

  const handleExportJson = () => {
    if (!isPaidUser) {
      setImportError('Campaign backup export is disabled on the Free plan.');
      return;
    }
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `riglookahead-${state.rig.wellId.replace(/\s+/g, '-')}-${state.project.asOfDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isPaidUser) {
      setImportError('Campaign backup import is disabled on the Free plan.');
      e.target.value = '';
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as CampaignState;
      if (!parsed.rig || !parsed.project || !Array.isArray(parsed.activities)) {
        setImportError('Invalid RigLookahead backup file format.');
        return;
      }
      setImportError(null);
      onImportStateJson(parsed);
      onClose();
    } catch {
      setImportError('Could not parse JSON backup file.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111926] shadow-2xl my-6 flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Campaign & Master Data Setup
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Configure Rig, Campaign Dates, Vessels, Service Contractors, Equipment Catalog & Offline Backup.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 px-5 bg-slate-50 dark:bg-[#0E1520] overflow-x-auto">
          {[
            { id: 'rig', label: 'Rig & Campaign' },
            { id: 'vessels', label: `Vessels (${vesselsList.length})` },
            { id: 'contractors', label: `Contractors (${contractorsList.length})` },
            { id: 'equipment', label: `Equipment Catalog (${equipmentList.length})` },
            { id: 'data', label: 'Sync Log & Backup' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id as typeof tab);
                setOpenMasterImport(null);
                setParsedSheets(null);
                setMasterImportNotice(null);
              }}
              className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                tab === t.id
                  ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="p-5 overflow-y-auto flex-1 text-xs">
          {tab === 'rig' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3">
                <h3 className="font-semibold text-sm text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-1">
                  Rig Details
                </h3>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">Rig Name</label>
                  <input
                    type="text"
                    value={rigForm.rigName}
                    onChange={(e) => setRigForm({ ...rigForm, rigName: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">Rig Type</label>
                  <select
                    value={rigForm.rigType}
                    onChange={(e) => setRigForm({ ...rigForm, rigType: e.target.value as RigType })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                  >
                    <option value="Jack-up">Jack-up</option>
                    <option value="Semi-submersible">Semi-submersible</option>
                    <option value="Drillship">Drillship</option>
                    <option value="Tender-assisted">Tender-assisted</option>
                    <option value="Land Rig">Land Rig</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">Well / Pad ID</label>
                  <input
                    type="text"
                    value={rigForm.wellId}
                    onChange={(e) => setRigForm({ ...rigForm, wellId: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">Water Depth / Location</label>
                  <input
                    type="text"
                    value={rigForm.waterDepthOrLocation}
                    onChange={(e) => setRigForm({ ...rigForm, waterDepthOrLocation: e.target.value })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                  />
                </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300">Operator Name</label>
                    <input
                      type="text"
                      value={rigForm.operatorName}
                      onChange={(e) => setRigForm({ ...rigForm, operatorName: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300">DSV Name(s)</label>
                      <input
                        type="text"
                        value={rigForm.dsvNames}
                        onChange={(e) => setRigForm({ ...rigForm, dsvNames: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300">MatCo Name</label>
                      <input
                        type="text"
                        value={rigForm.matCoName}
                        onChange={(e) => setRigForm({ ...rigForm, matCoName: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300">Chopper Schedule</label>
                      <input
                        type="text"
                        value={rigForm.chopperScheduleLabel}
                        onChange={(e) => setRigForm({ ...rigForm, chopperScheduleLabel: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300">FCB Schedule</label>
                      <input
                        type="text"
                        value={rigForm.fcbScheduleLabel}
                        onChange={(e) => setRigForm({ ...rigForm, fcbScheduleLabel: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300">Rig POB Capacity</label>
                      <input
                        type="number"
                        value={rigForm.pobCapacity}
                        onChange={(e) =>
                          setRigForm({ ...rigForm, pobCapacity: parseInt(e.target.value, 10) || 100 })
                        }
                        className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300">Opening Campaign POB</label>
                      <input
                        type="number"
                        value={rigForm.openingPob}
                        onChange={(e) =>
                          setRigForm({ ...rigForm, openingPob: parseInt(e.target.value, 10) || 0 })
                        }
                        className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="font-semibold text-sm text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-1">
                    Project & Rolling Campaign Engine
                  </h3>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300">Project Name</label>
                    <input
                      type="text"
                      value={projForm.projectName}
                      onChange={(e) => setProjForm({ ...projForm, projectName: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300">Operator / Field</label>
                    <input
                      type="text"
                      value={projForm.operatorField}
                      onChange={(e) => setProjForm({ ...projForm, operatorField: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300">Campaign Start Date</label>
                      <input
                        type="date"
                        value={projForm.campaignStartDate}
                        onChange={(e) =>
                          setProjForm({ ...projForm, campaignStartDate: e.target.value })
                        }
                        className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300">Campaign End Date</label>
                      <input
                        type="date"
                        value={projForm.campaignEndDate}
                        onChange={(e) =>
                          setProjForm({ ...projForm, campaignEndDate: e.target.value })
                        }
                        className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300">Active As-Of Date</label>
                      <input
                        type="date"
                        value={projForm.asOfDate}
                        onChange={(e) => setProjForm({ ...projForm, asOfDate: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 dark:text-slate-300">Default Horizon</label>
                      <select
                        value={projForm.defaultHorizon}
                        onChange={(e) =>
                          setProjForm({
                            ...projForm,
                            defaultHorizon: parseInt(e.target.value, 10) as LookaheadHorizon,
                          })
                        }
                        className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                      >
                        <option value={14}>14-Day Lookahead</option>
                        <option value={21}>21-Day Lookahead</option>
                      </select>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 pt-2 cursor-pointer font-medium text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={projForm.autoAdvanceMidnight}
                      onChange={(e) =>
                        setProjForm({ ...projForm, autoAdvanceMidnight: e.target.checked })
                      }
                    />
                    Auto-advance As-Of Date day-to-day at midnight until Campaign End Date
                  </label>
                </div>
              </div>
            )}

          {tab === 'vessels' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                  Marine / Vessel Master List
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadMasterSampleExcel('vessels')}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Sample Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleMasterImport('vessels')}
                    className="inline-flex items-center gap-1 rounded border border-sky-400/60 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Import Excel / Clipboard
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setVesselsList([
                        ...vesselsList,
                        {
                          id: `v-${Date.now().toString(36)}`,
                          name: 'New Supply Vessel',
                          type: 'PSV',
                          status: 'At Base',
                          homeBase: 'Supply Base',
                          deckCapacityMt: 900,
                          notes: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Vessel
                  </button>
                </div>
              </div>

              {masterImportNotice && (
                <div className="rounded border border-emerald-400/60 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  {masterImportNotice}
                </div>
              )}

              {renderMasterImportBox(
                'vessels',
                `Columns: Vessel Name | Type (${vesselTypeOptions.join('/')}) | Status | Home Base | Deck Capacity (MT) | Notes`
              )}

              {/* Custom Transportation Types Editor */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      Transportation &amp; Craft Types (Available in All Dropdowns)
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Add custom vessel or aviation types (e.g. AHTS, Chopper, Barge, LCT, Workboat) to make them selectable across Setup &amp; Logistics dropdowns.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newTransportInput}
                      onChange={(e) => setNewTransportInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTransportType();
                        }
                      }}
                      placeholder="e.g. LCT, Barge, S-92 Chopper"
                      className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddTransportType}
                      className="inline-flex items-center gap-1 rounded bg-slate-900 dark:bg-amber-500 px-2.5 py-1 text-xs font-semibold text-white dark:text-slate-950 hover:opacity-90 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add Type
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {vesselTypeOptions.map((t) => {
                    const isCustom = (projForm.customTransportTypes || []).some(
                      (c) => c.toLowerCase() === t.toLowerCase()
                    );
                    return (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                      >
                        {t}
                        {isCustom && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomTransportType(t)}
                            className="text-slate-400 hover:text-rose-500 cursor-pointer"
                            title={`Remove custom type ${t}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                {vesselsList.map((v, idx) => (
                  <div
                    key={v.id}
                    className="grid grid-cols-12 gap-2 items-center rounded border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/50 dark:bg-slate-900/40"
                  >
                    <input
                      type="text"
                      value={v.name}
                      onChange={(e) => {
                        const next = [...vesselsList];
                        next[idx] = { ...v, name: e.target.value };
                        setVesselsList(next);
                      }}
                      className="col-span-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                      placeholder="Vessel Name"
                    />
                    <select
                      value={v.type}
                      onChange={(e) => {
                        const next = [...vesselsList];
                        next[idx] = { ...v, type: e.target.value as VesselType };
                        setVesselsList(next);
                      }}
                      className="col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                    >
                      {vesselTypeOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                    <select
                      value={v.status}
                      onChange={(e) => {
                        const next = [...vesselsList];
                        next[idx] = { ...v, status: e.target.value as VesselStatus };
                        setVesselsList(next);
                      }}
                      className="col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                    >
                      <option value="On Location">On Location</option>
                      <option value="In Transit">In Transit</option>
                      <option value="At Base">At Base</option>
                      <option value="Standby">Standby</option>
                      <option value="Maintenance">Maintenance</option>
                    </select>
                    <input
                      type="text"
                      value={v.homeBase}
                      onChange={(e) => {
                        const next = [...vesselsList];
                        next[idx] = { ...v, homeBase: e.target.value };
                        setVesselsList(next);
                      }}
                      className="col-span-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                      placeholder="Home Base"
                    />
                    <input
                      type="number"
                      value={v.deckCapacityMt}
                      onChange={(e) => {
                        const next = [...vesselsList];
                        next[idx] = { ...v, deckCapacityMt: parseInt(e.target.value, 10) || 0 };
                        setVesselsList(next);
                      }}
                      className="col-span-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono"
                      title="Deck Capacity MT"
                    />
                    <button
                      type="button"
                      onClick={() => setVesselsList(vesselsList.filter((x) => x.id !== v.id))}
                      className="col-span-1 flex justify-center text-rose-500 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'contractors' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                  Contractors & Service Companies Master List
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadMasterSampleExcel('contractors')}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Sample Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleMasterImport('contractors')}
                    className="inline-flex items-center gap-1 rounded border border-sky-400/60 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Import Excel / Clipboard
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setContractorsList([
                        ...contractorsList,
                        {
                          id: `c-${Date.now().toString(36)}`,
                          name: 'New Service Company',
                          discipline: 'Well Services',
                          focalContact: 'Focal Engineer',
                          phoneOrEmail: 'ops@contractor.local',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Contractor
                  </button>
                </div>
              </div>

              {masterImportNotice && (
                <div className="rounded border border-emerald-400/60 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  {masterImportNotice}
                </div>
              )}

              {renderMasterImportBox(
                'contractors',
                'Columns: Company Name | Discipline | Focal Contact | Phone / Email'
              )}

              <div className="space-y-2">
                {contractorsList.map((c, idx) => (
                  <div
                    key={c.id}
                    className="grid grid-cols-12 gap-2 items-center rounded border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/50 dark:bg-slate-900/40"
                  >
                    <input
                      type="text"
                      value={c.name}
                      onChange={(e) => {
                        const next = [...contractorsList];
                        next[idx] = { ...c, name: e.target.value };
                        setContractorsList(next);
                      }}
                      className="col-span-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                      placeholder="Company Name"
                    />
                    <input
                      type="text"
                      value={c.discipline}
                      onChange={(e) => {
                        const next = [...contractorsList];
                        next[idx] = { ...c, discipline: e.target.value };
                        setContractorsList(next);
                      }}
                      className="col-span-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                      placeholder="Discipline"
                    />
                    <input
                      type="text"
                      value={c.focalContact}
                      onChange={(e) => {
                        const next = [...contractorsList];
                        next[idx] = { ...c, focalContact: e.target.value };
                        setContractorsList(next);
                      }}
                      className="col-span-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                      placeholder="Focal Person"
                    />
                    <input
                      type="text"
                      value={c.phoneOrEmail}
                      onChange={(e) => {
                        const next = [...contractorsList];
                        next[idx] = { ...c, phoneOrEmail: e.target.value };
                        setContractorsList(next);
                      }}
                      className="col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                      placeholder="Contact"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setContractorsList(contractorsList.filter((x) => x.id !== c.id))
                      }
                      className="col-span-1 flex justify-center text-rose-500 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'equipment' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                  Equipment / BHA / Tubulars / Chemicals Master Catalog
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadMasterSampleExcel('equipment')}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Sample Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleMasterImport('equipment')}
                    className="inline-flex items-center gap-1 rounded border border-sky-400/60 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Import Excel / Clipboard
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEquipmentList([
                        ...equipmentList,
                        {
                          id: `eq-${Date.now().toString(36)}`,
                          code: `EQ-${equipmentList.length + 10}`,
                          name: 'New Tool / Material Item',
                          category: 'BHA / Directional',
                          unit: 'Each',
                          quantityOnHand: 1,
                          leadTimeDays: 2,
                          loadoutBase: 'Sample Supply Base',
                          whereabouts: 'Supply Base',
                          notes: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Equipment Item
                  </button>
                </div>
              </div>

              {masterImportNotice && (
                <div className="rounded border border-emerald-400/60 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  {masterImportNotice}
                </div>
              )}

              {renderMasterImportBox(
                'equipment',
                'Columns: Code | Item Name | Category | Unit | Qty | Lead Time (Days) | Loadout Base | Whereabouts'
              )}

              <div className="space-y-2">
                {equipmentList.map((eq, idx) => (
                  <div
                    key={eq.id}
                    className="grid grid-cols-12 gap-2 items-center rounded border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/50 dark:bg-slate-900/40"
                  >
                    <input
                      type="text"
                      value={eq.code}
                      onChange={(e) => {
                        const next = [...equipmentList];
                        next[idx] = { ...eq, code: e.target.value };
                        setEquipmentList(next);
                      }}
                      className="col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono"
                      placeholder="Code"
                    />
                    <input
                      type="text"
                      value={eq.name}
                      onChange={(e) => {
                        const next = [...equipmentList];
                        next[idx] = { ...eq, name: e.target.value };
                        setEquipmentList(next);
                      }}
                      className="col-span-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                      placeholder="Item Name"
                    />
                    <select
                      value={eq.category}
                      onChange={(e) => {
                        const next = [...equipmentList];
                        next[idx] = { ...eq, category: e.target.value as EquipmentCategory };
                        setEquipmentList(next);
                      }}
                      className="col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                    >
                      <option value="BHA / Directional">BHA / Directional</option>
                      <option value="Tubulars & Casing">Tubulars & Casing</option>
                      <option value="Mud & Chemicals">Mud & Chemicals</option>
                      <option value="Wellhead / BOP">Wellhead / BOP</option>
                      <option value="Wireline / Testing">Wireline / Testing</option>
                      <option value="Completion">Completion</option>
                      <option value="Deck / Containers">Deck / Containers</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      value={eq.leadTimeDays}
                      onChange={(e) => {
                        const next = [...equipmentList];
                        next[idx] = { ...eq, leadTimeDays: parseInt(e.target.value, 10) || 0 };
                        setEquipmentList(next);
                      }}
                      className="col-span-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono"
                      title="Lead Time (days)"
                    />
                    <select
                      value={eq.whereabouts}
                      onChange={(e) => {
                        const next = [...equipmentList];
                        next[idx] = {
                          ...eq,
                          whereabouts: e.target.value as EquipmentWhereabouts,
                        };
                        setEquipmentList(next);
                      }}
                      className="col-span-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                    >
                      <option value="Supply Base">Supply Base</option>
                      <option value="Quayside / Loadout Yard">Quayside / Loadout Yard</option>
                      <option value="Onboard Vessel">Onboard Vessel</option>
                      <option value="In Transit">In Transit</option>
                      <option value="On Rig Deck">On Rig Deck</option>
                      <option value="Downhole">Downhole</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setEquipmentList(equipmentList.filter((x) => x.id !== eq.id))
                      }
                      className="col-span-1 flex justify-center text-rose-500 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'data' && (
            <div className="space-y-5">
              {!isPaidUser && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>
                      <strong>Paid Subscription Required:</strong> Campaign Backup Import &amp; Export
                      (JSON) is disabled on Free accounts.
                    </span>
                  </div>
                  {onOpenSubscriptionModal && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSubscriptionModal();
                      }}
                      className="rounded bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer shrink-0"
                    >
                      Upgrade Plan
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 rounded border border-slate-200 dark:border-slate-800 p-4 bg-slate-50/50 dark:bg-slate-900/40">
                <button
                  type="button"
                  disabled={!isPaidUser}
                  onClick={handleExportJson}
                  title={
                    isPaidUser
                      ? 'Export full campaign backup JSON'
                      : 'Paid subscription required to export campaign backup JSON'
                  }
                  className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-medium hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isPaidUser ? <Download className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  Export Campaign JSON
                </button>

                {isPaidUser ? (
                  <label className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-medium hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Import Campaign JSON
                    <input type="file" accept=".json" onChange={handleImportFile} className="hidden" />
                  </label>
                ) : (
                  <button
                    type="button"
                    disabled
                    title="Paid subscription required to import campaign backup JSON"
                    className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-medium opacity-45 cursor-not-allowed"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Import Campaign JSON
                  </button>
                )}

                {!confirmClear ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1.5 rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear All Data (Clean Database)
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-2 rounded border border-rose-400 bg-rose-50 dark:bg-rose-950/60 px-3 py-1.5">
                    <span className="font-semibold text-rose-700 dark:text-rose-300">
                      Clear all activities, crew &amp; equipment?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onClearAllData();
                        setConfirmClear(false);
                        onClose();
                      }}
                      className="rounded bg-rose-600 px-2.5 py-1 font-bold text-white hover:bg-rose-500 cursor-pointer"
                    >
                      Yes, Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onPopulateSampleData();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 rounded border border-sky-400/50 bg-sky-500/10 px-3 py-2 font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Populate Sample Campaign (Demo Well X-01)
                </button>
              </div>
              {importError && <p className="text-rose-600">{importError}</p>}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <h4 className="font-semibold text-slate-900 dark:text-slate-100 mb-2">
                    Pending Offline Queue ({syncQueue.length})
                  </h4>
                  <div className="max-h-52 overflow-y-auto rounded border border-slate-200 dark:border-slate-800 p-2 space-y-1.5">
                    {syncQueue.length === 0 ? (
                      <p className="text-slate-400 p-2">All local edits are synchronized.</p>
                    ) : (
                      syncQueue.map((q) => (
                        <div key={q.id} className="border-b border-slate-100 dark:border-slate-800 pb-1">
                          <div className="font-medium">{q.summary}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {q.actionType} · {new Date(q.timestamp).toLocaleTimeString()}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                      Recent Sync Log ({syncLogs.length})
                    </h4>
                    {onClearSyncLogs && syncLogs.length > 0 && (
                      <button
                        type="button"
                        onClick={onClearSyncLogs}
                        className="text-[11px] font-medium text-slate-500 hover:text-rose-500 cursor-pointer"
                      >
                        Clear Log
                      </button>
                    )}
                  </div>
                  <div className="max-h-52 overflow-y-auto rounded border border-slate-200 dark:border-slate-800 p-2 space-y-1.5">
                    {syncLogs.length === 0 ? (
                      <p className="text-slate-400 p-2">No sync runs logged yet.</p>
                    ) : (
                      syncLogs.map((l) => (
                        <div key={l.id} className="border-b border-slate-100 dark:border-slate-800 pb-1">
                          <div className="font-medium">
                            {l.event} ({l.itemsProcessed} items)
                          </div>
                          <div className="text-[11px] text-slate-500">{l.details}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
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
            onClick={handleSaveAll}
            className="rounded bg-amber-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            Save Configuration
          </button>
        </div>
      </div>
    </div>
  );
};
