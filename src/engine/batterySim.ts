import { ACTS_META, createProcessItem, PROCESS_CATALOG, SYSTEM_LOGS } from '../data/acts';
import { normalizeSeed } from './prng';
import {
  DUAL_PROCESS_REVIVE_DELAY,
  rollNextRogueInterval,
  spawnRogueProcess,
  stepRogueSpawner,
} from './rogueSpawner';
import type {
  ActId,
  HardwareConfig,
  NetworkMode,
  ProcessItem,
  ProcessType,
  QaConfig,
  RogueProcessType,
  SimEvent,
  SimState,
} from './types';

/** Fixed 10Hz logical simulation step (seconds) */
export const SIM_DT = 0.1;

/**
 * Calibrated time-to-capacity drain factor (mAh consumed per 1.0 mA/s per sim-second).
 * Calibrated via balance.test.ts so all 4 player archetypes hit their exact target bands
 * over the 205s five-act run while preserving every verbatim mA/s formula and -8.0 mAh spike.
 */
export const POWER_TIME_SCALE = 0.72;

/** Real hidden battery capacity at 5% display */
export const INITIAL_MAH = 250.0;

/** Instantaneous drain spike when an app cold-starts within 5s or owner forces takeover */
export const COLD_START_PENALTY_MAH = 8.0;
export const COLD_START_WINDOW_SEC = 5.0;

/** Boss WeChat kill window for worker_hero achievement (seconds) */
export const BOSS_KILL_WINDOW_SEC = 2.0;

/** Max dark exposure before owner trips in an Act 3 puddle (seconds) */
export const PUDDLE_TRIP_EXPOSURE_SEC = 3.8;

/** Delay penalty when owner trips in a puddle (seconds) */
export const PUDDLE_TRIP_DELAY_SEC = 10.0;

/** Act 5 miracle dual-keepalive thresholds */
export const ACT5_MIRACLE_THRESHOLD_MAH = 42.0;
export const ACT5_DUAL_WINDOW_SEC = 15.0;
export const ACT5_DUAL_HOLD_TARGET_SEC = 12.0;
export const ACT5_FINAL_ROGUE_TIME = 3.0;

/** Max points stored for ECG-style mA drain chart (70 ticks = 7s rolling window) */
export const DRAIN_HISTORY_LEN = 70;

export const NETWORK_DRAIN: Record<NetworkMode, number> = {
  '5G': 1.8,
  '4G': 0.9,
  '2G': 0.3,
  OFF: 0.0,
};

/**
 * Nonlinear battery display model:
 *   250.0 ~ 205.0 -> 5% (> 205)
 *   205.0 ~ 160.0 -> 4% (> 160)
 *   160.0 ~ 115.0 -> 3% (> 115)
 *   115.0 ~  70.0 -> 2% (> 70)
 *    70.0 ~   0.1 -> 1% (> 0)
 *    <= 0         -> 0% (shutdown)
 */
export function computeDisplayPercent(mah: number): number {
  if (mah <= 0) return 0;
  if (mah <= 70) return 1;
  if (mah <= 115) return 2;
  if (mah <= 160) return 3;
  if (mah <= 205) return 4;
  return 5;
}

export function clampBrightness(brightness: number): number {
  return Math.max(10, Math.min(100, Math.round(brightness)));
}

export function computeBrightnessDrain(brightness: number): number {
  const b = clampBrightness(brightness);
  return 0.4 + ((b - 10) / 90) * 2.4;
}

export function computeNetworkDrain(network: NetworkMode): number {
  return NETWORK_DRAIN[network];
}

export function computeGpsDrain(gps: boolean, inTunnel: boolean): number {
  if (!gps) return 0;
  return inTunnel ? 2.2 : 1.2;
}

export function computeFlashlightDrain(flashlight: boolean): number {
  return flashlight ? 2.5 : 0;
}

export function isHighSpeedNet(network: NetworkMode): boolean {
  return network === '4G' || network === '5G';
}

export function computeDrainBreakdown(
  hardware: HardwareConfig,
  processes: ProcessItem[],
  inTunnel: boolean
) {
  const screen = computeBrightnessDrain(hardware.brightness);
  const network = computeNetworkDrain(hardware.network);
  const gps = computeGpsDrain(hardware.gps, inTunnel);
  const flashlight = computeFlashlightDrain(hardware.flashlight);

  let regular = 0;
  let rogue = 0;
  for (const proc of processes) {
    if (proc.isRogue) {
      rogue += proc.drainRate;
    } else {
      regular += proc.drainRate;
    }
  }

  const total = screen + network + gps + flashlight + regular + rogue;
  return { screen, network, gps, flashlight, regular, rogue, total };
}

function hasProcess(processes: ProcessItem[], type: ProcessType): boolean {
  return processes.some((p) => p.type === type);
}

function setProcessCritical(
  processes: ProcessItem[],
  type: ProcessType,
  isCritical: boolean,
  badge?: string,
  subtitle?: string
): ProcessItem[] {
  return processes.map((p) =>
    p.type === type
      ? {
          ...p,
          isCritical,
          badge: badge ?? p.badge,
          subtitle: subtitle ?? p.subtitle,
        }
      : p
  );
}

function buildActBaseState(
  act: ActId,
  seed: number,
  overrideMah: number | null
): SimState {
  const meta = ACTS_META[act];
  const tickCount = Math.round(meta.startSec / SIM_DT);
  const simTime = tickCount / 10;

  let hardware: HardwareConfig = {
    brightness: 70,
    network: '4G',
    gps: true,
    flashlight: false,
  };
  let mah = INITIAL_MAH;

  if (act === 2) {
    mah = 195.0;
    hardware = { brightness: 35, network: '4G', gps: true, flashlight: false };
  } else if (act === 3) {
    mah = 140.0;
    hardware = { brightness: 30, network: '2G', gps: false, flashlight: false };
  } else if (act === 4) {
    mah = 88.0;
    hardware = { brightness: 30, network: '2G', gps: false, flashlight: false };
  } else if (act === 5) {
    mah = 45.0;
    hardware = { brightness: 25, network: '4G', gps: false, flashlight: false };
  }

  if (overrideMah !== null) {
    mah = Math.max(0.1, Math.min(INITIAL_MAH, overrideMah));
  }

  const processes: ProcessItem[] = [
    createProcessItem('music', simTime, `init_music_${act}`),
    createProcessItem('wechat', simTime, `init_wechat_${act}`),
  ];

  const initialPrng = normalizeSeed(seed);
  const rolled = rollNextRogueInterval(initialPrng);
  const nextRogueAt = act === 1 ? 55.0 : simTime + Math.min(18, rolled.interval);

  const breakdown = computeDrainBreakdown(hardware, processes, meta.inTunnel);
  const history = new Array<number>(DRAIN_HISTORY_LEN).fill(breakdown.total);

  const initialBubble =
    act === 1
      ? {
          text: '怎么只剩 5% 了……千万撑住啊。',
          tone: 'normal' as const,
          expiresAt: simTime + 3.5,
        }
      : act === 2
        ? {
            text: '好累……今晚这雨怎么下个没完。',
            tone: 'normal' as const,
            expiresAt: simTime + 3.5,
          }
        : act === 3
          ? {
              text: '路灯怎么坏了一排……黑灯瞎火的。',
              tone: 'warn' as const,
              expiresAt: simTime + 3.8,
            }
          : act === 4
            ? {
                text: '走不动了，叫辆车吧，最后 800 米。',
                tone: 'normal' as const,
                expiresAt: simTime + 3.5,
              }
            : null;

  const initialAlert =
    act === 1
      ? {
          text: SYSTEM_LOGS.boot,
          level: 'info' as const,
          expiresAt: simTime + 4.0,
        }
      : act === 2
        ? {
            text: SYSTEM_LOGS.gpsTunnelDrain,
            level: 'warn' as const,
            expiresAt: simTime + 4.2,
          }
        : act === 3
          ? {
              text: '[ALERT] 出站暴雨暗巷：遇水坑短开手电，遇岔路口短开地图与 GPS！',
              level: 'warn' as const,
              expiresAt: simTime + 4.5,
            }
          : act === 4
            ? {
                text: '[INFO] 北门主路街角：准备开启 ≥ 4G 与 GPS 匹配网约车。',
                level: 'info' as const,
                expiresAt: simTime + 4.5,
              }
            : null;

  const initialOwnerState =
    act === 2
      ? 'subway_ride'
      : act === 5
        ? 'waiting_car'
        : act >= 3
          ? 'umbrella'
          : 'walking';

  const priorSpent = Math.max(0, INITIAL_MAH - mah);
  const seededDrainStats =
    act > 1 && priorSpent > 0
      ? {
          screen: priorSpent * 0.42,
          radioGps: priorSpent * 0.28,
          regular: priorSpent * 0.2,
          rogue: priorSpent * 0.1,
        }
      : {
          screen: 0,
          radioGps: 0,
          regular: 0,
          rogue: 0,
        };

  const baseState: SimState = {
    seed,
    prngState: rolled.prngState,
    tickCount,
    simTime,
    act,
    mah,
    maxMah: INITIAL_MAH,
    displayPercent: computeDisplayPercent(mah),
    currentDrainMa: breakdown.total,
    drainBreakdown: {
      screen: breakdown.screen,
      network: breakdown.network,
      gps: breakdown.gps,
      flashlight: breakdown.flashlight,
      regular: breakdown.regular,
      rogue: breakdown.rogue,
    },
    drainHistory: history,
    drainStats: seededDrainStats,
    hardware,
    frustration: 0,
    processes,
    killedLog: [],
    recentlyKilled: {},
    pendingRelaunch: {},
    pendingRevivals: [],
    nextRogueAt,
    rogueSpawnCount: 0,
    allRoguesFastCleared: true,
    bossMsgAt: null,
    puddleDarkExposure: 0,
    puddleTripUntil: -1,
    delayOffsetSec: 0,
    brightnessSum: hardware.brightness,
    brightnessSamples: 1,
    inTunnel: meta.inTunnel,
    rainIntensity: meta.rainIntensity,
    streetLightsOn: meta.streetLightsOn,
    ownerState: initialOwnerState,
    hasHeadphones: true,
    bubble: initialBubble,
    systemAlert: initialAlert,
    task: null,
    actFlags: {},
    coldStartFlashUntil: -1,
    coldStartCount: 0,
    rogueSavedMah: 0,
    ending: null,
    isGameOver: false,
    act5Mode: 'none',
    act5WindowElapsed: 0,
    act5WindowLeft: ACT5_DUAL_WINDOW_SEC,
    act5DualHoldProgress: 0,
    act5EntryMah: null,
    lastEvents: [],
  };

  if (act === 5) {
    return enterAct5(baseState);
  }

  return baseState;
}

