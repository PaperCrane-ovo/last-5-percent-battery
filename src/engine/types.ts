export type ActId = 1 | 2 | 3 | 4 | 5;

export type Act5Mode = 'none' | 'hard_lock' | 'dual_intro' | 'dual_window';

export type EndingId = 'A' | 'B' | 'C' | 'DEAD' | null;

export type NetworkMode = '5G' | '4G' | '2G' | 'OFF';

export interface HardwareConfig {
  /** Screen brightness percentage, clamped to 10..100 */
  brightness: number;
  /** Mobile radio generation / off */
  network: NetworkMode;
  /** GPS positioning module */
  gps: boolean;
  /** Rear LED flashlight */
  flashlight: boolean;
}

export type ProcessKind = 'regular' | 'emotion' | 'rogue' | 'final';

export type ProcessType =
  | 'transit_code'
  | 'maps'
  | 'ride_hail'
  | 'music'
  | 'wechat'
  | 'os_updater'
  | 'ecommerce_popup'
  | 'slash_price'
  | 'cloud_backup'
  | 'short_video'
  | 'final_ride'
  | 'final_mom';

export type RogueProcessType =
  | 'os_updater'
  | 'ecommerce_popup'
  | 'slash_price'
  | 'cloud_backup'
  | 'short_video';

export interface ProcessItem {
  id: string;
  type: ProcessType;
  name: string;
  subtitle: string;
  /** Current consumption in mA/s */
  drainRate: number;
  kind: ProcessKind;
  /** True when the owner currently needs this app to complete a task */
  isCritical: boolean;
  /** True for rogue background apps (flashing red border, top priority unless stealthBottom) */
  isRogue: boolean;
  /** True if normal swipe-kill revives it and 0.8s long-press freeze is required */
  requiresFreeze: boolean;
  /** True for stealthy rogues (short_video) that sneak into the bottom of the list */
  stealthBottom?: boolean;
  /** Simulation timestamp (seconds) when spawned */
  spawnedAt: number;
  /** Optional status pill text */
  badge?: string;
  /** Number of times this dual-process rogue has revived */
  reviveCount?: number;
}

export interface PendingRevival {
  type: RogueProcessType;
  reviveAt: number;
  reviveCount: number;
  originalSpawnedAt: number;
}

export interface KilledRecord {
  id: string;
  type: ProcessType;
  name: string;
  killedAt: number;
  isRogue: boolean;
  frozen?: boolean;
  responseTime: number;
  estimatedSavedMah: number;
  note?: string;
}

export interface DrainStats {
  screen: number;
  radioGps: number;
  regular: number;
  rogue: number;
}

export type BubbleTone = 'normal' | 'warn' | 'urgent' | 'relief';

export interface BubbleMessage {
  text: string;
  tone: BubbleTone;
  expiresAt: number;
}

export interface SystemAlert {
  text: string;
  level: 'info' | 'warn' | 'danger' | 'success';
  expiresAt: number;
}

export interface ActiveTask {
  id: string;
  label: string;
  progress: number;
  target: number;
  blockedReason: string | null;
  completed: boolean;
  /** Optional countdown danger ratio 0..1 (used for Act 3 puddles before tripping) */
  hazardRatio?: number;
}

export type OwnerVisualState =
  | 'walking'
  | 'scanning_gate'
  | 'subway_ride'
  | 'waiting_car'
  | 'umbrella'
  | 'removing_earbuds'
  | 'puddle_trip'
  | 'checking_map'
  | 'relieved'
  | 'frustrated'
  | 'shutdown';

export interface SimEvent {
  type:
    | 'hardware_toggle'
    | 'process_kill'
    | 'process_freeze'
    | 'cold_start'
    | 'takeover'
    | 'music_cut'
    | 'task_complete'
    | 'act_change'
    | 'rogue_spawn'
    | 'rogue_revive'
    | 'boss_msg'
    | 'puddle_trip'
    | 'act5_choice'
    | 'ending_triggered'
    | 'shutdown';
  time: number;
  detail?: string;
}

