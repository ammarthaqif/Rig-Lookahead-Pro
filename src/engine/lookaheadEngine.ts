import {
  CampaignState,
  DrillingActivity,
  EquipmentItem,
  LoadoutReadinessStatus,
  LookaheadHorizon,
  LookaheadSnapshot,
  Vessel,
} from '../types/operations';
import { addDaysISO, diffDaysISO, getDateRangeISO } from '../utils/dateUtils';

export interface DailyPobSummary {
  date: string;
  openingPob: number;
  chopperMob: number;
  chopperDemob: number;
  fcbMob: number;
  fcbDemob: number;
  otherMob: number;
  otherDemob: number;
  totalMob: number;
  totalDemob: number;
  closingPob: number;
  capacity: number;
  status: 'Normal' | 'Near Capacity' | 'Over Capacity';
}

export interface ActivityVariance {
  slipDays: number;
  durationDeltaMinutes: number;
  kind: 'on-plan' | 'slipped' | 'extended' | 'early' | 'delayed-status';
  label: string;
}

export interface DayHourSlice {
  activityId: string;
  title: string;
  holeSection: string;
  rigState: string;
  rowKind: DrillingActivity['rowKind'];
  status: DrillingActivity['status'];
  actEst: DrillingActivity['actEst'];
  isTimeLocked: boolean;
  startMinuteOnDay: number; // 0..1440
  endMinuteOnDay: number;   // 0..1440
  notes: string;
}

export interface LookaheadDayView {
  date: string;
  dayNumberInCampaign: number;
  dayOffsetFromAsOf: number;
  isWithinCampaign: boolean;
  isPastAsOf: boolean;
  isAsOfToday: boolean;
  activities: DrillingActivity[];
  daySlices: DayHourSlice[];
  totalScheduledMinutes: number;
  lockedCount: number;
  delayedCount: number;
  slippedCount: number;
  conflictCount: number;
  pob: DailyPobSummary;
}

export interface EquipmentCalloutRow {
  requirementId: string;
  activityId: string;
  activityTitle: string;
  activityDate: string;
  activityStartMinute: number;
  holeSection: string;
  equipment: EquipmentItem;
  quantity: number;
  targetVessel?: Vessel;
  callOutDeadline: string;
  daysUntilCallOut: number;
  urgency: 'Overdue' | 'Due Today' | 'Due Soon' | 'Upcoming' | 'Complete';
  readinessStatus: LoadoutReadinessStatus;
}

/**
 * Recalculates sequential Start Date & Start Time across the entire DSV sequence.
 * Supports multi-day operations (> 24h, e.g., 42.5h rig move) seamlessly:
 * If row i starts at Date D, Minute M and has durationMinutes = D_min,
 * next row i+1 starts at Date (D + floor((M + D_min)/1440)), Minute ((M + D_min) % 1440).
 * Respects `isTimeLocked` and `rowKind === 'section'` (section headers anchor at current cursor with 0 duration).
 */
export function recalculateDsvSequence(
  allActivities: DrillingActivity[],
  _campaignStartDate?: string
): DrillingActivity[] {
  if (allActivities.length === 0) return [];

  const sorted = [...allActivities]
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .map((a) => ({
      ...a,
      hasConflict: false,
      conflictReason: undefined as string | undefined,
    }));

  let cursorDate = sorted[0].date;
  let cursorMinute = sorted[0].startMinute;

  for (let i = 0; i < sorted.length; i++) {
    const act = sorted[i];
    act.orderIndex = i;

    if (act.rowKind === 'section') {
      // Section header row inherits current cursor start time and takes 0 minutes
      act.date = cursorDate;
      act.startMinute = cursorMinute;
      act.durationMinutes = 0;
      act.endMinute = cursorMinute;
      continue;
    }

    if (act.isTimeLocked) {
      // Locked fixed window keeps its explicit date & startMinute
      const actStartAbs = diffDaysISO(cursorDate, act.date) * 1440 + act.startMinute;
      if (actStartAbs < cursorMinute) {
        act.hasConflict = true;
        act.conflictReason = `Preceding operation overran fixed window (${Math.round(((cursorMinute - actStartAbs) / 60) * 10) / 10}h overlap)`;
      }
      const totalEnd = act.startMinute + act.durationMinutes;
      const dayCarry = Math.floor(totalEnd / 1440);
      cursorDate = addDaysISO(act.date, dayCarry);
      cursorMinute = totalEnd % 1440;
      act.endMinute = totalEnd;
      continue;
    }

    // Normal sequential flow
    act.date = cursorDate;
    act.startMinute = cursorMinute;
    const totalEnd = cursorMinute + act.durationMinutes;
    act.endMinute = totalEnd;

    const dayCarry = Math.floor(totalEnd / 1440);
    cursorDate = addDaysISO(cursorDate, dayCarry);
    cursorMinute = totalEnd % 1440;
  }

  return sorted;
}