export function createInitialState(options?: Partial<QaConfig>): SimState {
  const seed = options?.seed ?? 42;
  const act: ActId = options?.startAct ?? 1;
  const overrideMah = options?.overrideMah ?? null;
  return buildActBaseState(act, seed, overrideMah);
}

function recalcInstantMetrics(state: SimState): SimState {
  const breakdown = computeDrainBreakdown(state.hardware, state.processes, state.inTunnel);
  return {
    ...state,
    currentDrainMa: breakdown.total,
    drainBreakdown: {
      screen: breakdown.screen,
      network: breakdown.network,
      gps: breakdown.gps,
      flashlight: breakdown.flashlight,
      regular: breakdown.regular,
      rogue: breakdown.rogue,
    },
    displayPercent: computeDisplayPercent(state.mah),
  };
}

function isModalLocked(state: SimState): boolean {
  return state.isGameOver || state.act5Mode === 'hard_lock' || state.act5Mode === 'dual_intro';
}

export function setBrightness(state: SimState, brightness: number): SimState {
  if (isModalLocked(state)) return state;
  const nextB = clampBrightness(brightness);
  if (nextB === state.hardware.brightness) return state;
  return recalcInstantMetrics({
    ...state,
    hardware: {
      ...state.hardware,
      brightness: nextB,
    },
  });
}

export function setNetwork(state: SimState, network: NetworkMode): SimState {
  if (isModalLocked(state)) return state;
  if (state.hardware.network === network) return state;
  let nextAlert = state.systemAlert;
  if (network === '2G' && state.act < 5) {
    nextAlert = {
      text: SYSTEM_LOGS.network2g,
      level: 'info',
      expiresAt: state.simTime + 3.2,
    };
  }
  return recalcInstantMetrics({
    ...state,
    hardware: {
      ...state.hardware,
      network,
    },
    systemAlert: nextAlert,
    lastEvents: [
      ...state.lastEvents,
      { type: 'hardware_toggle', time: state.simTime, detail: `net:${network}` },
    ],
  });
}

export function setGps(state: SimState, gps: boolean): SimState {
  if (isModalLocked(state)) return state;
  if (state.hardware.gps === gps) return state;
  let nextAlert = state.systemAlert;
  if (!gps && state.inTunnel) {
    nextAlert = {
      text: '[HW] 已切断隧道内 GPS 搜星（立省 2.2 mA/s）！',
      level: 'success',
      expiresAt: state.simTime + 3.2,
    };
  } else if (!gps && state.act === 4 && state.actFlags.act4_ride_matched) {
    nextAlert = {
      text: '[HW] 已切断 GPS 止损！继续守住电量等待苏A·88291抵达北门。',
      level: 'success',
      expiresAt: state.simTime + 3.5,
    };
  }
  return recalcInstantMetrics({
    ...state,
    hardware: {
      ...state.hardware,
      gps,
    },
    systemAlert: nextAlert,
    lastEvents: [
      ...state.lastEvents,
      { type: 'hardware_toggle', time: state.simTime, detail: `gps:${gps ? 'ON' : 'OFF'}` },
    ],
  });
}

export function setFlashlight(state: SimState, flashlight: boolean): SimState {
  if (isModalLocked(state)) return state;
  if (state.hardware.flashlight === flashlight) return state;
  let nextAlert = state.systemAlert;
  if (flashlight) {
    nextAlert = {
      text: SYSTEM_LOGS.flashlightOn,
      level: 'warn',
      expiresAt: state.simTime + 3.0,
    };
  }
  return recalcInstantMetrics({
    ...state,
    hardware: {
      ...state.hardware,
      flashlight,
    },
    systemAlert: nextAlert,
    lastEvents: [
      ...state.lastEvents,
      {
        type: 'hardware_toggle',
        time: state.simTime,
        detail: `flash:${flashlight ? 'ON' : 'OFF'}`,
      },
    ],
  });
}

/**
 * Enters Act 5 (00:04 最后 1% 终局抉择).
 * - If mah < 42.0: enters hard_lock binary sacrifice modal (Ending A or B).
 * - If mah >= 42.0: enters dual_intro modal unlocking the 15s dual-keepalive window (Ending C).
 */
export function enterAct5(state: SimState): SimState {
  const meta = ACTS_META[5];
  const entryMah = state.mah;
  const qualifiesForMiracle = entryMah >= ACT5_MIRACLE_THRESHOLD_MAH;

  const kept = state.processes.filter((p) => p.type === 'music');
  const finalRide = createProcessItem('final_ride', state.simTime, `final_ride_${state.tickCount}`, {
    isCritical: true,
  });
  const finalMom = createProcessItem('final_mom', state.simTime, `final_mom_${state.tickCount}`, {
    isCritical: true,
  });

  const nextProcesses = [finalRide, finalMom, ...kept];
  const nextHardware: HardwareConfig = {
    ...state.hardware,
    gps: false,
    flashlight: false,
  };

  return recalcInstantMetrics({
    ...state,
    act: 5,
    inTunnel: meta.inTunnel,
    rainIntensity: meta.rainIntensity,
    streetLightsOn: meta.streetLightsOn,
    hardware: nextHardware,
    processes: nextProcesses,
    pendingRelaunch: {},
    pendingRevivals: [],
    ownerState: 'waiting_car',
    task: null,
    act5Mode: qualifiesForMiracle ? 'dual_intro' : 'hard_lock',
    act5WindowElapsed: 0,
    act5WindowLeft: ACT5_DUAL_WINDOW_SEC,
    act5DualHoldProgress: 0,
    act5EntryMah: entryMah,
    bubble: {
      text: '网约车就在北门打着双闪！妈妈的微信语音也正好打进来了！',
      tone: 'urgent',
      expiresAt: state.simTime + 99,
    },
    systemAlert: qualifiesForMiracle
      ? {
          text: `⚡ [PowerDaemon] 检测到极限余量（${entryMah.toFixed(1)} mAh ≥ 42 mAh）！已解锁双线并行窗口！`,
          level: 'success',
          expiresAt: state.simTime + 99,
        }
      : {
          text: `⚠️ 电压跌破临界阈值（${entryMah.toFixed(1)} mAh）：剩余供电仅够保活 1 个进程！`,
          level: 'danger',
          expiresAt: state.simTime + 99,
        },
    lastEvents: [
      ...state.lastEvents,
      {
        type: 'act5_choice',
        time: state.simTime,
        detail: qualifiesForMiracle ? 'dual_intro' : 'hard_lock',
      },
    ],
  });
}

