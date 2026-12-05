import React, { useEffect, useState } from 'react';
import { ClipboardPaste, Eraser, Table } from 'lucide-react';
import { parseClipboardTable } from '../utils/excelImportUtils';

interface SpreadsheetPasteBoxProps {
  title?: string;
  formatHint: string;
  initialText?: string;
  onParsed: (result: {
    headers: string[];
    rows: Record<string, unknown>[];
    hasHeaderRow?: boolean;
    columnSamples?: Record<string, string>;
  }) => void;
}

export const SpreadsheetPasteBox: React.FC<SpreadsheetPasteBoxProps> = ({
  title = 'Paste Directly from Excel / Google Sheets Clipboard',
  formatHint,
  initialText,
  onParsed,
}) => {
  const [rawText, setRawText] = useState(initialText || '');
  const [hasHeaderRow, setHasHeaderRow] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [parsedSummary, setParsedSummary] = useState<string | null>(null);

  const runParse = (text: string, headerMode: boolean | 'auto') => {
    setErrorMsg(null);
    if (!text.trim()) {
      setErrorMsg('Clipboard box is empty. Copy cells from Excel and press Ctrl+V / Cmd+V.');
      setParsedSummary(null);
      return;
    }
    const parsed = parseClipboardTable(text, headerMode);
    setHasHeaderRow(parsed.hasHeaderRow);
    if (parsed.rows.length === 0) {
      setErrorMsg('No data rows detected. Include at least one data row (or uncheck "First row contains column headers").');
      setParsedSummary(null);
      return;
    }
    setParsedSummary(
      `Parsed ${parsed.rows.length} data row(s) across ${parsed.headers.length} column(s) (${
        parsed.hasHeaderRow ? 'Row 1 used as headers' : 'Row 1 preserved as data'
      }).`
    );
    onParsed(parsed);
  };

  useEffect(() => {
    if (initialText && initialText.trim()) {
      setRawText(initialText);
      runParse(initialText, 'auto');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialText]);

  const handleReadClipboard = async () => {
    setErrorMsg(null);
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      setErrorMsg('Browser clipboard API unavailable here. Click inside the box and press Ctrl+V / Cmd+V.');
      return;
    }
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setErrorMsg('Your system clipboard is empty.');
        return;
      }
      setRawText(clip);
      runParse(clip, 'auto');
    } catch {
      setErrorMsg('Clipboard permission blocked by browser. Click inside the box and press Ctrl+V / Cmd+V.');
    }
  };

  return (
    <div className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Table className="w-3.5 h-3.5 text-amber-500" />
            {title}
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {formatHint}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => void handleReadClipboard()}
            className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-amber-500" />
            Paste from Clipboard
          </button>
          {rawText && (
            <button
              type="button"
              onClick={() => {
                setRawText('');
                setErrorMsg(null);
                setParsedSummary(null);
              }}
              className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Eraser className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>

      <textarea
        rows={5}
        value={rawText}
        onChange={(e) => setRawText(e.target.value)}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData('text/plain') || e.clipboardData.getData('text');
          if (pasted) {
            e.preventDefault();
            setRawText(pasted);
            runParse(pasted, 'auto');
          }
        }}
        placeholder="Click here and press Ctrl+V (or Cmd+V) directly after copying cells from Excel or Google Sheets..."
        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
      />

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={hasHeaderRow}
            onChange={(e) => {
              const checked = e.target.checked;
              setHasHeaderRow(checked);
              if (rawText.trim()) runParse(rawText, checked);
            }}
          />
          First row contains column headers (uncheck to import Row 1 as an operation)
        </label>

        <button
          type="button"
          onClick={() => runParse(rawText, hasHeaderRow)}
          className="rounded bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
        >
          Parse Pasted Table
        </button>
      </div>

      {errorMsg && (
        <div className="rounded border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-1.5 text-[11px] text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {parsedSummary && (
        <div className="rounded border border-emerald-400/60 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
          {parsedSummary}
        </div>
      )}
    </div>
  );
};