/**
 * Legacy-compatible wrapper used by daily view & seed builder
 */
export function recalculateScheduleFromDate(
  allActivities: DrillingActivity[],
  _startDate: string,
  _campaignEndDate: string,
  _autoCascadeOverflow = true
): DrillingActivity[] {
  return recalculateDsvSequence(allActivities);
}

/**
 * Slices sequential (possibly multi-day) activities into exact [0..1440] minute blocks
 * for a given calendar date so Image 1's 0:00–23:00 daily columns render every hour accurately.
 */
export function getDayHourSlices(
  allActivities: DrillingActivity[],
  targetDate: string
): DayHourSlice[] {
  const slices: DayHourSlice[] = [];

  for (const act of allActivities) {
    if (act.rowKind === 'section' || act.durationMinutes <= 0) continue;

    const startOffsetDays = diffDaysISO(act.date, targetDate);
    if (startOffsetDays < 0) continue;

    // Activity spans from absStart = 0 to absEnd = durationMinutes relative to (act.date, act.startMinute)
    const dayWindowStartRel = startOffsetDays * 1440 - act.startMinute;
    const dayWindowEndRel = dayWindowStartRel + 1440;

    const overlapStart = Math.max(0, dayWindowStartRel);
    const overlapEnd = Math.min(act.durationMinutes, dayWindowEndRel);

    if (overlapEnd > overlapStart) {
      const startMinuteOnDay = overlapStart + act.startMinute - startOffsetDays * 1440;
      const endMinuteOnDay = overlapEnd + act.startMinute - startOffsetDays * 1440;
      slices.push({
        activityId: act.id,
        title: act.title,
        holeSection: act.holeSection,
        rigState: act.rigState,
        rowKind: act.rowKind,
        status: act.status,
        actEst: act.actEst,
        isTimeLocked: act.isTimeLocked,
        startMinuteOnDay: Math.max(0, Math.min(1440, startMinuteOnDay)),
        endMinuteOnDay: Math.max(0, Math.min(1440, endMinuteOnDay)),
        notes: act.notes,
      });
    }
  }

  return slices.sort((a, b) => a.startMinuteOnDay - b.startMinuteOnDay);
}

export function splitSequentialActivity(
  activities: DrillingActivity[],
  activityId: string,
  firstPartMinutes: number,
  _campaignEndDate: string
): DrillingActivity[] {
  const target = activities.find((a) => a.id === activityId);
  if (!target || firstPartMinutes <= 0 || firstPartMinutes >= target.durationMinutes) {
    return activities;
  }

  const secondMinutes = target.durationMinutes - firstPartMinutes;
  const partA: DrillingActivity = {
    ...target,
    title: `${target.title} (Part 1)`,
    durationMinutes: firstPartMinutes,
    endMinute: target.startMinute + firstPartMinutes,
    plannedDurationMinutes: Math.min(target.plannedDurationMinutes, firstPartMinutes),
  };

  const partB: DrillingActivity = {
    ...target,
    id: `${target.id}-split-${Date.now().toString(36)}`,
    title: `${target.title} (Part 2)`,
    orderIndex: target.orderIndex + 1,
    durationMinutes: secondMinutes,
    plannedDurationMinutes: Math.max(30, target.plannedDurationMinutes - partA.plannedDurationMinutes),
    isTimeLocked: false,
    equipmentRequirements: [],
  };

  const updated = activities
    .sort((a, b) => a.orderIndex - b.orderIndex)
    .flatMap((a) => (a.id === activityId ? [partA, partB] : [a]))
    .map((a, idx) => ({ ...a, orderIndex: idx }));

  return recalculateDsvSequence(updated);
}