export function startAct5DualWindow(state: SimState): SimState {
  if (state.isGameOver || state.act !== 5 || state.act5Mode !== 'dual_intro') return state;

  return recalcInstantMetrics({
    ...state,
    act5Mode: 'dual_window',
    act5WindowElapsed: 0,
    act5WindowLeft: ACT5_DUAL_WINDOW_SEC,
    act5DualHoldProgress: 0,
    task: {
      id: 'act5_dual_hold',
      label: '极限双线保活：亮度≤15% + 2G + 清流氓',
      progress: 0,
      target: ACT5_DUAL_HOLD_TARGET_SEC,
      blockedReason: null,
      completed: false,
    },
    bubble: {
      text: '拜托再撑 12 秒！让我先上车再跟妈报个平安！',
      tone: 'urgent',
      expiresAt: state.simTime + 4.5,
    },
    systemAlert: {
      text: '⚡ 已解锁高危双线并行窗口！压低亮度至 ≤15%、切换 2G 并拦截最后一次突袭，撑过 12 秒！',
      level: 'warn',
      expiresAt: state.simTime + 6.0,
    },
  });
}

export function chooseFinalSacrifice(
  state: SimState,
  sacrifice: 'final_mom' | 'final_ride'
): SimState {
  if (state.isGameOver || state.act !== 5) return state;

  const isEndingA = sacrifice === 'final_mom';
  const tpl = PROCESS_CATALOG[sacrifice];
  const target = state.processes.find((p) => p.type === sacrifice);
  const remaining = state.processes.filter((p) => p.type !== sacrifice);

  const killedEntry = {
    id: target?.id ?? `${sacrifice}_final`,
    type: sacrifice,
    name: tpl.name,
    killedAt: state.simTime,
    isRogue: false,
    responseTime: 0,
    estimatedSavedMah: 0,
    note: isEndingA ? '终局强杀 · 对方忙线中' : '终局强杀 · 放弃北门网约车',
  };

  return recalcInstantMetrics({
    ...state,
    processes: remaining,
    killedLog: [...state.killedLog, killedEntry],
    act5Mode: 'none',
    ending: isEndingA ? 'A' : 'B',
    isGameOver: true,
    ownerState: 'shutdown',
    task: null,
    bubble: {
      text: isEndingA
        ? '坐上车了……只是今晚，电话没能接通。'
        : '「妈，我快到了，带伞了，你们别等，汤放桌上就行……」',
      tone: isEndingA ? 'warn' : 'relief',
      expiresAt: state.simTime + 999,
    },
    systemAlert: {
      text: tpl.killToast,
      level: 'info',
      expiresAt: state.simTime + 999,
    },
    lastEvents: [
      ...state.lastEvents,
      { type: 'process_kill', time: state.simTime, detail: sacrifice },
      { type: 'ending_triggered', time: state.simTime, detail: isEndingA ? 'A' : 'B' },
    ],
  });
}

/**
 * Permanently deep-freezes a dual-process rogue (0.8s long-press hold).
 */
export function freezeProcess(state: SimState, processId: string): SimState {
  if (isModalLocked(state)) return state;
  const target = state.processes.find((p) => p.id === processId);
  if (!target) return state;

  const tpl = PROCESS_CATALOG[target.type];
  const remaining = state.processes.filter((p) => p.id !== processId);
  const responseTime = Math.max(0, state.simTime - target.spawnedAt);
  const estimatedSavedMah = target.isRogue ? Math.round(target.drainRate * 5 * 10) / 10 : 0;
  const allRoguesFastCleared =
    target.isRogue && responseTime > 1.5 ? false : state.allRoguesFastCleared;

  const killedLog = [
    ...state.killedLog,
    {
      id: target.id,
      type: target.type,
      name: target.name,
      killedAt: state.simTime,
      isRogue: target.isRogue,
      frozen: true,
      responseTime,
      estimatedSavedMah,
      note: '长按 0.8s 深度冻结',
    },
  ];

  const pendingRevivals = state.pendingRevivals.filter((r) => r.type !== target.type);

  return recalcInstantMetrics({
    ...state,
    processes: remaining,
    pendingRevivals,
    killedLog,
    allRoguesFastCleared,
    rogueSavedMah: state.rogueSavedMah + estimatedSavedMah,
    systemAlert: {
      text: `❄ ${tpl.killToast}（拦截 ${estimatedSavedMah.toFixed(1)} mAh）`,
      level: 'success',
      expiresAt: state.simTime + 3.6,
    },
    lastEvents: [
      ...state.lastEvents,
      { type: 'process_freeze', time: state.simTime, detail: target.type },
    ],
  });
}

/**
 * Normal left-swipe kill. Dual-process rogues (requiresFreeze) revive 2.0s later!
 */
export function killProcess(state: SimState, processId: string): SimState {
  if (isModalLocked(state)) return state;
  const target = state.processes.find((p) => p.id === processId);
  if (!target) return state;

  if (state.act === 5 && (target.type === 'final_mom' || target.type === 'final_ride')) {
    return chooseFinalSacrifice(state, target.type);
  }

  const tpl = PROCESS_CATALOG[target.type];
  const remaining = state.processes.filter((p) => p.id !== processId);
  const events: SimEvent[] = [
    ...state.lastEvents,
    { type: 'process_kill', time: state.simTime, detail: target.type },
  ];

  if (target.requiresFreeze && target.isRogue) {
    const nextReviveCount = (target.reviveCount ?? 0) + 1;
    const pendingRevivals = [
      ...state.pendingRevivals,
      {
        type: target.type as RogueProcessType,
        reviveAt: Math.round((state.simTime + DUAL_PROCESS_REVIVE_DELAY) * 10) / 10,
        reviveCount: nextReviveCount,
        originalSpawnedAt: target.spawnedAt,
      },
    ];
    return recalcInstantMetrics({
      ...state,
      processes: remaining,
      pendingRevivals,
      allRoguesFastCleared: false,
      systemAlert: {
        text: `[ALERT] ${tpl.reviveTaunt ?? '检测到双进程保活！2 秒后将复活，请长按 0.8s 冻结！'}`,
        level: 'danger',
        expiresAt: state.simTime + 2.8,
      },
      lastEvents: events,
    });
  }

  const responseTime = Math.max(0, state.simTime - target.spawnedAt);
  const estimatedSavedMah = target.isRogue ? Math.round(target.drainRate * 5 * 10) / 10 : 0;
  const allRoguesFastCleared =
    target.isRogue && responseTime > 1.5 ? false : state.allRoguesFastCleared;

  let pendingRelaunch = { ...state.pendingRelaunch };
  let hasHeadphones = state.hasHeadphones;
  let ownerState = state.ownerState;
  let bubble = state.bubble;
  let systemAlert = state.systemAlert;
  let frustration = state.frustration;
  let actFlags = state.actFlags;
  let killNote: string | undefined;

  if (target.type === 'music') {
    hasHeadphones = false;
    ownerState = 'removing_earbuds';
    bubble = {
      text: '……没电了吗，算了。',
      tone: 'warn',
      expiresAt: state.simTime + 3.4,
    };
    systemAlert = {
      text: `[KILL] ${tpl.killToast}`,
      level: 'info',
      expiresAt: state.simTime + 3.2,
    };
    events.push({ type: 'music_cut', time: state.simTime });
  } else if (
    target.type === 'wechat' &&
    state.bossMsgAt !== null &&
    !state.actFlags.boss_msg_read &&
    state.simTime - state.bossMsgAt <= BOSS_KILL_WINDOW_SEC
  ) {
    actFlags = { ...actFlags, worker_hero: true };
    frustration = Math.max(0, frustration - 25);
    ownerState = 'relieved';
    killNote = '微信·老板消息（已精准拦截）';
    bubble = {
      text: '咦，地铁没信号了？那没办法咯。',
      tone: 'relief',
      expiresAt: state.simTime + 4.4,
    };
    systemAlert = {
      text: `🏆 ${tpl.killToast} 解锁成就【打工人最佳嘴替】`,
      level: 'success',
      expiresAt: state.simTime + 4.5,
    };
  } else if (target.type === 'transit_code' && state.act === 1 && !state.actFlags.act1_gate_passed) {
    pendingRelaunch = { ...pendingRelaunch, transit_code: state.simTime + 1.8 };
    frustration = Math.min(100, frustration + 18);
    bubble = {
      text: '乘车码怎么闪退了！后面都在催呢！',
      tone: 'urgent',
      expiresAt: state.simTime + 3.0,
    };
    systemAlert = {
      text: SYSTEM_LOGS.coldStart,
      level: 'danger',
      expiresAt: state.simTime + 3.0,
    };
  } else if (target.type === 'transit_code' && state.act === 1 && state.actFlags.act1_gate_passed) {
    actFlags = { ...actFlags, act1_killed_transit: true };
    systemAlert = {
      text: `[KILL] ${tpl.killToast} 记得降亮度并关 GPS！`,
      level: 'success',
      expiresAt: state.simTime + 3.2,
    };
  } else if (target.type === 'maps' && state.act === 3 && !state.actFlags.act3_fork_done) {
    pendingRelaunch = { ...pendingRelaunch, maps: state.simTime + 1.8 };
    frustration = Math.min(100, frustration + 18);
    bubble = {
      text: '地图怎么闪退了！这巷子我分不清左右啊！',
      tone: 'urgent',
      expiresAt: state.simTime + 3.0,
    };
    systemAlert = {
      text: SYSTEM_LOGS.coldStart,
      level: 'danger',
      expiresAt: state.simTime + 3.0,
    };
  } else if (target.type === 'maps' && state.act === 3 && state.actFlags.act3_fork_done) {
    systemAlert = {
      text: `[KILL] ${tpl.killToast}`,
      level: 'success',
      expiresAt: state.simTime + 3.2,
    };
  } else if (target.type === 'ride_hail' && state.act === 4 && !state.actFlags.act4_ride_matched) {
    pendingRelaunch = { ...pendingRelaunch, ride_hail: state.simTime + 2.0 };
    frustration = Math.min(100, frustration + 20);
    bubble = {
      text: '啊？网约车怎么闪退了！重新叫车吧…',
      tone: 'urgent',
      expiresAt: state.simTime + 3.2,
    };
    systemAlert = {
      text: SYSTEM_LOGS.coldStart,
      level: 'danger',
      expiresAt: state.simTime + 3.2,
    };
  } else if (target.type === 'ride_hail' && state.act === 4 && state.actFlags.act4_ride_matched) {
    systemAlert = {
      text: '[KILL] 已暂清网约车后台止损（-1.5 mA/s，车辆到北门将自动唤醒）',
      level: 'success',
      expiresAt: state.simTime + 3.5,
    };
  } else if (target.isRogue) {
    systemAlert = {
      text: `[KILL] ${tpl.killToast}（响应 ${responseTime.toFixed(1)}s，拦截 ${estimatedSavedMah.toFixed(1)} mAh）`,
      level: target.type === 'ecommerce_popup' ? 'warn' : 'success',
      expiresAt: state.simTime + 3.4,
    };
  } else {
    systemAlert = {
      text: `[KILL] ${tpl.killToast}`,
      level: 'info',
      expiresAt: state.simTime + 3.0,
    };
  }

  const killedLog = [
    ...state.killedLog,
    {
      id: target.id,
      type: target.type,
      name: target.name,
      killedAt: state.simTime,
      isRogue: target.isRogue,
      responseTime,
      estimatedSavedMah,
      note: killNote,
    },
  ];

  const recentlyKilled = {
    ...state.recentlyKilled,
    [target.type]: state.simTime,
  };

  return recalcInstantMetrics({
    ...state,
    processes: remaining,
    killedLog,
    recentlyKilled,
    pendingRelaunch,
    hasHeadphones,
    ownerState,
    bubble,
    systemAlert,
    frustration,
    actFlags,
    allRoguesFastCleared,
    rogueSavedMah: state.rogueSavedMah + estimatedSavedMah,
    lastEvents: events,
  });
}

