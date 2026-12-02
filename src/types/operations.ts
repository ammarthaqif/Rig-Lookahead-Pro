export type RigType =
  | 'Jack-up'
  | 'Semi-submersible'
  | 'Drillship'
  | 'Tender-assisted'
  | 'Land Rig';

export type LookaheadHorizon = 14 | 21;

export type ActivityStatus =
  | 'Planned'
  | 'In Progress'
  | 'Completed'
  | 'Delayed/Contingency';

export type ActEstType = 'ACT' | 'EST';

export type ActivityRowKind = 'operation' | 'section' | 'weather';

export type WeatherRating =
  | 'Good'
  | 'Marginal-Good'
  | 'Marginal'
  | 'Marginal-Bad'
  | 'Bad';

export type VesselType = 'AHTS' | 'PSV' | 'FCB' | 'Supply Boat' | 'Floatel';

export type VesselStatus =
  | 'On Location'
  | 'In Transit'
  | 'At Base'
  | 'Standby'
  | 'Maintenance';

export type EquipmentCategory =
  | 'BHA / Directional'
  | 'Tubulars & Casing'
  | 'Mud & Chemicals'
  | 'Wellhead / BOP'
  | 'Wireline / Testing'
  | 'Completion'
  | 'Deck / Containers';

export type EquipmentWhereabouts =
  | 'Supply Base'
  | 'Quayside / Loadout Yard'
  | 'Onboard Vessel'
  | 'On Rig Deck'
  | 'Downhole'
  | 'In Transit';

export type LoadoutReadinessStatus =
  | 'Pending Call-Out'
  | 'Called Out'
  | 'Staging at Base'
  | 'Loaded on Vessel'
  | 'Received on Rig';

export type TransportMode = 'Chopper' | 'FCB' | 'Vessel/Other';

export type CrewGroupTone = 'green' | 'blue' | 'red' | 'cyan';

export type VesselOperationType =
  | 'Cargo Ops'
  | 'Crew Change'
  | 'Tow / Rig Move'
  | 'Standby'
  | 'Bunker / Backload';

export type VesselMovementStatus =
  | 'Scheduled'
  | 'Underway'
  | 'Alongside Rig'
  | 'Completed';

export interface RigDetails {
  operatorName: string;
  companyLogoDataUrl?: string;
  rigName: string;
  rigType: RigType;
  wellId: string;
  waterDepthOrLocation: string;
  pobCapacity: number;
  openingPob: number;
  dsvNames: string;
  matCoName: string;
  chopperScheduleLabel: string;
  fcbScheduleLabel: string;
}

export interface ProjectDetails {
  projectName: string;
  operatorField: string;
  campaignStartDate: string; // YYYY-MM-DD
  campaignEndDate: string;   // YYYY-MM-DD
  defaultHorizon: LookaheadHorizon;
  asOfDate: string;          // YYYY-MM-DD
  autoAdvanceMidnight: boolean;
  lastAutoAdvanceCheckDate: string; // YYYY-MM-DD
}

export interface Vessel {
  id: string;
  name: string;
  type: VesselType;
  status: VesselStatus;
  homeBase: string;
  deckCapacityMt: number;
  notes: string;
}

export interface Contractor {
  id: string;
  name: string;
  discipline: string;
  focalContact: string;
  phoneOrEmail: string;
}

export interface EquipmentItem {
  id: string;
  code: string;
  name: string;
  category: EquipmentCategory;
  unit: string;
  quantityOnHand: number;
  leadTimeDays: number;
  loadoutBase: string;
  whereabouts: EquipmentWhereabouts;
  assignedVesselId?: string;
  contractorName?: string;
  notes: string;
}

export interface ActivityEquipmentRequirement {
  id: string;
  equipmentId: string;
  quantity: number;
  targetVesselId?: string;
  readinessStatus: LoadoutReadinessStatus;
  notes?: string;
}

export interface DrillingActivity {
  id: string;
  date: string; // YYYY-MM-DD (Start Date)
  orderIndex: number;
  title: string;
  holeSection: string;
  rigState: string;
  rowKind: ActivityRowKind;
  startMinute: number;          // 0..1440 on start date
  durationMinutes: number;      // Actual/EST duration in minutes (can exceed 1440 for multi-day)
  endMinute: number;            // startMinute + durationMinutes (can exceed 1440)
  plannedDurationMinutes: number; // AFE duration in minutes
  actEst: ActEstType;
  iltMinutes: number;
  nptMinutes: number;
  offlineNote: string;
  baselineDate: string;
  status: ActivityStatus;
  contractorId?: string;
  isTimeLocked: boolean;
  hasConflict?: boolean;
  conflictReason?: string;
  equipmentRequirements: ActivityEquipmentRequirement[];
  notes: string;
}

export interface DailyWeather {
  date: string; // YYYY-MM-DD
  rating: WeatherRating;
  notes?: string;
}