export function getActivityVariance(act: DrillingActivity): ActivityVariance {
  const slipDays = act.baselineDate ? diffDaysISO(act.baselineDate, act.date) : 0;
  const durationDeltaMinutes = act.durationMinutes - act.plannedDurationMinutes;

  if (act.status === 'Delayed/Contingency') {
    return {
      slipDays,
      durationDeltaMinutes,
      kind: 'delayed-status',
      label: slipDays > 0 ? `Delayed (+${slipDays}d)` : 'Delayed / Contingency',
    };
  }
  if (slipDays > 0) {
    return {
      slipDays,
      durationDeltaMinutes,
      kind: 'slipped',
      label: `Slipped +${slipDays}d`,
    };
  }
  if (durationDeltaMinutes > 15) {
    const h = (durationDeltaMinutes / 60).toFixed(1);
    return {
      slipDays,
      durationDeltaMinutes,
      kind: 'extended',
      label: `Extended +${h}h`,
    };
  }
  if (act.status === 'Completed' && durationDeltaMinutes < -15) {
    const h = (Math.abs(durationDeltaMinutes) / 60).toFixed(1);
    return {
      slipDays,
      durationDeltaMinutes,
      kind: 'early',
      label: `Early -${h}h`,
    };
  }
  return {
    slipDays: 0,
    durationDeltaMinutes: 0,
    kind: 'on-plan',
    label: 'On Plan',
  };
}

export function computeDailyPobLedger(
  state: CampaignState,
  dates: string[]
): Record<string, DailyPobSummary> {
  const startDate = state.project.campaignStartDate;
  const lastRequested = dates.length > 0 ? dates[dates.length - 1] : state.project.asOfDate;
  const firstDate = startDate < dates[0] ? startDate : dates[0];
  const spanDays = Math.max(1, diffDaysISO(firstDate, lastRequested) + 1);
  const fullRange = getDateRangeISO(firstDate, spanDays);

  let runningPob = state.rig.openingPob;
  const capacity = state.rig.pobCapacity;
  const ledger: Record<string, DailyPobSummary> = {};

  for (const date of fullRange) {
    const entries = state.pobMovements.filter((m) => m.date === date);
    let chopperMob = 0;
    let chopperDemob = 0;
    let fcbMob = 0;
    let fcbDemob = 0;
    let otherMob = 0;
    let otherDemob = 0;

    for (const e of entries) {
      if (e.transportMode === 'Chopper') {
        chopperMob += e.mobCount;
        chopperDemob += e.demobCount;
      } else if (e.transportMode === 'FCB') {
        fcbMob += e.mobCount;
        fcbDemob += e.demobCount;
      } else {
        otherMob += e.mobCount;
        otherDemob += e.demobCount;
      }
    }

    const totalMob = chopperMob + fcbMob + otherMob;
    const totalDemob = chopperDemob + fcbDemob + otherDemob;
    const openingPob = runningPob;
    const closingPob = Math.max(0, openingPob + totalMob - totalDemob);
    runningPob = closingPob;

    let status: DailyPobSummary['status'] = 'Normal';
    if (closingPob > capacity) {
      status = 'Over Capacity';
    } else if (closingPob >= Math.floor(capacity * 0.96)) {
      status = 'Near Capacity';
    }

    ledger[date] = {
      date,
      openingPob,
      chopperMob,
      chopperDemob,
      fcbMob,
      fcbDemob,
      otherMob,
      otherDemob,
      totalMob,
      totalDemob,
      closingPob,
      capacity,
      status,
    };
  }

  return ledger;
}

export function computeLookaheadWindow(
  state: CampaignState,
  horizonOverride?: LookaheadHorizon,
  includePriorDaysCount = 0
): LookaheadDayView[] {
  const horizon = horizonOverride ?? state.project.defaultHorizon;
  const startWindowDate =
    includePriorDaysCount > 0
      ? addDaysISO(state.project.asOfDate, -includePriorDaysCount)
      : state.project.asOfDate;

  const totalDays = horizon + includePriorDaysCount;
  const dates = getDateRangeISO(startWindowDate, totalDays);
  const pobLedger = computeDailyPobLedger(state, dates);

  return dates.map((date) => {
    const daySlices = getDayHourSlices(state.activities, date);
    const dayActs = state.activities
      .filter((a) => a.date === date && a.rowKind !== 'section')
      .sort((a, b) => a.orderIndex - b.orderIndex);

    const totalScheduledMinutes = daySlices.reduce(
      (acc, s) => acc + (s.endMinuteOnDay - s.startMinuteOnDay),
      0
    );
    const lockedCount = dayActs.filter((a) => a.isTimeLocked).length;
    const delayedCount = dayActs.filter((a) => a.status === 'Delayed/Contingency').length;
    const slippedCount = dayActs.filter((a) => {
      const v = getActivityVariance(a);
      return v.kind === 'slipped' || v.kind === 'extended' || v.kind === 'delayed-status';
    }).length;
    const conflictCount = dayActs.filter((a) => a.hasConflict).length;

    return {
      date,
      dayNumberInCampaign: diffDaysISO(state.project.campaignStartDate, date) + 1,
      dayOffsetFromAsOf: diffDaysISO(state.project.asOfDate, date),
      isWithinCampaign:
        date >= state.project.campaignStartDate && date <= state.project.campaignEndDate,
      isPastAsOf: date < state.project.asOfDate,
      isAsOfToday: date === state.project.asOfDate,
      activities: dayActs,
      daySlices,
      totalScheduledMinutes,
      lockedCount,
      delayedCount,
      slippedCount,
      conflictCount,
      pob: pobLedger[date],
    };
  });
}

