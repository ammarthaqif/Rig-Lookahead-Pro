import { CampaignState } from '../types/operations';

export const DEFAULT_VESSEL_TYPES = [
  'AHTS',
  'PSV',
  'FCB',
  'Chopper',
  'Supply Boat',
  'Floatel',
];

export const DEFAULT_TRANSPORT_MODES = [
  'Chopper',
  'FCB',
  'AHTS',
  'PSV',
  'Supply Boat',
  'Floatel',
  'Vessel/Other',
];

export function mergeUniqueTransportTypes(
  lists: (string | undefined)[]
): string[] {
  const seen = new Map<string, string>();
  for (const raw of lists) {
    if (!raw) continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  }
  return Array.from(seen.values());
}

export function getAllVesselTypeOptions(
  state: Pick<CampaignState, 'project' | 'vessels' | 'pobMovements'>
): string[] {
  return mergeUniqueTransportTypes([
    ...DEFAULT_VESSEL_TYPES,
    ...(state.project.customTransportTypes || []),
    ...state.vessels.map((v) => v.type),
    ...state.pobMovements.map((p) => p.transportMode),
  ]);
}

export function getAllCrewTransportOptions(
  state: Pick<CampaignState, 'project' | 'vessels' | 'pobMovements'>
): string[] {
  return mergeUniqueTransportTypes([
    ...DEFAULT_TRANSPORT_MODES,
    ...(state.project.customTransportTypes || []),
    ...state.vessels.map((v) => v.type),
    ...state.pobMovements.map((p) => p.transportMode),
  ]);
}

export function inferCrewRouteGroupAndTone(
  mode: string,
  routeGroupOverride?: string
): { routeGroup: string; groupTone: 'green' | 'blue' | 'red' | 'cyan' } {
  const trimmedMode = mode.trim() || 'Vessel/Other';
  const lowMode = trimmedMode.toLowerCase();
  const route = (routeGroupOverride || '').trim();
  const lowRoute = route.toLowerCase();

  let defaultRoute = `${trimmedMode} Transfer`;
  if (lowMode.includes('chop') || lowMode.includes('heli')) {
    defaultRoute = 'Chopper via Harbor Helibase';
  } else if (lowMode === 'fcb' || lowMode.includes('crew boat')) {
    defaultRoute = 'FCB via Terminal-A';
  }

  const finalRoute = route || defaultRoute;

  let tone: 'green' | 'blue' | 'red' | 'cyan' = 'cyan';
  if (lowRoute.includes('final') || lowRoute.includes('demob')) {
    tone = 'red';
  } else if (lowMode.includes('chop') || lowMode.includes('heli') || lowRoute.includes('chopper') || lowRoute.includes('harbor')) {
    tone = 'blue';
  } else if (lowMode === 'fcb' || lowRoute.includes('fcb') || lowRoute.includes('terminal-a')) {
    tone = 'green';
  }

  return { routeGroup: finalRoute, groupTone: tone };
}