function launchProcessWithColdStart(
  state: SimState,
  type: ProcessType,
  overrides?: Partial<Pick<ProcessItem, 'isCritical' | 'badge' | 'subtitle'>>,
  allowColdStart = true
): { state: SimState; coldStarted: boolean } {
  if (hasProcess(state.processes, type)) {
    return {
      state: {
        ...state,
        processes: setProcessCritical(
          state.processes,
          type,
          overrides?.isCritical ?? true,
          overrides?.badge,
          overrides?.subtitle
        ),
      },
      coldStarted: false,
    };
  }

  const lastKilled = state.recentlyKilled[type];
  const coldStarted =
    allowColdStart &&
    lastKilled !== undefined &&
    state.simTime - lastKilled <= COLD_START_WINDOW_SEC;

  const newProc = createProcessItem(type, state.simTime, `${state.tickCount}`, overrides);
  const nextProcesses = [...state.processes, newProc];

  let mah = state.mah;
  let coldStartFlashUntil = state.coldStartFlashUntil;
  let coldStartCount = state.coldStartCount;
  const drainStats = { ...state.drainStats };
  const events = [...state.lastEvents];
  let bubble = state.bubble;
  let systemAlert = state.systemAlert;

  if (coldStarted) {
    mah = Math.max(0, mah - COLD_START_PENALTY_MAH);
    drainStats.regular += COLD_START_PENALTY_MAH;
    coldStartFlashUntil = state.simTime + 1.4;
    coldStartCount += 1;
    events.push({ type: 'cold_start', time: state.simTime, detail: type });
    bubble = {
      text: `刚关掉又得重新加载${newProc.name}，手机发烫掉电了！`,
      tone: 'urgent',
      expiresAt: state.simTime + 3.2,
    };
    systemAlert = {
      text: SYSTEM_LOGS.coldStart,
      level: 'danger',
      expiresAt: state.simTime + 3.2,
    };
  }

  const nextPending = { ...state.pendingRelaunch };
  delete nextPending[type];

  return {
    state: {
      ...state,
      mah,
      processes: nextProcesses,
      drainStats,
      coldStartFlashUntil,
      coldStartCount,
      pendingRelaunch: nextPending,
      bubble,
      systemAlert,
      lastEvents: events,
    },
    coldStarted,
  };
}

function applyFrustrationTakeover(
  state: SimState,
  requiredApp: ProcessType,
  needsHighNet: boolean,
  needsGps: boolean
): SimState {
  const hardware: HardwareConfig = {
    ...state.hardware,
    brightness: Math.max(state.hardware.brightness, 85),
    network: needsHighNet && !isHighSpeedNet(state.hardware.network) ? '4G' : state.hardware.network,
    gps: needsGps ? true : state.hardware.gps,
  };

  let processes = state.processes;
  const nextPending = { ...state.pendingRelaunch };
  delete nextPending[requiredApp];

  if (!hasProcess(processes, requiredApp)) {
    processes = [
      ...processes,
      createProcessItem(requiredApp, state.simTime, `takeover_${state.tickCount}`, {
        isCritical: true,
      }),
    ];
  } else {
    processes = setProcessCritical(processes, requiredApp, true);
  }

  const mah = Math.max(0, state.mah - COLD_START_PENALTY_MAH);
  const drainStats = {
    ...state.drainStats,
    regular: state.drainStats.regular + COLD_START_PENALTY_MAH,
  };

  return {
    ...state,
    mah,
    hardware,
    processes,
    pendingRelaunch: nextPending,
    drainStats,
    frustration: 25,
    ownerState: 'frustrated',
    coldStartFlashUntil: state.simTime + 1.8,
    coldStartCount: state.coldStartCount + 1,
    bubble: {
      text: '破手机怎么一直卡住！我自己调亮重新开！',
      tone: 'urgent',
      expiresAt: state.simTime + 3.5,
    },
    systemAlert: {
      text: SYSTEM_LOGS.takeover,
      level: 'danger',
      expiresAt: state.simTime + 3.8,
    },
    lastEvents: [
      ...state.lastEvents,
      { type: 'takeover', time: state.simTime, detail: requiredApp },
    ],
  };
}