export interface QaConfig {
  seed: number;
  startAct: ActId | null;
  overrideMah: number | null;
  fast: boolean;
}

export interface SimState {
  seed: number;
  prngState: number;
  /** Integer 10Hz tick counter; simTime = tickCount / 10 */
  tickCount: number;
  simTime: number;
  act: ActId;
  /** Real remaining battery capacity in mAh (initial 250.0) */
  mah: number;
  maxMah: number;
  /** Nonlinear battery percentage displayed to user (5 -> 4 -> 3 -> 2 -> 1 -> 0) */
  displayPercent: number;
  /** Instantaneous drain rate in mA/s */
  currentDrainMa: number;
  /** Breakdown of current drain rate in mA/s */
  drainBreakdown: {
    screen: number;
    network: number;
    gps: number;
    flashlight: number;
    regular: number;
    rogue: number;
  };
  /** Rolling history of instantaneous drain (mA/s) for ECG-style graph */
  drainHistory: number[];
  /** Cumulative mAh consumed per subsystem */
  drainStats: DrainStats;
  hardware: HardwareConfig;
  /** Owner frustration level 0..100 */
  frustration: number;
  processes: ProcessItem[];
  killedLog: KilledRecord[];
  /** ProcessType -> last simTime killed, used for 5s cold-start penalty */
  recentlyKilled: Partial<Record<ProcessType, number>>;
  /** Pending auto-relaunch timers when owner needs a killed app back */
  pendingRelaunch: Partial<Record<ProcessType, number>>;
  /** Pending dual-process rogue revivals (2s after normal swipe kill) */
  pendingRevivals: PendingRevival[];
  /** Next scheduled random rogue raid timestamp (simTime) */
  nextRogueAt: number;
  /** Total rogue raids spawned this run */
  rogueSpawnCount: number;
  /** True if every cleared rogue was eliminated within 1.5s */
  allRoguesFastCleared: boolean;
  /** Act 2 boss message timestamp (for 2s worker_hero achievement window) */
  bossMsgAt: number | null;
  /** Act 3 accumulated puddle dark-exposure timer & recovery pause timer */
  puddleDarkExposure: number;
  puddleTripUntil: number;
  /** Cumulative time penalty from puddle trips (shifts Act 3/4/5 thresholds) */
  delayOffsetSec: number;
  brightnessSum: number;
  brightnessSamples: number;
  inTunnel: boolean;
  rainIntensity: number;
  streetLightsOn: boolean;
  ownerState: OwnerVisualState;
  hasHeadphones: boolean;
  bubble: BubbleMessage | null;
  systemAlert: SystemAlert | null;
  task: ActiveTask | null;
  actFlags: Record<string, boolean>;
  /** Simulation timestamp until which red cold-start spike indicator flashes */
  coldStartFlashUntil: number;
  /** Count of cold starts triggered */
  coldStartCount: number;
  /** Total rogue mAh prevented (tracked for stats/achievements/poster) */
  rogueSavedMah: number;
  ending: EndingId;
  isGameOver: boolean;
  /** Act 5 climax state: hard_lock (<42mAh), dual_intro (>=42mAh intro modal), dual_window (15s active challenge) */
  act5Mode: Act5Mode;
  /** Seconds elapsed inside active Act 5 dual-keepalive window */
  act5WindowElapsed: number;
  /** Remaining seconds in the 15s dual-keepalive window */
  act5WindowLeft: number;
  /** Cumulative seconds holding dual-keepalive conditions (target: 12.0s) */
  act5DualHoldProgress: number;
  /** Remaining mAh right when Act 5 began (used to decide <42 vs >=42 branch) */
  act5EntryMah: number | null;
  /** Events emitted on the latest tick (cleared each step) */
  lastEvents: SimEvent[];
}
