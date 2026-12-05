import { jsPDF } from 'jspdf';
import { computeLookaheadWindow, LookaheadDayView } from '../engine/lookaheadEngine';
import {
  CampaignState,
  CrewGroupTone,
  LookaheadHorizon,
  PobMovement,
  WeatherRating,
} from '../types/operations';
import {
  formatDashDate,
  formatLongDayColumnHeader,
  minutesToHHMM,
} from './dateUtils';

export type PdfPrintColorMode = 'bw' | 'color';

type RGB = [number, number, number];

const COLOR_TEAL_HEADER: RGB = [0, 112, 150];
const COLOR_TEAL_TODAY: RGB = [0, 90, 122];
const COLOR_BAND_BAR: RGB = [0, 130, 155];
const COLOR_BORDER: RGB = [148, 163, 184];
const COLOR_BORDER_BLACK: RGB = [30, 41, 59];
const COLOR_BORDER_LIGHT: RGB = [203, 213, 225];
const COLOR_TEXT_DARK: RGB = [15, 23, 42];
const COLOR_TEXT_BLACK: RGB = [0, 0, 0];
const COLOR_TEXT_MUTED: RGB = [71, 85, 105];
const COLOR_WHITE: RGB = [255, 255, 255];
const COLOR_BW_SHADE: RGB = [241, 245, 249]; // Light 6% gray header tint for crisp black toner readability

function weatherPdfColors(rating: WeatherRating, isBw: boolean): { bg: RGB; fg: RGB } {
  if (isBw) {
    return { bg: COLOR_WHITE, fg: COLOR_TEXT_BLACK };
  }
  switch (rating) {
    case 'Good':
      return { bg: [0, 176, 80], fg: [255, 255, 255] };
    case 'Marginal-Good':
      return { bg: [146, 208, 80], fg: [15, 23, 42] };
    case 'Marginal':
      return { bg: [255, 255, 0], fg: [15, 23, 42] };
    case 'Marginal-Bad':
      return { bg: [255, 192, 0], fg: [15, 23, 42] };
    case 'Bad':
      return { bg: [255, 0, 0], fg: [255, 255, 255] };
  }
}

function vesselToneColors(
  tone: 'cyan' | 'yellow' | 'green' | 'neutral',
  isBw: boolean
): { bg: RGB; fg: RGB } {
  if (isBw) {
    return { bg: COLOR_WHITE, fg: COLOR_TEXT_BLACK };
  }
  switch (tone) {
    case 'cyan':
      return { bg: [0, 176, 240], fg: [15, 23, 42] };
    case 'yellow':
      return { bg: [226, 239, 218], fg: [15, 23, 42] };
    case 'green':
      return { bg: [169, 208, 142], fg: [15, 23, 42] };
    default:
      return { bg: [241, 245, 249], fg: [15, 23, 42] };
  }
}

function crewToneColors(tone: CrewGroupTone, isBw: boolean): { bg: RGB; fg: RGB } {
  if (isBw) {
    return { bg: COLOR_BW_SHADE, fg: COLOR_TEXT_BLACK };
  }
  switch (tone) {
    case 'green':
      return { bg: [0, 176, 80], fg: [255, 255, 255] };
    case 'blue':
      return { bg: [0, 112, 192], fg: [255, 255, 255] };
    case 'red':
      return { bg: [255, 59, 48], fg: [255, 255, 255] };
    case 'cyan':
      return { bg: [0, 176, 240], fg: [15, 23, 42] };
  }
}

/**
 * Normalizes Unicode characters (fractions like ⅝ -> 5/8, ⅜ -> 3/8, arrows,
 * math symbols, smart quotes, dashes, non-breaking spaces, tabs) to clean
 * WinAnsi-safe text so jsPDF Type1 fonts never render garbled byte pairs like "!]"
 */
export function sanitizePdfText(raw: string | undefined | null): string {
  if (!raw) return '';
  const mapped = String(raw)
    // Vulgar fractions common in casing/pipe specs (e.g. 9⅝" -> 9-5/8" or 9 5/8")
    .replace(/\u215B/g, ' 1/8')
    .replace(/\u215C/g, ' 3/8')
    .replace(/\u215D/g, ' 5/8')
    .replace(/\u215E/g, ' 7/8')
    .replace(/\u2153/g, ' 1/3')
    .replace(/\u2154/g, ' 2/3')
    .replace(/\u2155/g, ' 1/5')
    .replace(/\u2156/g, ' 2/5')
    .replace(/\u2157/g, ' 3/5')
    .replace(/\u2158/g, ' 4/5')
    .replace(/\u2159/g, ' 1/6')
    .replace(/\u215A/g, ' 5/6')
    .replace(/\u00BC/g, ' 1/4')
    .replace(/\u00BD/g, ' 1/2')
    .replace(/\u00BE/g, ' 3/4')
    .replace(/\u2044/g, '/')
    // Arrows & math operators
    .replace(/[\u2192\u2794\u279C\u27A1]/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2194/g, '<->')
    .replace(/\u21D2/g, '=>')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u2260/g, '!=')
    .replace(/\u2248/g, '~')
    .replace(/\u00B1/g, '+/-')
    .replace(/\u00D7/g, 'x')
    .replace(/\u00F7/g, '/')
    .replace(/\u00B0/g, ' deg')
    .replace(/\u2032/g, "'")
    .replace(/\u2033/g, '"')
    // Dashes, quotes, ellipses, bullets
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u2023\u25AA\u25CF\u25CB\u25A0\u2713\u2714]/g, '-')
    // Whitespace & invisible control characters
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000\t]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\r\n?/g, '\n');

  // Strip any remaining characters outside printable ASCII / basic Latin-1 that Type1 WinAnsi can't encode cleanly
  let safe = '';
  for (let i = 0; i < mapped.length; i++) {
    const code = mapped.charCodeAt(i);
    if (code === 10 || (code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      safe += mapped[i];
    }
  }
  return safe.replace(/ {2,}/g, ' ').trim();
}

