import React, { useState } from 'react';
import { ImagePlus, Save, Trash2, Upload, X } from 'lucide-react';
import { RigDetails } from '../types/operations';

interface BoardHeaderEditModalProps {
  rig: RigDetails;
  asOfDate: string;
  initialSection?: 'logo' | 'details';
  onSave: (rig: RigDetails, asOfDate: string) => void;
  onClose: () => void;
}

async function processLogoFileToDataUrl(file: File): Promise<string> {
  if (file.type === 'image/svg+xml' && file.size <= 40 * 1024) {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read SVG logo file.'));
      reader.readAsDataURL(file);
    });
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode uploaded image file.'));
      el.src = objectUrl;
    });

    const maxW = 320;
    const maxH = 140;
    const scale = Math.min(1, maxW / Math.max(1, img.width), maxH / Math.max(1, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable to optimize logo.');
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length <= 120_000) return pngUrl;
    return canvas.toDataURL('image/webp', 0.85);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const BoardHeaderEditModal: React.FC<BoardHeaderEditModalProps> = ({
  rig,
  asOfDate,
  initialSection = 'details',
  onSave,
  onClose,
}) => {
  const [form, setForm] = useState<RigDetails>({ ...rig });
  const [boardDate, setBoardDate] = useState(asOfDate);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [isProcessingLogo, setIsProcessingLogo] = useState(false);

  const handleLogoSelected = async (file: File) => {
    setLogoError(null);
    setIsProcessingLogo(true);
    try {
      const dataUrl = await processLogoFileToDataUrl(file);
      setForm((prev) => ({ ...prev, companyLogoDataUrl: dataUrl }));
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Unable to process uploaded logo.');
    } finally {
      setIsProcessingLogo(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(form, boardDate || asOfDate);
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1724] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B111A]">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {initialSection === 'logo'
                ? 'Company Logo & Board Header Details'
                : 'Edit Lookahead Board Header & Rig Details'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Changes update the Lookahead Board, print PDF layout, and synced cloud campaign directly.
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

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* Company Logo Upload Section */}
          <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-24 h-16 rounded border border-slate-300 dark:border-slate-700 bg-white flex items-center justify-center overflow-hidden p-1.5 shrink-0">
                  {form.companyLogoDataUrl ? (
                    <img
                      src={form.companyLogoDataUrl}
                      alt={form.operatorName || 'Company Logo'}
                      referrerPolicy="no-referrer"
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center text-slate-400">
                      <ImagePlus className="w-5 h-5" />
                      <span className="text-[9px] mt-0.5 font-medium">No Logo</span>
                    </div>
                  )}
                </div>
                <div>
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    Operator / Company Logo
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    PNG, JPG, WebP, or SVG. Automatically optimized for board print PDF &amp; cloud sync.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-amber-400 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {isProcessingLogo
                    ? 'Optimizing...'
                    : form.companyLogoDataUrl
                      ? 'Replace Logo'
                      : 'Upload Logo'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleLogoSelected(f);
                      e.target.value = '';
                    }}
                  />
                </label>

                {form.companyLogoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, companyLogoDataUrl: undefined }))}
                    className="inline-flex items-center gap-1 rounded border border-rose-300 dark:border-rose-800 px-2.5 py-1.5 font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                )}
              </div>
            </div>

            {logoError && (
              <div className="mt-2 rounded border border-rose-300 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-300">
                {logoError}
              </div>
            )}
          </div>

          {/* Board Header Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Operator / Company Name
              </label>
              <input
                type="text"
                value={form.operatorName}
                onChange={(e) => setForm({ ...form, operatorName: e.target.value })}
                placeholder="e.g., Apex Offshore Energy"
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Rig Name
              </label>
              <input
                type="text"
                value={form.rigName}
                onChange={(e) => setForm({ ...form, rigName: e.target.value })}
                placeholder="e.g., Rig Vanguard IV"
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Well Name / Pad ID
              </label>
              <input
                type="text"
                value={form.wellId}
                onChange={(e) => setForm({ ...form, wellId: e.target.value })}
                placeholder="e.g., Kestrel-B 204"
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Board As-Of Date
              </label>
              <input
                type="date"
                value={boardDate}
                onChange={(e) => setBoardDate(e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Initial POB
              </label>
              <input
                type="number"
                min="0"
                value={form.openingPob}
                onChange={(e) =>
                  setForm({ ...form, openingPob: Math.max(0, parseInt(e.target.value, 10) || 0) })
                }
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Maximum Beds on Rig (POB Capacity)
              </label>
              <input
                type="number"
                min="0"
                value={form.pobCapacity}
                onChange={(e) =>
                  setForm({ ...form, pobCapacity: Math.max(0, parseInt(e.target.value, 10) || 0) })
                }
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Chopper Day Schedule
              </label>
              <input
                type="text"
                value={form.chopperScheduleLabel}
                onChange={(e) => setForm({ ...form, chopperScheduleLabel: e.target.value })}
                placeholder="e.g., Monday"
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                FCB Day Schedule
              </label>
              <input
                type="text"
                value={form.fcbScheduleLabel}
                onChange={(e) => setForm({ ...form, fcbScheduleLabel: e.target.value })}
                placeholder="e.g., Wed, Fri, Sunday"
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                DSV Name(s)
              </label>
              <input
                type="text"
                value={form.dsvNames}
                onChange={(e) => setForm({ ...form, dsvNames: e.target.value })}
                placeholder="e.g., Alex Mercer / Jordan Vance"
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                MatCo Name
              </label>
              <input
                type="text"
                value={form.matCoName}
                onChange={(e) => setForm({ ...form, matCoName: e.target.value })}
                placeholder="e.g., Morgan Lee"
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>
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
            type="submit"
            disabled={isProcessingLogo}
            className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save &amp; Update Board
          </button>
        </div>
      </form>
    </div>
  );
};