export function computeEquipmentCallouts(
  state: CampaignState,
  horizonDays?: number
): EquipmentCalloutRow[] {
  const eqMap = new Map(state.equipment.map((e) => [e.id, e]));
  const vesselMap = new Map(state.vessels.map((v) => [v.id, v]));
  const asOf = state.project.asOfDate;
  const maxDate = horizonDays ? addDaysISO(asOf, horizonDays - 1) : null;

  const rows: EquipmentCalloutRow[] = [];

  for (const act of state.activities) {
    if (act.date < asOf) continue;
    if (maxDate && act.date > maxDate) continue;

    for (const req of act.equipmentRequirements) {
      const eq = eqMap.get(req.equipmentId);
      if (!eq) continue;

      const callOutDeadline = addDaysISO(act.date, -eq.leadTimeDays);
      const daysUntilCallOut = diffDaysISO(asOf, callOutDeadline);
      const targetVessel =
        (req.targetVesselId && vesselMap.get(req.targetVesselId)) ||
        (eq.assignedVesselId && vesselMap.get(eq.assignedVesselId)) ||
        undefined;

      let urgency: EquipmentCalloutRow['urgency'] = 'Upcoming';
      if (req.readinessStatus === 'Received on Rig') {
        urgency = 'Complete';
      } else if (daysUntilCallOut < 0 && req.readinessStatus === 'Pending Call-Out') {
        urgency = 'Overdue';
      } else if (daysUntilCallOut === 0 && req.readinessStatus === 'Pending Call-Out') {
        urgency = 'Due Today';
      } else if (daysUntilCallOut <= 2 && req.readinessStatus !== 'Loaded on Vessel') {
        urgency = 'Due Soon';
      }

      rows.push({
        requirementId: req.id,
        activityId: act.id,
        activityTitle: act.title,
        activityDate: act.date,
        activityStartMinute: act.startMinute,
        holeSection: act.holeSection,
        equipment: eq,
        quantity: req.quantity,
        targetVessel,
        callOutDeadline,
        daysUntilCallOut,
        urgency,
        readinessStatus: req.readinessStatus,
      });
    }
  }

  return rows.sort((a, b) => {
    if (a.callOutDeadline !== b.callOutDeadline) {
      return a.callOutDeadline.localeCompare(b.callOutDeadline);
    }
    return a.activityDate.localeCompare(b.activityDate);
  });
}

export function createSnapshotFromState(state: CampaignState): LookaheadSnapshot {
  const windowDays = computeLookaheadWindow(state, state.project.defaultHorizon, 0);
  const allActs = windowDays.flatMap((d) => d.activities);
  const totalPlannedHours =
    Math.round((allActs.reduce((s, a) => s + a.durationMinutes, 0) / 60) * 10) / 10;
  const delayedCount = allActs.filter((a) => a.status === 'Delayed/Contingency').length;
  const peakPob = windowDays.reduce((max, d) => Math.max(max, d.pob?.closingPob ?? 0), 0);

  const activityBaselineMap: LookaheadSnapshot['activityBaselineMap'] = {};
  for (const act of state.activities) {
    activityBaselineMap[act.id] = {
      date: act.date,
      durationMinutes: act.durationMinutes,
      startMinute: act.startMinute,
    };
  }

  return {
    id: `snap-${state.project.asOfDate}-${Date.now().toString(36)}`,
    snapshotDate: state.project.asOfDate,
    capturedAt: new Date().toISOString(),
    horizon: state.project.defaultHorizon,
    totalActivities: allActs.length,
    totalPlannedHours,
    delayedCount,
    peakPob,
    activityBaselineMap,
  };
}