function transitionToAct(state: SimState, nextAct: ActId): SimState {
  const meta = ACTS_META[nextAct];

  let systemAlert = state.systemAlert;
  let bubble = state.bubble;
  let ownerState = state.ownerState;

  if (nextAct === 2) {
    ownerState = 'subway_ride';
    bubble = {
      text: '好累……今晚这雨怎么下个没完。',
      tone: 'normal',
      expiresAt: state.simTime + 3.8,
    };
    systemAlert = state.hardware.gps
      ? {
          text: SYSTEM_LOGS.gpsTunnelDrain,
          level: 'danger',
          expiresAt: state.simTime + 4.5,
        }
      : {
          text: '[PowerDaemon] 已进入 2 号线隧道（GPS 已关，警惕后台流氓突袭）',
          level: 'info',
          expiresAt: state.simTime + 4.0,
        };
  } else if (nextAct === 3) {
    ownerState = 'umbrella';
    bubble = {
      text: '路灯怎么坏了一排……黑灯瞎火的。',
      tone: 'warn',
      expiresAt: state.simTime + 4.0,
    };
    systemAlert = {
      text: '[ALERT] 出站暴雨暗巷！注意前方深水坑（短开手电）与岔路口认路。',
      level: 'warn',
      expiresAt: state.simTime + 4.8,
    };
  } else if (nextAct === 4) {
    ownerState = 'umbrella';
    bubble = {
      text: '走不动了，叫辆车吧，最后 800 米。',
      tone: 'normal',
      expiresAt: state.simTime + 3.8,
    };
    systemAlert = {
      text: '[INFO] 23:59 北门街角：开启 ≥ 4G + GPS 匹配网约车，接单后立刻关 GPS！',
      level: 'info',
      expiresAt: state.simTime + 4.5,
    };
  }

  return {
    ...state,
    act: nextAct,
    inTunnel: meta.inTunnel,
    rainIntensity: meta.rainIntensity,
    streetLightsOn: meta.streetLightsOn,
    ownerState,
    bubble,
    systemAlert,
    task: null,
    puddleDarkExposure: 0,
    lastEvents: [
      ...state.lastEvents,
      { type: 'act_change', time: state.simTime, detail: `act:${nextAct}` },
    ],
  };
}

function stepAct3Puddle(state: SimState, puddleIndex: 1 | 2): SimState {
  const doneKey = puddleIndex === 1 ? 'act3_puddle1_done' : 'act3_puddle2_done';
  const taskId = puddleIndex === 1 ? 'act3_puddle_1' : 'act3_puddle_2';

  if (state.hardware.flashlight) {
    const nextProgress = Math.min(3.0, (state.task?.progress ?? 0) + SIM_DT);
    const nextDark = Math.max(0, state.puddleDarkExposure - 0.4 * SIM_DT);

    if (nextProgress >= 3.0) {
      return {
        ...state,
        puddleDarkExposure: 0,
        actFlags: { ...state.actFlags, [doneKey]: true },
        task: {
          id: taskId,
          label: `水坑 #${puddleIndex} 已绕过`,
          progress: 3.0,
          target: 3.0,
          blockedReason: null,
          completed: true,
        },
        frustration: Math.max(0, state.frustration - 12),
        ownerState: 'relieved',
        bubble: {
          text:
            puddleIndex === 1
              ? '还好照了一下，差点一脚踩进去。'
              : '又躲过一处深水坑，前面就到主路了。',
          tone: 'relief',
          expiresAt: state.simTime + 3.6,
        },
        systemAlert: {
          text: `[HW] 已绕过水坑 #${puddleIndex}！请立刻关闭手电筒（-2.5 mA/s）！`,
          level: 'success',
          expiresAt: state.simTime + 5.0,
        },
        lastEvents: [
          ...state.lastEvents,
          { type: 'task_complete', time: state.simTime, detail: taskId },
        ],
      };
    }

    return {
      ...state,
      puddleDarkExposure: nextDark,
      ownerState: 'umbrella',
      task: {
        id: taskId,
        label: `前方深水坑 #${puddleIndex} · 手电筒照明绕行`,
        progress: nextProgress,
        target: 3.0,
        blockedReason: null,
        completed: false,
        hazardRatio: nextDark / PUDDLE_TRIP_EXPOSURE_SEC,
      },
    };
  }

  const nextDark = state.puddleDarkExposure + SIM_DT;
  const nextFrustration = Math.min(100, state.frustration + 10 * SIM_DT);

  if (nextDark >= PUDDLE_TRIP_EXPOSURE_SEC) {
    return {
      ...state,
      puddleDarkExposure: 0,
      puddleTripUntil: Math.round((state.simTime + PUDDLE_TRIP_DELAY_SEC) * 10) / 10,
      delayOffsetSec: state.delayOffsetSec + PUDDLE_TRIP_DELAY_SEC,
      frustration: Math.min(100, state.frustration + 25),
      ownerState: 'puddle_trip',
      actFlags: { ...state.actFlags, [doneKey]: true },
      task: {
        id: `act3_puddle_${puddleIndex}_trip`,
        label: '踩进深水坑摔倒 · 耽误 10 秒',
        progress: 0,
        target: PUDDLE_TRIP_DELAY_SEC,
        blockedReason: '未及时开手电筒，鞋全湿透了！行程被迫耽误 10 秒',
        completed: false,
      },
      bubble: {
        text: '……操。鞋全湿透了。',
        tone: 'urgent',
        expiresAt: state.simTime + 4.5,
      },
      systemAlert: {
        text: '[ALERT] 机主踩水坑摔倒！行程耽误 10 秒，焦躁值 +25！',
        level: 'danger',
        expiresAt: state.simTime + 5.0,
      },
      lastEvents: [
        ...state.lastEvents,
        { type: 'puddle_trip', time: state.simTime, detail: `puddle_${puddleIndex}` },
      ],
    };
  }

  return {
    ...state,
    puddleDarkExposure: nextDark,
    frustration: nextFrustration,
    ownerState: 'frustrated',
    bubble: state.bubble ?? {
      text: '前面好像积水了，看不清路……',
      tone: 'urgent',
      expiresAt: state.simTime + 2.4,
    },
    task: {
      id: taskId,
      label: `前方深水坑 #${puddleIndex} · 开启手电筒绕行`,
      progress: state.task?.progress ?? 0,
      target: 3.0,
      blockedReason: '黑暗危险！快点击【手电】照亮路面（否则即将踩坑摔倒）',
      completed: false,
      hazardRatio: Math.min(1, nextDark / PUDDLE_TRIP_EXPOSURE_SEC),
    },
  };
}

/**
 * Pure 10Hz simulation tick. Advances simTime by exactly 0.1s.
 */