interface PdfFontTier {
  fontPt: number;
  lineH: number;
}

const PDF_FONT_TIERS: PdfFontTier[] = [
  { fontPt: 6.2, lineH: 2.48 },
  { fontPt: 5.6, lineH: 2.25 },
  { fontPt: 5.0, lineH: 2.02 },
  { fontPt: 4.5, lineH: 1.82 },
  { fontPt: 4.0, lineH: 1.64 },
  { fontPt: 3.6, lineH: 1.48 },
];

interface PdfSliceLayout {
  title: string;
  lines: string[];
  fontPt: number;
  lineH: number;
  textBlockH: number;
}

function detectImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' | null {
  const lower = dataUrl.slice(0, 48).toLowerCase();
  if (lower.includes('image/png')) return 'PNG';
  if (lower.includes('image/jpeg') || lower.includes('image/jpg')) return 'JPEG';
  if (lower.includes('image/webp')) return 'WEBP';
  return null;
}

function sanitizeFilenamePart(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

/**
 * Wraps sanitized text strictly inside `maxWidthMm` using jsPDF's active font metrics.
 * Splits any stubborn unbroken tokens character-by-character so NO line crosses its column boundary.
 */
function wrapTextStrictlyToWidth(
  doc: jsPDF,
  rawText: string,
  maxWidthMm: number
): string[] {
  const clean = sanitizePdfText(rawText);
  if (!clean) return [''];
  const safeMaxW = Math.max(4, maxWidthMm);
  const paragraphs = clean.split('\n');
  const out: string[] = [];

  for (const para of paragraphs) {
    const trimmedPara = para.trim();
    if (!trimmedPara) continue;
    const initialLines = doc.splitTextToSize(trimmedPara, safeMaxW) as string[];
    for (const line of initialLines) {
      if (doc.getTextWidth(line) <= safeMaxW) {
        out.push(line);
        continue;
      }
      let current = '';
      for (const ch of line) {
        const candidate = current + ch;
        if (current.length > 0 && doc.getTextWidth(candidate) > safeMaxW) {
          out.push(current);
          current = ch;
        } else {
          current = candidate;
        }
      }
      if (current.length > 0) {
        out.push(current);
      }
    }
  }

  return out.length > 0 ? out : [''];
}

function withClipRect(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  drawFn: () => void
) {
  if (w <= 0 || h <= 0) return;
  doc.saveGraphicsState();
  doc.rect(x, y, w, h, null);
  doc.clip();
  doc.discardPath();
  try {
    drawFn();
  } finally {
    doc.restoreGraphicsState();
  }
}

export function exportLookaheadToPdf(
  state: CampaignState,
  horizon: LookaheadHorizon,
  colorMode: PdfPrintColorMode = 'bw',
  onlyPageIndex?: number
): string {
  const isBw = colorMode === 'bw';

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = 297;
  const pageH = 210;
  const margin = 5;
  const boardX = margin;
  const boardY = margin;
  const boardW = pageW - margin * 2; // 287mm
  const boardH = pageH - margin * 2; // 200mm

  const windowDays = computeLookaheadWindow(state, horizon, 0);
  const maxPobNextWindow = windowDays.reduce(
    (max, d) => Math.max(max, d.pob?.closingPob ?? 0),
    0
  );
  const weatherMap = new Map(state.dailyWeather.map((w) => [w.date, w.rating]));

  const allPages: LookaheadDayView[][] = [];
  for (let i = 0; i < windowDays.length; i += 7) {
    allPages.push(windowDays.slice(i, i + 7));
  }

  const targetPages =
    typeof onlyPageIndex === 'number' && allPages[onlyPageIndex]
      ? [allPages[onlyPageIndex]]
      : allPages;

  const lineBorderColor = isBw ? COLOR_BORDER_BLACK : COLOR_BORDER;
  const textPrimary = isBw ? COLOR_TEXT_BLACK : COLOR_TEXT_DARK;
  const textSecondary = isBw ? COLOR_TEXT_BLACK : COLOR_TEXT_MUTED;

  targetPages.forEach((days, pageIdx) => {
    if (pageIdx > 0) {
      doc.addPage('a4', 'landscape');
    }

    const numDays = Math.max(1, days.length);
    const colW = boardW / numDays;
    const gutterW = 7.2;
    const boxMarginLeft = 0.35;
    const boxMarginRight = 0.35;
    const boxPadX = 0.7;
    const boxWNominal = colW - gutterW - boxMarginLeft - boxMarginRight;
    const blockInnerW = Math.max(12, boxWNominal - boxPadX * 2 - 0.35);

    // 1. Compute adaptive 24h row heights & strictly bounded wrapping for this 7-day page
    const baseHourMm = 3.05;
    const maxHourMm = 36.0;
    const hourHeights = Array(24).fill(baseHourMm);
    const sliceLayouts = new Map<string, PdfSliceLayout>();

    for (const day of days) {
      day.daySlices.forEach((slice, sIdx) => {
        const key = `${day.date}::${slice.activityId}::${sIdx}`;
        const cleanTitle = sanitizePdfText(slice.title) || 'Operation';
        const isWeather =
          slice.rowKind === 'weather' || slice.status === 'Delayed/Contingency';
        const displayTitle = isBw && isWeather ? `[WX] ${cleanTitle}` : cleanTitle;

        const startMin = Math.max(0, Math.min(1440, slice.startMinuteOnDay));
        const endMin = Math.max(startMin + 1, Math.min(1440, slice.endMinuteOnDay));
        const spanMin = endMin - startMin;
        const naturalMm = (spanMin / 60) * baseHourMm;

        let chosenTier = PDF_FONT_TIERS[PDF_FONT_TIERS.length - 1];
        let chosenLines: string[] = [displayTitle];

        doc.setFont('helvetica', 'bold');
        for (const tier of PDF_FONT_TIERS) {
          doc.setFontSize(tier.fontPt);
          const wrapped = wrapTextStrictlyToWidth(doc, displayTitle, blockInnerW);
          chosenTier = tier;
          chosenLines = wrapped;
          if (wrapped.length * tier.lineH + 1.0 <= naturalMm) {
            break;
          }
        }

        // If still taller than natural slot, prefer legible 5.0pt / 4.5pt and expand hour rows
        if (chosenLines.length * chosenTier.lineH + 1.0 > naturalMm) {
          const readableTier =
            chosenLines.length > 5 ? PDF_FONT_TIERS[3] : PDF_FONT_TIERS[2];
          doc.setFontSize(readableTier.fontPt);
          chosenLines = wrapTextStrictlyToWidth(doc, displayTitle, blockInnerW);
          chosenTier = readableTier;
        }

        const textBlockH = chosenLines.length * chosenTier.lineH;
        sliceLayouts.set(key, {
          title: displayTitle,
          lines: chosenLines,
          fontPt: chosenTier.fontPt,
          lineH: chosenTier.lineH,
          textBlockH,
        });

        const requiredSliceMm = textBlockH + 1.5;
        if (requiredSliceMm > naturalMm) {
          const scaleFactor = 60 / Math.max(15, spanMin);
          const neededPerHour = Math.min(maxHourMm, requiredSliceMm * scaleFactor);
          const firstHr = Math.min(23, Math.floor(startMin / 60));
          const lastHr = Math.min(23, Math.floor((endMin - 1) / 60));
          for (let h = firstHr; h <= lastHr; h++) {
            if (neededPerHour > hourHeights[h]) {
              hourHeights[h] = neededPerHour;
            }
          }
        }
      });
    }

    // 2. Measure lower band content heights strictly within colW (left-aligned)
    const bandPadX = 0.9;
    const bandTextW = Math.max(12, colW - bandPadX * 2 - 0.3);
    const onOffW = 4.5;
    const crewTextW = Math.max(10, colW - onOffW * 2 - 1.8);

    let maxEqToRigH = 7.0;
    let maxEqFromRigH = 6.5;
    let maxVesselsH = 5.0;
    let maxCrewBodyH = 13.0;

    const eqToRigRendered = new Map<
      string,
      { isStandby: boolean; vesselLines: string[]; lines: string[] }[]
    >();
    const eqFromRigRendered = new Map<
      string,
      { bannerTone: 'green' | 'blue'; vesselLines: string[]; lines: string[] }[]
    >();
    const vesselsRendered = new Map<
      string,
      { lines: string[]; tone: 'cyan' | 'yellow' | 'green' | 'neutral' }[]
    >();
    const crewRendered = new Map<
      string,
      {
        groupName: string;
        tone: CrewGroupTone;
        groupLines: string[];
        rows: { mob: number; demob: number; roleLines: string[] }[];
      }[]
    >();

    for (const day of days) {
      const toRig = state.equipmentTransfers.filter(
        (e) => e.date === day.date && e.direction === 'TO_RIG'
      );
      let toH = 0.8;
      const toParsed = toRig.map((item) => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.0);
        const vesselLines = item.isStandbyHighlight
          ? []
          : wrapTextStrictlyToWidth(doc, item.vesselName || '', bandTextW);
        doc.setFont('helvetica', item.isStandbyHighlight ? 'bold' : 'normal');
        doc.setFontSize(5.0);
        const lines = wrapTextStrictlyToWidth(doc, item.packageDescription || '', bandTextW);
        if (item.isStandbyHighlight) {
          toH += lines.length * 2.15 + 1.3;
        } else {
          toH += Math.max(2.7, vesselLines.length * 2.1 + 0.6) + lines.length * 2.15 + 1.1;
        }
        return {
          isStandby: Boolean(item.isStandbyHighlight),
          vesselLines,
          lines,
        };
      });
      eqToRigRendered.set(day.date, toParsed);
      if (toRig.length > 0) maxEqToRigH = Math.max(maxEqToRigH, toH);

      const fromRig = state.equipmentTransfers.filter(
        (e) => e.date === day.date && e.direction === 'FROM_RIG'
      );
      let fromH = 0.8;
      const fromParsed = fromRig.map((item) => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.0);
        const vesselLines = wrapTextStrictlyToWidth(doc, item.vesselName || '', bandTextW);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.0);
        const lines = wrapTextStrictlyToWidth(doc, item.packageDescription || '', bandTextW);
        fromH += Math.max(2.7, vesselLines.length * 2.1 + 0.6) + lines.length * 2.15 + 1.1;
        return {
          bannerTone: (item.bannerTone === 'blue' ? 'blue' : 'green') as 'green' | 'blue',
          vesselLines,
          lines,
        };
      });
      eqFromRigRendered.set(day.date, fromParsed);
      if (fromRig.length > 0) maxEqFromRigH = Math.max(maxEqFromRigH, fromH);

      const dayVessels = state.dailyVesselPlacements.filter((v) => v.date === day.date);
      let vH = 0.6;
      const vParsed = dayVessels.map((vp) => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.9);
        const lines = wrapTextStrictlyToWidth(doc, vp.statusText || '', bandTextW);
        vH += Math.max(2.9, lines.length * 2.05 + 0.8);
        return { lines, tone: vp.tone };
      });
      vesselsRendered.set(day.date, vParsed);
      if (dayVessels.length > 0) {
        maxVesselsH = Math.max(maxVesselsH, vH);
      }

      const dayCrews = state.pobMovements.filter((p) => p.date === day.date);
      const groups = Array.from(
        dayCrews.reduce((map, entry) => {
          const list = map.get(entry.routeGroup) || [];
          list.push(entry);
          map.set(entry.routeGroup, list);
          return map;
        }, new Map<string, PobMovement[]>())
      );
      let crewH = 0.6;
      const crewParsed = groups.map(([groupName, items]) => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.9);
        const gLines = wrapTextStrictlyToWidth(doc, groupName, bandTextW);
        crewH += gLines.length * 2.1 + 0.9;
        const rows = items.map((item) => {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(4.9);
          const rLines = wrapTextStrictlyToWidth(doc, item.roleDiscipline || '', crewTextW);
          crewH += Math.max(2.8, rLines.length * 2.0 + 0.85);
          return {
            mob: item.mobCount,
            demob: item.demobCount,
            roleLines: rLines,
          };
        });
        return {
          groupName,
          tone: items[0]?.groupTone || 'green',
          groupLines: gLines,
          rows,
        };
      });
      crewRendered.set(day.date, crewParsed);
      if (groups.length > 0) maxCrewBodyH = Math.max(maxCrewBodyH, crewH + 0.7);
    }

    // 3. Fit everything strictly onto 1 A4 landscape page (<= 200mm),
    // trimming empty hours/bands FIRST before touching expanded operation rows
    const headerH = 19.5;
    const dayHeaderH = 4.3;
    const bandBarH = 3.1;
    const weatherValH = 3.5;
    const pobSummaryH = 4.0;
    const dayFooterH = 3.8;

    const fixedBandsH =
      headerH +
      dayHeaderH +
      bandBarH + // Eq To Rig bar
      bandBarH + // Weather bar
      weatherValH +
      bandBarH + // Eq From Rig bar
      bandBarH + // Vessels bar
      bandBarH + // Crewchange bar
      pobSummaryH +
      dayFooterH;

    let rawGridH = hourHeights.reduce((sum, h) => sum + h, 0);
    let rawDynamicBandsH = maxEqToRigH + maxEqFromRigH + maxVesselsH + maxCrewBodyH;
    let totalRawH = fixedBandsH + rawGridH + rawDynamicBandsH;

    // Step 3a: Compress unexpanded empty hour rows & empty band padding first
    if (totalRawH > boardH) {
      const minEmptyHour = 1.75;
      for (let h = 0; h < 24; h++) {
        if (hourHeights[h] <= baseHourMm + 0.01) {
          hourHeights[h] = minEmptyHour;
        }
      }
      maxEqToRigH = Math.max(3.8, maxEqToRigH - 2.0);
      maxEqFromRigH = Math.max(3.8, maxEqFromRigH - 2.0);
      maxVesselsH = Math.max(3.4, maxVesselsH - 1.0);
      maxCrewBodyH = Math.max(7.5, maxCrewBodyH - 3.5);
      rawGridH = hourHeights.reduce((sum, h) => sum + h, 0);
      rawDynamicBandsH = maxEqToRigH + maxEqFromRigH + maxVesselsH + maxCrewBodyH;
      totalRawH = fixedBandsH + rawGridH + rawDynamicBandsH;
    }

    // Step 3b: Uniform vertical compression factor if content is still dense
    const vScale = totalRawH > boardH ? (boardH - 0.5) / totalRawH : 1.0;

    const sHeaderH = headerH * Math.min(1, vScale * 1.05);
    const sDayHeaderH = dayHeaderH * vScale;
    const sBandBarH = bandBarH * vScale;
    const sWeatherValH = weatherValH * vScale;
    const sPobSummaryH = pobSummaryH * vScale;
    const sDayFooterH = dayFooterH * vScale;
    const sHourHeights = hourHeights.map((h) => h * vScale);
    const sEqToRigH = maxEqToRigH * vScale;
    const sEqFromRigH = maxEqFromRigH * vScale;
    const sVesselsH = maxVesselsH * vScale;
    const sCrewBodyH = maxCrewBodyH * vScale;

    const hourOffsets: number[] = [0];
    for (let h = 0; h < 24; h++) {
      hourOffsets.push(hourOffsets[h] + sHourHeights[h]);
    }
    const gridTotalH = hourOffsets[24];
    const minuteToY = (minute: number): number => {
      const m = Math.max(0, Math.min(1440, minute));
      if (m >= 1440) return gridTotalH;
      const h = Math.min(23, Math.floor(m / 60));
      const rem = m - h * 60;
      return hourOffsets[h] + (rem / 60) * sHourHeights[h];
    };

    const actualBoardH =
      sHeaderH +
      sDayHeaderH +
      gridTotalH +
      sBandBarH +
      sEqToRigH +
      sBandBarH +
      sWeatherValH +
      sBandBarH +
      sEqFromRigH +
      sBandBarH +
      sVesselsH +
      sBandBarH +
      sCrewBodyH +
      sPobSummaryH +
      sDayFooterH;

    // Outer white background & crisp border
    doc.setFillColor(...COLOR_WHITE);
    doc.rect(boardX, boardY, boardW, actualBoardH, 'F');
    doc.setDrawColor(...lineBorderColor);
    doc.setLineWidth(0.3);
    doc.rect(boardX, boardY, boardW, actualBoardH, 'S');

    // --- HEADER BLOCK ---
    doc.setTextColor(...textPrimary);
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(11);
    doc.text(`${horizon} DAYS LOOKAHEAD`, boardX + boardW / 2, boardY + 4.2, {
      align: 'center',
    });

    doc.setFontSize(8);
    const rigLabel = sanitizePdfText(state.rig.rigName) || 'Rig Name';
    doc.text(rigLabel, boardX + boardW / 2, boardY + 7.5, { align: 'center' });

    // Logo box
    const logoX = boardX + 2.5;
    const logoY = boardY + 8.4;
    const logoW = 16;
    const logoH = Math.max(7.5, sHeaderH - 9.8);
    doc.setFillColor(...COLOR_WHITE);
    doc.setDrawColor(...lineBorderColor);
    doc.setLineWidth(0.2);
    doc.rect(logoX, logoY, logoW, logoH, 'FD');

    let logoDrawn = false;
    if (state.rig.companyLogoDataUrl) {
      const fmt = detectImageFormat(state.rig.companyLogoDataUrl);
      if (fmt) {
        try {
          doc.addImage(
            state.rig.companyLogoDataUrl,
            fmt,
            logoX + 1,
            logoY + 0.6,
            logoW - 2,
            logoH - 3.0,
            undefined,
            'FAST'
          );
          logoDrawn = true;
        } catch {
          logoDrawn = false;
        }
      }
    }
    if (!logoDrawn) {
      if (isBw) {
        doc.setDrawColor(...COLOR_TEXT_BLACK);
        doc.circle(logoX + logoW / 2, logoY + logoH / 2 - 1.1, 1.7, 'S');
      } else {
        doc.setFillColor(0, 140, 140);
        doc.circle(logoX + logoW / 2, logoY + logoH / 2 - 1.1, 1.8, 'F');
      }
    }
    if (state.rig.operatorName) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.7);
      doc.setTextColor(...textPrimary);
      const opLines = wrapTextStrictlyToWidth(doc, state.rig.operatorName, logoW - 1.2);
      doc.text(opLines[0], logoX + logoW / 2, logoY + logoH - 0.9, { align: 'center' });
    }

    // Left Meta (Well Name, Date, Initial POB)
    const leftMetaX = logoX + logoW + 3;
    const row1Y = boardY + 10.9;
    const row2Y = boardY + 14.1;
    const row3Y = boardY + 17.4;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(...textSecondary);
    doc.text('Well Name:', leftMetaX, row1Y);
    doc.text('Date:', leftMetaX, row2Y);
    doc.text('Initial POB:', leftMetaX, row3Y);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...textPrimary);
    doc.text(sanitizePdfText(state.rig.wellId) || '-', leftMetaX + 16, row1Y);
    doc.text(formatDashDate(state.project.asOfDate), leftMetaX + 16, row2Y);

    if (isBw) {
      doc.setFillColor(...COLOR_BW_SHADE);
      doc.setDrawColor(...COLOR_TEXT_BLACK);
    } else {
      doc.setFillColor(217, 225, 242);
      doc.setDrawColor(100, 116, 139);
    }
    doc.rect(leftMetaX + 15.5, row3Y - 2.5, 11, 3.3, 'FD');
    doc.text(String(state.rig.openingPob), leftMetaX + 21, row3Y, { align: 'center' });

    // Center Meta
    const midLeftX = boardX + 94;
    const midRightX = boardX + 148;
    doc.setFontSize(6.4);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...textPrimary);
    doc.text('Maximum beds on rig:', midLeftX, row1Y);
    doc.text(String(state.rig.pobCapacity), midLeftX + 34, row1Y);

    doc.text(`Max POB next ${horizon} days:`, midLeftX, row2Y + 1.0);
    if (!isBw && maxPobNextWindow > state.rig.pobCapacity) {
      doc.setTextColor(220, 38, 38);
    }
    doc.text(
      maxPobNextWindow > state.rig.pobCapacity && isBw
        ? `${maxPobNextWindow} (!)`
        : String(maxPobNextWindow),
      midLeftX + 34,
      row2Y + 1.0
    );
    doc.setTextColor(...textPrimary);

    doc.text('Chopper Day:', midRightX, row1Y);
    doc.setFont('helvetica', 'normal');
    doc.text(sanitizePdfText(state.rig.chopperScheduleLabel) || '-', midRightX + 19, row1Y);

    doc.setFont('helvetica', 'bold');
    doc.text('FCB Day:', midRightX, row2Y + 1.0);
    doc.setFont('helvetica', 'normal');
    doc.text(sanitizePdfText(state.rig.fcbScheduleLabel) || '-', midRightX + 19, row2Y + 1.0);

    // Right Meta (DSV, MatCo)
    const rightMetaX = boardX + boardW - 60;
    doc.setFont('helvetica', 'bold');
    doc.text('DSV :', rightMetaX, row1Y);
    doc.text(sanitizePdfText(state.rig.dsvNames) || '-', rightMetaX + 12, row1Y);
    doc.text('MatCo :', rightMetaX, row2Y + 1.0);
    doc.text(sanitizePdfText(state.rig.matCoName) || '-', rightMetaX + 12, row2Y + 1.0);

    // Header bottom divider
    const colsTopY = boardY + sHeaderH;
    doc.setDrawColor(...lineBorderColor);
    doc.setLineWidth(0.28);
    doc.line(boardX, colsTopY, boardX + boardW, colsTopY);

    // --- 7 DAY COLUMNS ---
    const gridTopY = colsTopY + sDayHeaderH;
    const eqToRigBarY = gridTopY + gridTotalH;
    const eqToRigBodyY = eqToRigBarY + sBandBarH;
    const weatherBarY = eqToRigBodyY + sEqToRigH;
    const weatherBodyY = weatherBarY + sBandBarH;
    const eqFromRigBarY = weatherBodyY + sWeatherValH;
    const eqFromRigBodyY = eqFromRigBarY + sBandBarH;
    const vesselsBarY = eqFromRigBodyY + sEqFromRigH;
    const vesselsBodyY = vesselsBarY + sBandBarH;
    const crewBarY = vesselsBodyY + sVesselsH;
    const crewBodyY = crewBarY + sBandBarH;
    const pobSummaryY = crewBodyY + sCrewBodyH;
    const dayFooterY = pobSummaryY + sPobSummaryH;

    days.forEach((day, dIdx) => {
      const colX = boardX + dIdx * colW;
      const dayLabel = sanitizePdfText(formatLongDayColumnHeader(day.date));

      // Top Day Column Header
      if (isBw) {
        doc.setFillColor(...COLOR_BW_SHADE);
        doc.rect(colX, colsTopY, colW, sDayHeaderH, 'F');
        doc.setTextColor(...COLOR_TEXT_BLACK);
      } else {
        const hdrColor = day.isAsOfToday ? COLOR_TEAL_TODAY : COLOR_TEAL_HEADER;
        doc.setFillColor(...hdrColor);
        doc.rect(colX, colsTopY, colW, sDayHeaderH, 'F');
        doc.setTextColor(...(day.isAsOfToday ? ([253, 230, 138] as RGB) : COLOR_WHITE));
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.0);
      doc.text(dayLabel, colX + colW / 2, colsTopY + sDayHeaderH * 0.68, { align: 'center' });

      // 24-Hour Grid Background & Hour Rows
      for (let hr = 0; hr < 24; hr++) {
        const ry = gridTopY + hourOffsets[hr];
        const rh = sHourHeights[hr];
        doc.setDrawColor(isBw ? 203 : 226, isBw ? 213 : 232, isBw ? 225 : 240);
        doc.setLineWidth(0.14);
        doc.line(colX, ry + rh, colX + colW, ry + rh);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(Math.max(3.6, Math.min(5.1, rh * 1.65)));
        doc.setTextColor(...textSecondary);
        doc.text(`${hr}:00`, colX + gutterW - 0.55, ry + rh * 0.72, { align: 'right' });
      }
      doc.setDrawColor(...lineBorderColor);
      doc.setLineWidth(0.18);
      doc.line(colX + gutterW, gridTopY, colX + gutterW, eqToRigBarY);

      // Operation Slices (Left-aligned, strictly wrapped & auto-sized so FULL text is shown)
      day.daySlices.forEach((slice, sIdx) => {
        const topY = gridTopY + minuteToY(slice.startMinuteOnDay);
        const botY = gridTopY + minuteToY(slice.endMinuteOnDay);
        const boxH = Math.max(2.5, botY - topY);
        const boxX = colX + gutterW + boxMarginLeft;
        const boxW = boxWNominal;
        const textMaxW = Math.max(10, boxW - boxPadX * 2 - 0.25);

        const isWeather =
          slice.rowKind === 'weather' || slice.status === 'Delayed/Contingency';
        const isCompleted = slice.status === 'Completed';

        const fill: RGB = isBw
          ? COLOR_WHITE
          : isWeather
            ? [31, 78, 120]
            : isCompleted
              ? [226, 239, 218]
              : [217, 225, 242];
        const stroke: RGB = isBw
          ? COLOR_TEXT_BLACK
          : isWeather
            ? [15, 44, 71]
            : isCompleted
              ? [112, 173, 71]
              : [68, 114, 196];
        const fg: RGB = isBw
          ? COLOR_TEXT_BLACK
          : isWeather
            ? COLOR_WHITE
            : COLOR_TEXT_DARK;

        doc.setFillColor(...fill);
        doc.setDrawColor(...stroke);
        doc.setLineWidth(isBw && isWeather ? 0.35 : 0.2);
        doc.rect(boxX, topY, boxW, boxH, 'FD');

        const layout = sliceLayouts.get(`${day.date}::${slice.activityId}::${sIdx}`);
        const rawDisplayTitle = layout
          ? layout.title
          : sanitizePdfText(slice.title) || 'Operation';

        // Pick largest font size from 6.0pt down to 3.0pt that renders ALL lines inside boxH
        let renderFontPt = layout ? Math.min(6.0, layout.fontPt) : 5.2;
        if (vScale < 1) {
          renderFontPt = Math.max(3.6, renderFontPt * vScale);
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(renderFontPt);
        let renderLines = wrapTextStrictlyToWidth(doc, rawDisplayTitle, textMaxW);
        let renderLineH = renderFontPt * 0.39;

        while (
          renderLines.length * renderLineH + 0.5 > boxH &&
          renderFontPt > 2.9
        ) {
          renderFontPt = Math.max(2.9, renderFontPt - 0.3);
          doc.setFontSize(renderFontPt);
          renderLines = wrapTextStrictlyToWidth(doc, rawDisplayTitle, textMaxW);
          renderLineH = renderFontPt * 0.38;
        }

        withClipRect(doc, boxX + 0.1, topY + 0.1, boxW - 0.2, boxH - 0.2, () => {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(renderFontPt);
          doc.setTextColor(...fg);

          let textCursorY = topY + renderLineH * 0.85 + 0.18;
          for (const line of renderLines) {
            doc.text(line, boxX + boxPadX, textCursorY, { align: 'left' });
            textCursorY += renderLineH;
          }

          const timeLabel = `${minutesToHHMM(slice.startMinuteOnDay)}-${minutesToHHMM(slice.endMinuteOnDay)} (${slice.actEst})`;
          if (topY + boxH - textCursorY >= 1.65) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(Math.max(3.1, renderFontPt * 0.85));
            const tLines = wrapTextStrictlyToWidth(doc, timeLabel, textMaxW);
            doc.text(tLines[0], boxX + boxPadX, textCursorY + 0.2, { align: 'left' });
          }
        });
      });

      // Helper for band headers (B&W light gray tint w/ black text vs Teal w/ white text)
      const drawBandBar = (y: number, label: string) => {
        if (isBw) {
          doc.setFillColor(...COLOR_BW_SHADE);
          doc.rect(colX, y, colW, sBandBarH, 'F');
          doc.setTextColor(...COLOR_TEXT_BLACK);
        } else {
          doc.setFillColor(...COLOR_BAND_BAR);
          doc.rect(colX, y, colW, sBandBarH, 'F');
          doc.setTextColor(...COLOR_WHITE);
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.2);
        doc.text(label, colX + colW / 2, y + sBandBarH * 0.72, { align: 'center' });
      };

      // Band 2: EQUIPMENT TO RIG (Left-aligned)
      drawBandBar(eqToRigBarY, 'EQUIPMENT TO RIG');
      const toRigItems = eqToRigRendered.get(day.date) || [];
      withClipRect(doc, colX + 0.1, eqToRigBodyY, colW - 0.2, sEqToRigH, () => {
        let cursorY = eqToRigBodyY;
        const fSize = Math.max(3.8, 4.9 * Math.min(1, vScale));
        const lineH = Math.max(1.55, 2.1 * vScale);
        for (const item of toRigItems) {
          if (item.isStandby) {
            const itemH = item.lines.length * lineH + 1.1 * vScale;
            if (!isBw) {
              doc.setFillColor(0, 176, 240);
              doc.rect(colX, cursorY, colW, Math.min(itemH, eqToRigBodyY + sEqToRigH - cursorY), 'F');
            }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(fSize);
            doc.setTextColor(...textPrimary);
            item.lines.forEach((ln, li) => {
              doc.text(ln, colX + bandPadX, cursorY + 1.65 * vScale + li * lineH, { align: 'left' });
            });
            cursorY += itemH;
          } else {
            const hdrH = Math.max(2.5 * vScale, item.vesselLines.length * lineH + 0.5 * vScale);
            if (isBw) {
              doc.setFillColor(...COLOR_BW_SHADE);
            } else {
              doc.setFillColor(198, 224, 180);
            }
            doc.rect(colX, cursorY, colW, hdrH, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(fSize);
            doc.setTextColor(...textPrimary);
            item.vesselLines.forEach((ln, li) => {
              doc.text(ln, colX + bandPadX, cursorY + 1.65 * vScale + li * lineH, { align: 'left' });
            });
            cursorY += hdrH;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(fSize);
            item.lines.forEach((ln, li) => {
              doc.text(ln, colX + bandPadX, cursorY + 1.6 * vScale + li * lineH, { align: 'left' });
            });
            cursorY += item.lines.length * lineH + 0.85 * vScale;
          }
        }
      });

      // Band 3: Weather
      drawBandBar(weatherBarY, 'Weather');
      const wRating = weatherMap.get(day.date) || 'Marginal';
      const wCol = weatherPdfColors(wRating, isBw);
      doc.setFillColor(...wCol.bg);
      doc.rect(colX, weatherBodyY, colW, sWeatherValH, 'F');
      doc.setTextColor(...wCol.fg);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.3);
      doc.text(wRating, colX + bandPadX, weatherBodyY + sWeatherValH * 0.68, { align: 'left' });

      // Band 4: EQUIPMENT FROM RIG (Left-aligned)
      drawBandBar(eqFromRigBarY, 'EQUIPMENT FROM RIG');
      const fromRigItems = eqFromRigRendered.get(day.date) || [];
      withClipRect(doc, colX + 0.1, eqFromRigBodyY, colW - 0.2, sEqFromRigH, () => {
        let fCursorY = eqFromRigBodyY;
        const fSize = Math.max(3.8, 4.9 * Math.min(1, vScale));
        const lineH = Math.max(1.55, 2.1 * vScale);
        for (const item of fromRigItems) {
          const hdrH = Math.max(2.5 * vScale, item.vesselLines.length * lineH + 0.5 * vScale);
          if (isBw) {
            doc.setFillColor(...COLOR_BW_SHADE);
          } else {
            const bannerBg: RGB = item.bannerTone === 'blue' ? [0, 176, 240] : [198, 224, 180];
            doc.setFillColor(...bannerBg);
          }
          doc.rect(colX, fCursorY, colW, hdrH, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(fSize);
          doc.setTextColor(...textPrimary);
          item.vesselLines.forEach((ln, li) => {
            doc.text(ln, colX + bandPadX, fCursorY + 1.65 * vScale + li * lineH, { align: 'left' });
          });
          fCursorY += hdrH;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(fSize);
          item.lines.forEach((ln, li) => {
            doc.text(ln, colX + bandPadX, fCursorY + 1.6 * vScale + li * lineH, { align: 'left' });
          });
          fCursorY += item.lines.length * lineH + 0.85 * vScale;
        }
      });

      // Band 5: VESSELS (Left-aligned & wrapped, never truncated)
      drawBandBar(vesselsBarY, 'VESSELS');
      const vItems = vesselsRendered.get(day.date) || [];
      withClipRect(doc, colX + 0.1, vesselsBodyY, colW - 0.2, sVesselsH, () => {
        if (vItems.length === 0) {
          doc.setTextColor(...textSecondary);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(5.0);
          doc.text('-', colX + bandPadX, vesselsBodyY + sVesselsH * 0.6, { align: 'left' });
        } else {
          let vCursorY = vesselsBodyY;
          const fSize = Math.max(3.8, 4.8 * Math.min(1, vScale));
          const lineH = Math.max(1.5, 2.0 * vScale);
          for (const vp of vItems) {
            const itemH = Math.max(2.7 * vScale, vp.lines.length * lineH + 0.7 * vScale);
            const vc = vesselToneColors(vp.tone, isBw);
            doc.setFillColor(...vc.bg);
            doc.rect(colX, vCursorY, colW, itemH, 'F');
            doc.setDrawColor(...lineBorderColor);
            doc.setLineWidth(0.12);
            doc.line(colX, vCursorY + itemH, colX + colW, vCursorY + itemH);
            doc.setTextColor(...vc.fg);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(fSize);
            vp.lines.forEach((ln, li) => {
              doc.text(ln, colX + bandPadX, vCursorY + 1.6 * vScale + li * lineH, { align: 'left' });
            });
            vCursorY += itemH;
          }
        }
      });

      // Band 6: CREWCHANGE (Left-aligned group & role names, centered ON/OFF counts)
      if (isBw) {
        doc.setFillColor(...COLOR_BW_SHADE);
        doc.rect(colX, crewBarY, colW, sBandBarH, 'F');
        doc.setTextColor(...COLOR_TEXT_BLACK);
      } else {
        doc.setFillColor(...COLOR_BAND_BAR);
        doc.rect(colX, crewBarY, colW, sBandBarH, 'F');
        doc.setTextColor(...COLOR_WHITE);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.0);
      doc.text('ON', colX + onOffW / 2, crewBarY + sBandBarH * 0.72, { align: 'center' });
      doc.text('CREWCHANGE', colX + colW / 2, crewBarY + sBandBarH * 0.72, { align: 'center' });
      doc.text('OFF', colX + colW - onOffW / 2, crewBarY + sBandBarH * 0.72, { align: 'center' });

      const crewGroups = crewRendered.get(day.date) || [];
      withClipRect(doc, colX + 0.1, crewBodyY, colW - 0.2, sCrewBodyH, () => {
        let cCursorY = crewBodyY;
        const fSize = Math.max(3.8, 4.8 * Math.min(1, vScale));
        const gLineH = Math.max(1.5, 2.0 * vScale);
        const rLineH = Math.max(1.45, 1.95 * vScale);

        for (const grp of crewGroups) {
          const gBoxH = grp.groupLines.length * gLineH + 0.8 * vScale;
          const gc = crewToneColors(grp.tone, isBw);
          doc.setFillColor(...gc.bg);
          doc.rect(colX, cCursorY, colW, gBoxH, 'F');
          doc.setTextColor(...gc.fg);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(fSize);
          grp.groupLines.forEach((ln, li) => {
            doc.text(ln, colX + bandPadX, cCursorY + 1.6 * vScale + li * gLineH, {
              align: 'left',
            });
          });
          cCursorY += gBoxH;

          for (const r of grp.rows) {
            const rBoxH = Math.max(2.7 * vScale, r.roleLines.length * rLineH + 0.75 * vScale);
            doc.setDrawColor(...lineBorderColor);
            doc.setLineWidth(0.12);
            doc.line(colX, cCursorY + rBoxH, colX + colW, cCursorY + rBoxH);
            doc.line(colX + onOffW, cCursorY, colX + onOffW, cCursorY + rBoxH);
            doc.line(colX + colW - onOffW, cCursorY, colX + colW - onOffW, cCursorY + rBoxH);

            doc.setTextColor(...textPrimary);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(fSize);
            if (r.mob > 0) {
              doc.text(String(r.mob), colX + onOffW / 2, cCursorY + rBoxH * 0.68, { align: 'center' });
            }
            if (r.demob > 0) {
              doc.text(String(r.demob), colX + colW - onOffW / 2, cCursorY + rBoxH * 0.68, {
                align: 'center',
              });
            }
            doc.setFont('helvetica', 'normal');
            r.roleLines.forEach((ln, li) => {
              doc.text(ln, colX + onOffW + 0.75, cCursorY + 1.55 * vScale + li * rLineH, {
                align: 'left',
              });
            });
            cCursorY += rBoxH;
          }
        }
      });

      // Bottom POB Summary Row
      doc.setFillColor(...(isBw ? COLOR_BW_SHADE : ([248, 250, 252] as RGB)));
      doc.rect(colX, pobSummaryY, colW, sPobSummaryH, 'F');
      doc.setDrawColor(...lineBorderColor);
      doc.setLineWidth(0.2);
      doc.line(colX, pobSummaryY, colX + colW, pobSummaryY);
      doc.line(colX + onOffW, pobSummaryY, colX + onOffW, dayFooterY);
      doc.line(colX + colW - onOffW, pobSummaryY, colX + colW - onOffW, dayFooterY);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.2);
      doc.setTextColor(...textPrimary);
      doc.text(String(day.pob?.totalMob ?? 0), colX + onOffW / 2, pobSummaryY + sPobSummaryH * 0.68, {
        align: 'center',
      });
      doc.text(
        String(day.pob?.totalDemob ?? 0),
        colX + colW - onOffW / 2,
        pobSummaryY + sPobSummaryH * 0.68,
        { align: 'center' }
      );
      doc.setTextColor(...textSecondary);
      doc.setFontSize(4.9);
      doc.text('POB', colX + onOffW + 1.2, pobSummaryY + sPobSummaryH * 0.68);
      const closingPob = day.pob?.closingPob ?? state.rig.openingPob;
      if (!isBw && day.pob && day.pob.closingPob > day.pob.capacity) {
        doc.setTextColor(220, 38, 38);
      } else {
        doc.setTextColor(...textPrimary);
      }
      doc.setFontSize(5.6);
      doc.text(String(closingPob), colX + colW - onOffW - 1.2, pobSummaryY + sPobSummaryH * 0.68, {
        align: 'right',
      });

      // Bottom Day Footer
      if (isBw) {
        doc.setFillColor(...COLOR_BW_SHADE);
        doc.rect(colX, dayFooterY, colW, sDayFooterH, 'F');
        doc.setTextColor(...COLOR_TEXT_BLACK);
      } else {
        doc.setFillColor(...COLOR_TEAL_HEADER);
        doc.rect(colX, dayFooterY, colW, sDayFooterH, 'F');
        doc.setTextColor(...COLOR_WHITE);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.7);
      doc.text(dayLabel, colX + colW / 2, dayFooterY + sDayFooterH * 0.68, { align: 'center' });

      // Horizontal band dividers & right column border
      doc.setDrawColor(...lineBorderColor);
      doc.setLineWidth(0.22);
      [
        gridTopY,
        eqToRigBarY,
        eqToRigBodyY,
        weatherBarY,
        weatherBodyY,
        eqFromRigBarY,
        eqFromRigBodyY,
        vesselsBarY,
        vesselsBodyY,
        crewBarY,
        crewBodyY,
        dayFooterY,
      ].forEach((lineY) => {
        doc.line(colX, lineY, colX + colW, lineY);
      });

      if (dIdx < numDays - 1) {
        doc.line(colX + colW, colsTopY, colX + colW, dayFooterY + sDayFooterH);
      }
    });
  });

  const wellPart = sanitizeFilenamePart(state.rig.wellId || 'Well', 'Well');
  const datePart = sanitizeFilenamePart(state.project.asOfDate || 'Lookahead', 'Lookahead');
  const suffix = isBw ? '_BW' : '';
  const fileName = `RigLookahead_${wellPart}_${horizon}D_${datePart}${suffix}.pdf`;

  const pdfBlob = doc.output('blob');
  const blobUrl = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);

  return fileName;
}