export interface DailyVesselPlacement {
  id: string;
  date: string; // YYYY-MM-DD
  vesselId?: string;
  vesselName: string;
  statusText: string; // e.g. "Supply Vessel Bravo @ Rig Alpha-01" or "Supply Vessel Bravo >> Rig Alpha-01"
  tone: 'cyan' | 'yellow' | 'green' | 'neutral';
}

export interface EquipmentPackageTransfer {
  id: string;
  date: string; // YYYY-MM-DD
  direction: 'TO_RIG' | 'FROM_RIG';
  vesselName: string;
  contractorName: string;
  packageDescription: string;
  quantity: number;
  unit: string;
  leadTimeDays: number;
  whereabouts: EquipmentWhereabouts;
  readinessStatus: LoadoutReadinessStatus;
  bannerTone?: 'green' | 'blue' | 'none';
  isStandbyHighlight?: boolean;
}

export interface PobMovement {
  id: string;
  date: string; // YYYY-MM-DD
  contractorId: string;
  contractorName?: string;
  roleDiscipline: string;
  mobCount: number;   // ON
  demobCount: number; // OFF
  transportMode: TransportMode;
  routeGroup: string; // e.g., "FCB via Terminal-A", "Chopper via Harbor Helibase", "Support Floatel A (Floatel)"
  groupTone: CrewGroupTone;
  flightOrVesselRef: string;
  notes: string;
}

export interface VesselMovement {
  id: string;
  vesselId: string;
  origin: string;
  destination: string;
  etdDate: string;
  etdTime: string;
  etaDate: string;
  etaTime: string;
  operationType: VesselOperationType;
  status: VesselMovementStatus;
  assignedCargo: string;
}

export interface LookaheadSnapshot {
  id: string;
  snapshotDate: string;
  capturedAt: string;
  horizon: LookaheadHorizon;
  totalActivities: number;
  totalPlannedHours: number;
  delayedCount: number;
  peakPob: number;
  activityBaselineMap: Record<string, { date: string; durationMinutes: number; startMinute: number }>;
}

export interface SyncQueueItem {
  id: string;
  timestamp: string;
  actionType: string;
  summary: string;
  status: 'pending' | 'synced' | 'error';
}

export interface SyncLogEntry {
  id: string;
  timestamp: string;
  event: string;
  details: string;
  itemsProcessed: number;
}

export interface CampaignState {
  version: number;
  rig: RigDetails;
  project: ProjectDetails;
  vessels: Vessel[];
  contractors: Contractor[];
  equipment: EquipmentItem[];
  activities: DrillingActivity[];
  dailyWeather: DailyWeather[];
  dailyVesselPlacements: DailyVesselPlacement[];
  equipmentTransfers: EquipmentPackageTransfer[];
  pobMovements: PobMovement[];
  vesselMovements: VesselMovement[];
  snapshots: LookaheadSnapshot[];
  lastSyncedAt: string | null;
  updatedAt: string;
}

export interface SharedLookaheadPayload {
  shortCode: string;
  ownerUid: string;
  rig: RigDetails;
  project: ProjectDetails;
  horizon: LookaheadHorizon;
  activities: DrillingActivity[];
  dailyWeather: DailyWeather[];
  dailyVesselPlacements: DailyVesselPlacement[];
  equipmentTransfers: EquipmentPackageTransfer[];
  pobMovements: PobMovement[];
  isActive: boolean;
  clientUpdatedAt: string;
}

export type SubscriptionPlan =
  | 'free'
  | 'pro_monthly'
  | 'pro_annual'
  | 'rig_enterprise';

export type SubscriptionStatus =
  | 'active'
  | 'trial'
  | 'expired'
  | 'suspended'
  | 'inactive';

export type LicenseKeyStatus = 'unused' | 'redeemed' | 'revoked';

export interface UserProfileRecord {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface RegisteredDevice {
  id: string;
  label: string;
  platform: string;
  registeredAt: string;
  lastSeenAt: string;
}

export interface UserSubscription {
  uid: string;
  email: string;
  displayName: string;
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  offlineEnabled: boolean;
  licenseKey: string;
  maxRigs: number;
  maxDevices: number;
  registeredDevices: RegisteredDevice[];
  expiresAt: string | null;
  notes: string;
  updatedBy: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface LicenseKeyRecord {
  code: string;
  plan: Exclude<SubscriptionPlan, 'free'>;
  durationDays: number;
  maxRigs: number;
  maxDevices: number;
  status: LicenseKeyStatus;
  issuedToEmail: string;
  redeemedByUid: string;
  redeemedByEmail: string;
  redeemedAt: string | null;
  notes: string;
  createdBy: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface AdminUserDirectoryEntry {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  profileCreatedAt?: string | null;
  subscription: UserSubscription | null;
}