export function stepSim(prev: SimState): SimState {
  if (isModalLocked(prev)) {
    return prev;
  }

  const nextTickCount = prev.tickCount + 1;
  const simTime = nextTickCount / 10;

  let state: SimState = {
    ...prev,
    tickCount: nextTickCount,
    simTime,
    lastEvents: [],
  };

  if (state.bubble && simTime >= state.bubble.expiresAt) {
    state.bubble = null;
  }
  if (state.systemAlert && simTime >= state.systemAlert.expiresAt) {
    state.systemAlert = null;
  }

  // Handle pending relaunches
  const pendingTypes = Object.keys(state.pendingRelaunch) as ProcessType[];
  for (const pType of pendingTypes) {
    const dueAt = state.pendingRelaunch[pType];
    if (dueAt !== undefined && simTime >= dueAt) {
      const stillCritical =
        (pType === 'transit_code' && state.act === 1 && !state.actFlags.act1_gate_passed) ||
        (pType === 'maps' && state.act === 3 && !state.actFlags.act3_fork_done) ||
        (pType === 'ride_hail' && state.act === 4 && !state.actFlags.act4_ride_matched);
      const launched = launchProcessWithColdStart(state, pType, {
        isCritical: stillCritical,
      });
      state = launched.state;
    }
  }

  // Run rogue spawner & dual-process revivals (Acts 2-4)
  state = stepRogueSpawner(state);

  const d = state.delayOffsetSec;

  // =========================================================================
  // ACT 1: 23:40 地铁进站 (0 - 45s)
  // =========================================================================
  if (state.act === 1) {
    if (!state.actFlags.act1_gate_started && simTime >= 4.0) {
      const launched = launchProcessWithColdStart(state, 'transit_code', {
        isCritical: true,
        badge: '刷码中',
      });
      state = launched.state;
      state.actFlags = { ...state.actFlags, act1_gate_started: true };
      state.ownerState = 'scanning_gate';
      state.task = {
        id: 'act1_gate_scan',
        label: '地铁闸机刷码进站',
        progress: 0,
        target: 3.0,
        blockedReason: null,
        completed: false,
      };
      state.bubble = {
        text: '到闸机口了，扫乘车码进站！',
        tone: 'normal',
        expiresAt: simTime + 3.2,
      };
      state.systemAlert = {
        text: SYSTEM_LOGS.bootBattery,
        level: 'info',
        expiresAt: simTime + 4.2,
      };
    }

    if (state.actFlags.act1_gate_started && !state.actFlags.act1_gate_passed && state.task) {
      const hasTransit = hasProcess(state.processes, 'transit_code');
      const brightOk = state.hardware.brightness >= 60;
      const netOk = isHighSpeedNet(state.hardware.network);

      let blockedReason: string | null = null;
      if (!hasTransit) {
        blockedReason = '地铁乘车码被强杀！等待机主重新点开';
      } else if (!brightOk) {
        blockedReason = SYSTEM_LOGS.brightnessLowFail;
      } else if (!netOk) {
        blockedReason = '网络 < 4G，乘车码无法实时刷新！';
      }

      if (blockedReason) {
        state.ownerState = 'frustrated';
        state.frustration = Math.min(100, state.frustration + 14 * SIM_DT);
        state.task = {
          ...state.task,
          progress: Math.max(0, state.task.progress - 0.15 * SIM_DT),
          blockedReason,
        };

        if (!state.bubble) {
          state.bubble = {
            text: !brightOk
              ? '扫不出来？屏幕怎么这么暗啊？（后排：前面的快点啊！）'
              : !netOk
                ? '没信号啊，乘车码一直在转圈！'
                : '乘车码怎么闪退了？',
            tone: 'urgent',
            expiresAt: simTime + 2.6,
          };
        }

        if (state.frustration >= 60) {
          state = applyFrustrationTakeover(state, 'transit_code', true, false);
        }
      } else {
        const speedBonus = state.hardware.network === '5G' ? 1.25 : 1.0;
        const nextProgress = Math.min(state.task.target, state.task.progress + SIM_DT * speedBonus);
        state.ownerState = 'scanning_gate';
        state.task = {
          ...state.task,
          progress: nextProgress,
          blockedReason: null,
        };

        if (nextProgress >= state.task.target) {
          state.actFlags = { ...state.actFlags, act1_gate_passed: true };
          state.task = {
            ...state.task,
            progress: state.task.target,
            blockedReason: null,
            completed: true,
          };
          state.processes = setProcessCritical(state.processes, 'transit_code', false, '过闸后可杀');
          state.frustration = Math.max(0, state.frustration - 18);
          state.ownerState = 'relieved';
          state.bubble = {
            text: '呼，赶上了。',
            tone: 'relief',
            expiresAt: simTime + 4.0,
          };
          state.systemAlert = {
            text: '[提示] 机主已过闸，快左滑强杀「乘车码」并调低亮度！',
            level: 'success',
            expiresAt: simTime + 7.5,
          };
          state.lastEvents = [
            ...state.lastEvents,
            { type: 'task_complete', time: simTime, detail: 'act1_gate_scan' },
          ];
        }
      }
    }

    // 35s pre-tunnel GPS reminder
    if (
      simTime >= 35.0 &&
      state.hardware.gps &&
      !state.actFlags.act1_gps_warned
    ) {
      state.actFlags = { ...state.actFlags, act1_gps_warned: true };
      state.systemAlert = {
        text: '[ALERT] 即将驶入地下隧道，GPS 信号丢失会高功耗搜星，请关闭 GPS！',
        level: 'warn',
        expiresAt: simTime + 4.5,
      };
    }

    if (state.actFlags.act1_gate_passed && simTime >= ACTS_META[1].endSec) {
      state = transitionToAct(state, 2);
    }
  }

  // =========================================================================
  // ACT 2: 23:47 末班地铁 (45 - 95s)
  // =========================================================================
  else if (state.act === 2) {
    if (state.hardware.gps && (!state.systemAlert || state.tickCount % 40 === 0)) {
      state.systemAlert = {
        text: SYSTEM_LOGS.gpsTunnelDrain,
        level: 'danger',
        expiresAt: simTime + 3.2,
      };
    }

    // t = 68.0s: Wang Zong Boss WeChat Message!
    if (!state.actFlags.act2_boss_triggered && simTime >= 68.0 + d) {
      const launched = launchProcessWithColdStart(
        state,
        'wechat',
        {
          isCritical: false,
          badge: '老板消息!',
          subtitle: '王总（部门主管）：刚想到个新方向，到家把 PPT 第 4 页重做一版，明早 9 点前发我？',
        },
        false
      );
      state = launched.state;
      state.bossMsgAt = simTime;
      state.actFlags = { ...state.actFlags, act2_boss_triggered: true };
      state.ownerState = 'frustrated';
      state.bubble = {
        text: '王总：刚想到个新方向，到家把 PPT 第 4 页重做一版，明早 9 点发我？',
        tone: 'urgent',
        expiresAt: simTime + 4.0,
      };
      state.systemAlert = {
        text: '⚡ 王总半夜催改 PPT！2 秒内光速左滑强杀【微信】帮机主假装没信号！',
        level: 'warn',
        expiresAt: simTime + 3.5,
      };
      state.lastEvents = [...state.lastEvents, { type: 'boss_msg', time: simTime }];
    }

    // If boss message not killed within 3.0s -> owner replies (-4.0 mAh, +15 frustration per 5.md!)
    if (
      state.bossMsgAt !== null &&
      !state.actFlags.worker_hero &&
      !state.actFlags.boss_msg_read &&
      simTime >= state.bossMsgAt + 3.0 &&
      hasProcess(state.processes, 'wechat')
    ) {
      state.actFlags = { ...state.actFlags, boss_msg_read: true };
      state.mah = Math.max(0, state.mah - 4.0);
      state.drainStats = {
        ...state.drainStats,
        regular: state.drainStats.regular + 4.0,
      };
      state.frustration = Math.min(100, state.frustration + 15);
      state.processes = setProcessCritical(
        state.processes,
        'wechat',
        false,
        '已回复王总',
        '保持长连接中'
      );
      state.bubble = {
        text: '唉……「好的王总，我到家就改。」',
        tone: 'warn',
        expiresAt: simTime + 3.8,
      };
      state.systemAlert = {
        text: '[USER] 机主亮屏回复了王总消息（额外耗电 -4.0 mAh，焦躁值 +15）。',
        level: 'warn',
        expiresAt: simTime + 3.6,
      };
    }

    if (simTime >= ACTS_META[2].endSec + d) {
      state = transitionToAct(state, 3);
    }
  }

  // =========================================================================
  // ACT 3: 23:54 暴雨暗巷 (95 - 150s + delayOffsetSec)
  // =========================================================================
  else if (state.act === 3) {
    if (simTime < state.puddleTripUntil) {
      state.ownerState = 'puddle_trip';
      if (state.task) {
        const elapsed = PUDDLE_TRIP_DELAY_SEC - (state.puddleTripUntil - simTime);
        state.task = {
          ...state.task,
          progress: Math.min(PUDDLE_TRIP_DELAY_SEC, Math.max(0, elapsed)),
        };
      }
    } else {
      if (state.task && state.task.id.endsWith('_trip')) {
        state.task = null;
        state.ownerState = 'umbrella';
        state.bubble = {
          text: '好不容易爬起来…走慢点，快出暗巷了。',
          tone: 'warn',
          expiresAt: simTime + 3.0,
        };
      }

      // 1) Puddle #1 around t = 100s
      if (!state.actFlags.act3_puddle1_started && simTime >= 100.0 + d) {
        state.actFlags = { ...state.actFlags, act3_puddle1_started: true };
        state.puddleDarkExposure = 0;
        state.bubble = {
          text: '前面好像积水了，看不清路……',
          tone: 'warn',
          expiresAt: simTime + 3.5,
        };
        state.systemAlert = {
          text: '[ALERT] 水坑预警 #1！短开【手电筒】3 秒绕过，用完速关！',
          level: 'warn',
          expiresAt: simTime + 4.5,
        };
      }

      if (state.actFlags.act3_puddle1_started && !state.actFlags.act3_puddle1_done) {
        state = stepAct3Puddle(state, 1);
      }

      // 2) Dark Alley Fork around t = 119s + d
      else if (
        state.actFlags.act3_puddle1_done &&
        !state.actFlags.act3_fork_started &&
        simTime >= 119.0 + d
      ) {
        const launched = launchProcessWithColdStart(state, 'maps', {
          isCritical: true,
          badge: '认路中',
        });
        state = launched.state;
        state.actFlags = { ...state.actFlags, act3_fork_started: true };
        state.ownerState = 'checking_map';
        state.task = {
          id: 'act3_fork',
          label: '暗巷岔路口认路',
          progress: 0,
          target: 4.0,
          blockedReason: null,
          completed: false,
        };
        state.bubble = {
          text: '这巷子绕晕了，左拐还是右拐来着？',
          tone: 'normal',
          expiresAt: simTime + 3.8,
        };
        state.systemAlert = {
          text: '[INFO] 岔路口刚需：开启 GPS + ≥ 4G + 亮度 ≥ 60% 认路 4 秒，认完即杀！',
          level: 'info',
          expiresAt: simTime + 5.0,
        };
      } else if (state.actFlags.act3_fork_started && !state.actFlags.act3_fork_done && state.task) {
        const hasMaps = hasProcess(state.processes, 'maps');
        const brightOk = state.hardware.brightness >= 60;
        const netOk = isHighSpeedNet(state.hardware.network);
        const gpsOk = state.hardware.gps;

        let blockedReason: string | null = null;
        if (!hasMaps) {
          blockedReason = '地图导航被强杀！等待机主重新点开';
        } else if (!brightOk) {
          blockedReason = SYSTEM_LOGS.brightnessLowFail;
        } else if (!netOk) {
          blockedReason = '2G/断网无法加载矢量地图（需 ≥ 4G）！';
        } else if (!gpsOk) {
          blockedReason = '未开启 GPS，地图无法定位当前岔路口！';
        }

        if (blockedReason) {
          state.ownerState = 'frustrated';
          state.frustration = Math.min(100, state.frustration + 14 * SIM_DT);
          state.task = {
            ...state.task,
            progress: Math.max(0, state.task.progress - 0.1 * SIM_DT),
            blockedReason,
          };

          if (!state.bubble) {
            state.bubble = {
              text: !gpsOk
                ? '地图没有定位小蓝点，快开 GPS！'
                : !netOk
                  ? '地图一片白加载不出来，需要 4G！'
                  : !brightOk
                    ? '屏幕太暗了，暴雨里根本看不清路线！'
                    : '地图怎么闪退了？',
              tone: 'urgent',
              expiresAt: simTime + 2.4,
            };
          }

          if (state.frustration >= 60) {
            state = applyFrustrationTakeover(state, 'maps', true, true);
          }
        } else {
          const speedBonus = state.hardware.network === '5G' ? 1.25 : 1.0;
          const nextProgress = Math.min(state.task.target, state.task.progress + SIM_DT * speedBonus);
          state.ownerState = 'checking_map';
          state.task = {
            ...state.task,
            progress: nextProgress,
            blockedReason: null,
          };

          if (nextProgress >= state.task.target) {
            state.actFlags = { ...state.actFlags, act3_fork_done: true };
            state.task = {
              ...state.task,
              progress: state.task.target,
              blockedReason: null,
              completed: true,
            };
            state.processes = setProcessCritical(state.processes, 'maps', false, '认路后可杀');
            state.frustration = Math.max(0, state.frustration - 18);
            state.ownerState = 'relieved';
            state.bubble = {
              text: '哦，右拐出去就是主路了。',
              tone: 'relief',
              expiresAt: simTime + 3.8,
            };
            state.systemAlert = {
              text: '[提示] 认路完成！请立刻关 GPS、降亮度并左滑强杀【地图导航】！',
              level: 'success',
              expiresAt: simTime + 6.5,
            };
            state.lastEvents = [
              ...state.lastEvents,
              { type: 'task_complete', time: simTime, detail: 'act3_fork' },
            ];
          }
        }
      }

      // 3) Puddle #2 around t = 136s + d
      else if (
        state.actFlags.act3_fork_done &&
        !state.actFlags.act3_puddle2_started &&
        simTime >= 136.0 + d
      ) {
        state.actFlags = { ...state.actFlags, act3_puddle2_started: true };
        state.puddleDarkExposure = 0;
        state.bubble = {
          text: '巷口又有一滩深积水，再照一下路！',
          tone: 'warn',
          expiresAt: simTime + 3.5,
        };
        state.systemAlert = {
          text: '[ALERT] 水坑预警 #2！短开【手电筒】3 秒绕过，通过后速关！',
          level: 'warn',
          expiresAt: simTime + 4.5,
        };
      } else if (state.actFlags.act3_puddle2_started && !state.actFlags.act3_puddle2_done) {
        state = stepAct3Puddle(state, 2);
      }

      if (
        state.hardware.flashlight &&
        (!state.task || state.task.completed || state.task.id === 'act3_fork') &&
        !state.systemAlert &&
        state.tickCount % 25 === 0
      ) {
        state.systemAlert = {
          text: SYSTEM_LOGS.flashlightOn,
          level: 'danger',
          expiresAt: simTime + 2.4,
        };
      }

      if (
        state.actFlags.act3_fork_done &&
        state.actFlags.act3_puddle2_done &&
        simTime >= state.puddleTripUntil &&
        simTime >= ACTS_META[3].endSec + state.delayOffsetSec
      ) {
        state = transitionToAct(state, 4);
      }
    }
  }

  // =========================================================================
  // ACT 4: 23:59 路口叫车 (150 - 205s + delayOffsetSec)
  // =========================================================================
  else if (state.act === 4) {
    if (!state.actFlags.act4_ride_started && simTime >= 152.0 + d) {
      const launched = launchProcessWithColdStart(state, 'ride_hail', {
        isCritical: true,
        badge: '呼叫中',
      });
      state = launched.state;
      state.actFlags = { ...state.actFlags, act4_ride_started: true };
      state.ownerState = 'waiting_car';
      state.task = {
        id: 'act4_ride_match',
        label: '北门路口定位叫车',
        progress: 0,
        target: 8.0,
        blockedReason: null,
        completed: false,
      };
      state.bubble = {
        text: '走不动了，叫辆车吧，最后 800 米。',
        tone: 'normal',
        expiresAt: simTime + 3.5,
      };
      state.systemAlert = {
        text: '[INFO] 刚需触发：开启 ≥ 4G + GPS 定位，保持【滴滴/网约车】匹配 8 秒。',
        level: 'info',
        expiresAt: simTime + 5.0,
      };
    }

    // Gentle low-battery music sacrifice hint when battery <= 2% and music still alive
    if (
      state.displayPercent <= 2 &&
      hasProcess(state.processes, 'music') &&
      !state.actFlags.act4_music_hint_shown &&
      simTime >= 160.0 + d
    ) {
      state.actFlags = { ...state.actFlags, act4_music_hint_shown: true };
      state.systemAlert = {
        text: SYSTEM_LOGS.musicLowBatteryHint,
        level: 'info',
        expiresAt: simTime + 4.5,
      };
    }

    if (state.actFlags.act4_ride_started && !state.actFlags.act4_ride_matched && state.task) {
      const hasRide = hasProcess(state.processes, 'ride_hail');
      const netOk = isHighSpeedNet(state.hardware.network);
      const gpsOk = state.hardware.gps;

      let blockedReason: string | null = null;
      if (!hasRide) {
        blockedReason = '网约车被强杀！等待机主重新发起叫车';
      } else if (!netOk) {
        blockedReason = '2G/断网无法叫车！需切换至 4G 或 5G';
      } else if (!gpsOk) {
        blockedReason = '未开启 GPS 定位，司机无法确认上车点！';
      }

      if (blockedReason) {
        state.ownerState = 'frustrated';
        state.frustration = Math.min(100, state.frustration + 14 * SIM_DT);
        state.task = {
          ...state.task,
          progress: Math.max(0, state.task.progress - 0.1 * SIM_DT),
          blockedReason,
        };

        if (!state.bubble) {
          state.bubble = {
            text: !netOk
              ? '2G 网根本刷不出附近车辆啊！'
              : !gpsOk
                ? '定位飘走了，快开 GPS 啊！'
                : '叫车软件怎么崩了？',
            tone: 'urgent',
            expiresAt: simTime + 2.5,
          };
        }

        if (state.frustration >= 60) {
          state = applyFrustrationTakeover(state, 'ride_hail', true, true);
        }
      } else {
        const speedBonus = state.hardware.network === '5G' ? 1.25 : 1.0;
        const nextProgress = Math.min(state.task.target, state.task.progress + SIM_DT * speedBonus);
        state.ownerState = 'waiting_car';
        state.task = {
          ...state.task,
          progress: nextProgress,
          blockedReason: null,
        };

        if (nextProgress >= state.task.target) {
          state.actFlags = { ...state.actFlags, act4_ride_matched: true };
          state.task = {
            ...state.task,
            progress: state.task.target,
            blockedReason: null,
            completed: true,
          };
          state.processes = setProcessCritical(
            state.processes,
            'ride_hail',
            false,
            '已接单·可暂清',
            '苏A·88291 已接单，距您 300 米，预计 2 分钟到达北门。'
          );
          state.frustration = Math.max(0, state.frustration - 22);
          state.ownerState = 'relieved';
          state.bubble = {
            text: '苏A·88291 接单了，距我 300 米，2 分钟到北门！',
            tone: 'relief',
            expiresAt: simTime + 4.5,
          };
          state.systemAlert = {
            text: '[提示] 司机已接单！请立刻关闭 GPS 并清理【网约车】止损，守住最后 1%！',
            level: 'success',
            expiresAt: simTime + 8.0,
          };
          state.lastEvents = [
            ...state.lastEvents,
            { type: 'task_complete', time: simTime, detail: 'act4_ride_match' },
          ];
        }
      }
    }

    if (
      state.actFlags.act4_ride_matched &&
      state.hardware.gps &&
      !state.systemAlert &&
      state.tickCount % 30 === 0
    ) {
      state.systemAlert = {
        text: '[WARN] 司机已接单，GPS 仍在白白消耗 1.2 mA/s！请立即关闭！',
        level: 'warn',
        expiresAt: simTime + 2.6,
      };
    }

    if (state.actFlags.act4_ride_matched && simTime >= ACTS_META[4].endSec + d) {
      return enterAct5(state);
    }
  }

  // =========================================================================
  // ACT 5: 00:04 终局 1% 双线极限保活窗口 (15s window -> hold 12s -> Ending C)
  // =========================================================================
  else if (state.act === 5 && state.act5Mode === 'dual_window') {
    const nextElapsed = Math.round((state.act5WindowElapsed + SIM_DT) * 10) / 10;
    const nextLeft = Math.max(0, Math.round((state.act5WindowLeft - SIM_DT) * 10) / 10);
    state.act5WindowElapsed = nextElapsed;
    state.act5WindowLeft = nextLeft;

    if (!state.actFlags.act5_final_rogue_spawned && nextElapsed >= ACT5_FINAL_ROGUE_TIME) {
      state = spawnRogueProcess(state, 'ecommerce_popup');
      state.actFlags = { ...state.actFlags, act5_final_rogue_spawned: true };
      state.systemAlert = {
        text: '🚨 最后一波流氓弹窗！【某电商】拉满亮度 100%！秒杀它并压回 ≤ 15%！',
        level: 'danger',
        expiresAt: simTime + 4.0,
      };
    }

    const brightOk = state.hardware.brightness <= 15;
    const netOk = state.hardware.network === '2G';
    const hasActiveRogue = state.processes.some((p) => p.isRogue);
    const bothAlive =
      hasProcess(state.processes, 'final_ride') && hasProcess(state.processes, 'final_mom');

    let blockedReason: string | null = null;
    if (hasActiveRogue) {
      blockedReason = '流氓弹窗正在偷电！快左滑强杀！';
    } else if (!brightOk) {
      blockedReason = `当前亮度 ${state.hardware.brightness}% > 15%！快拉到 ≤ 15%！`;
    } else if (!netOk) {
      blockedReason = `当前基带 ${state.hardware.network}！快切换至 2G 保通话省电！`;
    } else if (state.hardware.gps || state.hardware.flashlight) {
      blockedReason = '请关闭多余的 GPS / 手电筒保住最后电量！';
    }

    if (!blockedReason && bothAlive) {
      const nextHold = Math.min(
        ACT5_DUAL_HOLD_TARGET_SEC,
        Math.round((state.act5DualHoldProgress + SIM_DT) * 10) / 10
      );
      state.act5DualHoldProgress = nextHold;
      state.task = {
        id: 'act5_dual_hold',
        label: `1% 极限双线保活（窗口余 ${nextLeft.toFixed(1)}s）`,
        progress: nextHold,
        target: ACT5_DUAL_HOLD_TARGET_SEC,
        blockedReason: null,
        completed: nextHold >= ACT5_DUAL_HOLD_TARGET_SEC,
      };

      if (nextHold >= ACT5_DUAL_HOLD_TARGET_SEC) {
        return recalcInstantMetrics({
          ...state,
          act5Mode: 'none',
          ending: 'C',
          isGameOver: true,
          ownerState: 'relieved',
          bubble: {
            text: '「妈，我刚上车，十分钟就到家啦，汤别关火。」——晚安，PowerDaemon。',
            tone: 'relief',
            expiresAt: simTime + 999,
          },
          systemAlert: {
            text: '🏆 触发隐藏真结局 C《1% 奇迹》！体面完成了今晚的使命！',
            level: 'success',
            expiresAt: simTime + 999,
          },
          lastEvents: [
            ...state.lastEvents,
            { type: 'ending_triggered', time: simTime, detail: 'C' },
          ],
        });
      }
    } else {
      state.task = {
        id: 'act5_dual_hold',
        label: `1% 极限双线保活（窗口余 ${nextLeft.toFixed(1)}s）`,
        progress: state.act5DualHoldProgress,
        target: ACT5_DUAL_HOLD_TARGET_SEC,
        blockedReason,
        completed: false,
      };
    }

    if (nextLeft <= 0 && state.mah > 0) {
      return recalcInstantMetrics({
        ...state,
        act5Mode: 'hard_lock',
        task: null,
        systemAlert: {
          text: '⚠️ 15 秒窗口已耗尽！电压跌破临界阈值，剩余供电仅够保活 1 个进程！',
          level: 'danger',
          expiresAt: simTime + 99,
        },
      });
    }
  }

  // =========================================================================
  // Emotion / Music frustration drift
  // =========================================================================
  const musicAlive = hasProcess(state.processes, 'music');
  const isBlocked = Boolean(state.task && state.task.blockedReason && !state.task.completed);
  if (!isBlocked && simTime >= state.puddleTripUntil) {
    if (musicAlive) {
      state.frustration = Math.max(0, state.frustration - 3.5 * SIM_DT);
    } else {
      state.frustration = Math.min(85, state.frustration + 0.35 * SIM_DT);
    }
  }

  if (
    !isBlocked &&
    simTime >= state.puddleTripUntil &&
    (state.ownerState === 'removing_earbuds' || state.ownerState === 'relieved') &&
    !state.bubble
  ) {
    state.ownerState = state.act === 2 ? 'subway_ride' : state.act >= 3 ? 'umbrella' : 'walking';
  }

  // =========================================================================
  // Power Integration (10Hz fixed step with calibrated POWER_TIME_SCALE)
  // =========================================================================
  const breakdown = computeDrainBreakdown(state.hardware, state.processes, state.inTunnel);
  const effectiveDt = SIM_DT * POWER_TIME_SCALE;
  const deltaMah = breakdown.total * effectiveDt;

  const nextMah = Math.max(0, state.mah - deltaMah);
  const nextDrainStats = {
    screen: state.drainStats.screen + breakdown.screen * effectiveDt,
    radioGps:
      state.drainStats.radioGps +
      (breakdown.network + breakdown.gps + breakdown.flashlight) * effectiveDt,
    regular: state.drainStats.regular + breakdown.regular * effectiveDt,
    rogue: state.drainStats.rogue + breakdown.rogue * effectiveDt,
  };

  const hadColdSpike = state.lastEvents.some(
    (e) => e.type === 'cold_start' || e.type === 'takeover'
  );
  const chartSample = hadColdSpike ? breakdown.total + 8.0 : breakdown.total;
  const nextHistory =
    state.drainHistory.length >= DRAIN_HISTORY_LEN
      ? [...state.drainHistory.slice(1), chartSample]
      : [...state.drainHistory, chartSample];

  const prevDisplayPercent = state.displayPercent;
  const nextDisplayPercent = computeDisplayPercent(nextMah);
  if (prevDisplayPercent > 1 && nextDisplayPercent === 1 && !state.actFlags.low_1pct_logged) {
    state.actFlags = { ...state.actFlags, low_1pct_logged: true };
    state.systemAlert = {
      text: SYSTEM_LOGS.lowBattery1Percent,
      level: 'danger',
      expiresAt: simTime + 4.5,
    };
  }

  let ending = state.ending;
  let isGameOver = state.isGameOver;
  let ownerState = state.ownerState;
  let act5Mode = state.act5Mode;

  if (nextMah <= 0) {
    ending = 'DEAD';
    isGameOver = true;
    ownerState = 'shutdown';
    act5Mode = 'none';
    state.bubble = {
      text: '……黑屏了。',
      tone: 'urgent',
      expiresAt: simTime + 999,
    };
    state.systemAlert = {
      text: '[CRITICAL] 0% 电压不足 · 系统强制关机（雨夜失联）',
      level: 'danger',
      expiresAt: simTime + 999,
    };
    state.lastEvents = [...state.lastEvents, { type: 'shutdown', time: simTime }];
  }

  return {
    ...state,
    mah: nextMah,
    displayPercent: nextDisplayPercent,
    currentDrainMa: breakdown.total,
    drainBreakdown: {
      screen: breakdown.screen,
      network: breakdown.network,
      gps: breakdown.gps,
      flashlight: breakdown.flashlight,
      regular: breakdown.regular,
      rogue: breakdown.rogue,
    },
    drainHistory: nextHistory,
    drainStats: nextDrainStats,
    brightnessSum: state.brightnessSum + state.hardware.brightness,
    brightnessSamples: state.brightnessSamples + 1,
    ownerState,
    ending,
    isGameOver,
    act5Mode,
  };
}
