import React from 'react';
import {
  ActivityStatus,
  EquipmentWhereabouts,
  LoadoutReadinessStatus,
  VesselMovementStatus,
  VesselStatus,
} from '../types/operations';

interface TagProps {
  label: string;
  tone: 'neutral' | 'emerald' | 'amber' | 'rose' | 'sky' | 'indigo';
}

const TONE_MAP: Record<TagProps['tone'], string> = {
  neutral:
    'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700',
  emerald:
    'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/80',
  amber:
    'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/80',
  rose:
    'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/80',
  sky:
    'bg-sky-50 text-sky-800 border-sky-300 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/80',
  indigo:
    'bg-indigo-50 text-indigo-800 border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/80',
};

export const StatusTag: React.FC<TagProps> = ({ label, tone }) => (
  <span
    className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold leading-none whitespace-nowrap ${TONE_MAP[tone]}`}
  >
    {label}
  </span>
);

export function activityStatusTone(status: ActivityStatus): TagProps['tone'] {
  switch (status) {
    case 'Completed':
      return 'emerald';
    case 'In Progress':
      return 'sky';
    case 'Delayed/Contingency':
      return 'rose';
    default:
      return 'neutral';
  }
}

export function readinessTone(status: LoadoutReadinessStatus): TagProps['tone'] {
  switch (status) {
    case 'Received on Rig':
      return 'emerald';
    case 'Loaded on Vessel':
      return 'sky';
    case 'Staging at Base':
      return 'indigo';
    case 'Called Out':
      return 'amber';
    default:
      return 'rose';
  }
}

export function whereaboutsTone(loc: EquipmentWhereabouts): TagProps['tone'] {
  switch (loc) {
    case 'On Rig Deck':
    case 'Downhole':
      return 'emerald';
    case 'Onboard Vessel':
    case 'In Transit':
      return 'sky';
    case 'Quayside / Loadout Yard':
      return 'amber';
    default:
      return 'neutral';
  }
}

export function vesselStatusTone(status: VesselStatus | VesselMovementStatus): TagProps['tone'] {
  switch (status) {
    case 'On Location':
    case 'Alongside Rig':
    case 'Completed':
      return 'emerald';
    case 'In Transit':
    case 'Underway':
      return 'sky';
    case 'Standby':
    case 'Scheduled':
      return 'amber';
    case 'Maintenance':
      return 'rose';
    default:
      return 'neutral';
  }
}
