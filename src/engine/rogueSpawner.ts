import { createProcessItem, PROCESS_CATALOG } from '../data/acts';
import { nextRandom } from './prng';
import type { ProcessItem, RogueProcessType, SimEvent, SimState } from './types';

export const ROGUE_POOL: readonly RogueProcessType[] = [
  'os_updater',
  'ecommerce_popup',
  'slash_price',
  'cloud_backup',
  'short_video',
];

/** Seconds between dual-process swipe-kill and automatic revival */
export const DUAL_PROCESS_REVIVE_DELAY = 2.0;

/** Duration required to long-press freeze a dual-process rogue (seconds) */
export const FREEZE_HOLD_DURATION_SEC = 0.8;

/** Random interval between seeded rogue raids (20..30s per spec) */
export const ROGUE_INTERVAL_MIN = 20.0;
export const ROGUE_INTERVAL_MAX = 30.0;

function hasRogueType(processes: ProcessItem[], type: RogueProcessType): boolean {
  return processes.some((p) => p.type === type);
}

/**
 * Computes next random rogue spawn interval in [20, 30] seconds using Mulberry32.
 */
export function rollNextRogueInterval(prngState: number): { interval: number; prngState: number } {
  const [r, nextState] = nextRandom(prngState);
  const interval = ROGUE_INTERVAL_MIN + r * (ROGUE_INTERVAL_MAX - ROGUE_INTERVAL_MIN);
  return {
    interval: Math.round(interval * 10) / 10,
    prngState: nextState,
  };
}

function pickRogueType(
  prngState: number,
  candidates: readonly RogueProcessType[],
  active: ProcessItem[]
): { type: RogueProcessType | null; prngState: number } {
  const available = candidates.filter((t) => !hasRogueType(active, t));
  if (available.length === 0) {
    return { type: null, prngState };
  }
  const [r, nextState] = nextRandom(prngState);
  const idx = Math.floor(r * available.length) % available.length;
  return { type: available[idx], prngState: nextState };
}

/**
 * Spawns a specific rogue process into SimState with its signature side-effects
 * and rich copywriting from 5.md.
 */
export function spawnRogueProcess(
  state: SimState,
  type: RogueProcessType,
  options?: { isRevival?: boolean; reviveCount?: number; originalSpawnedAt?: number }
): SimState {
  if (hasRogueType(state.processes, type)) {
    return state;
  }

  const tpl = PROCESS_CATALOG[type];
  const isRevival = options?.isRevival ?? false;
  const reviveCount = options?.reviveCount ?? 0;

  const badge = isRevival
    ? `复活 #${reviveCount} · 长按冻结`
    : tpl.defaultBadge;

  const proc: ProcessItem = {
    ...createProcessItem(type, options?.originalSpawnedAt ?? state.simTime, `rogue_${state.tickCount}`, {
      badge,
      subtitle: isRevival && tpl.reviveTaunt ? tpl.reviveTaunt : tpl.subtitle,
    }),
    stealthBottom: type === 'short_video',
    reviveCount,
  };

  let hardware = state.hardware;
  let systemAlert = state.systemAlert;
  let bubble = state.bubble;
  const events: SimEvent[] = [
    ...state.lastEvents,
    {
      type: isRevival ? 'rogue_revive' : 'rogue_spawn',
      time: state.simTime,
      detail: type,
    },
  ];

  if (type === 'ecommerce_popup') {
    hardware = {
      ...hardware,
      brightness: 100,
    };
    systemAlert = {
      text: `[ALERT] ${tpl.alertMsg}`,
      level: 'danger',
      expiresAt: state.simTime + 4.8,
    };
    bubble = {
      text: '手机怎么自己亮瞎眼了？发烫了！',
      tone: 'urgent',
      expiresAt: state.simTime + 3.2,
    };
  } else if (type === 'slash_price') {
    systemAlert = isRevival
      ? {
          text: `[ALERT] ${tpl.reviveTaunt}`,
          level: 'danger',
          expiresAt: state.simTime + 4.8,
        }
      : {
          text: `[ALERT] ${tpl.name}：${tpl.alertMsg}`,
          level: 'danger',
          expiresAt: state.simTime + 4.5,
        };
  } else if (type === 'os_updater') {
    systemAlert = {
      text: `[ALERT] 发现高耗电流氓进程！${tpl.alertMsg}`,
      level: 'danger',
      expiresAt: state.simTime + 4.5,
    };
  } else if (type === 'cloud_backup') {
    systemAlert = {
      text: `[ALERT] ${tpl.name}：${tpl.alertMsg}`,
      level: 'danger',
      expiresAt: state.simTime + 4.5,
    };
  } else if (type === 'short_video') {
    systemAlert = {
      text: `[WARN] 列表底部功耗异常升高：${tpl.alertMsg}`,
      level: 'warn',
      expiresAt: state.simTime + 3.8,
    };
  }

  return {
    ...state,
    hardware,
    processes: [...state.processes, proc],
    rogueSpawnCount: isRevival ? state.rogueSpawnCount : state.rogueSpawnCount + 1,
    systemAlert,
    bubble,
    lastEvents: events,
  };
}

/**
 * Processes pending dual-process revivals and scheduled / scripted rogue spawns each 10Hz tick.
 */
export function stepRogueSpawner(state: SimState): SimState {
  if (state.isGameOver || state.act5Mode === 'hard_lock' || state.act5Mode === 'dual_intro') {
    return state;
  }

  let next = state;

  // 1. Check pending dual-process revivals (2s after normal swipe-kill of slash_price)
  if (next.pendingRevivals.length > 0) {
    const stillPending = [];
    for (const rev of next.pendingRevivals) {
      if (next.simTime >= rev.reviveAt) {
        next = spawnRogueProcess(next, rev.type, {
          isRevival: true,
          reviveCount: rev.reviveCount,
          originalSpawnedAt: rev.originalSpawnedAt,
        });
      } else {
        stillPending.push(rev);
      }
    }
    next = { ...next, pendingRevivals: stillPending };
  }

  // No rogues during Act 1 tutorial (0-45s)
  if (next.act === 1) {
    return next;
  }

  const d = next.delayOffsetSec;

  // 2. Signature act-bound rogue story beats
  // Act 2 (55s): OS_Updater.apk debut
  if (next.act === 2 && !next.actFlags.rogue_act2_updater && next.simTime >= 55.0 + d) {
    next = spawnRogueProcess(next, 'os_updater');
    const rolled = rollNextRogueInterval(next.prngState);
    next = {
      ...next,
      prngState: rolled.prngState,
      nextRogueAt: next.simTime + rolled.interval,
      actFlags: { ...next.actFlags, rogue_act2_updater: true },
    };
    return next;
  }

  // Act 3 (112s): E-commerce 100% brightness hijack
  if (next.act === 3 && !next.actFlags.rogue_act3_ecom && next.simTime >= 112.0 + d) {
    next = spawnRogueProcess(next, 'ecommerce_popup');
    const rolled = rollNextRogueInterval(next.prngState);
    next = {
      ...next,
      prngState: rolled.prngState,
      nextRogueAt: Math.max(next.simTime + rolled.interval, 134.0 + d),
      actFlags: { ...next.actFlags, rogue_act3_ecom: true },
    };
    return next;
  }

  // Act 3 (132s): Dual-process slash_price
  if (next.act === 3 && !next.actFlags.rogue_act3_slash && next.simTime >= 132.0 + d) {
    next = spawnRogueProcess(next, 'slash_price');
    const rolled = rollNextRogueInterval(next.prngState);
    next = {
      ...next,
      prngState: rolled.prngState,
      nextRogueAt: next.simTime + rolled.interval,
      actFlags: { ...next.actFlags, rogue_act3_slash: true },
    };
    return next;
  }

  // Act 4 (165s): Cloud photo backup
  if (next.act === 4 && !next.actFlags.rogue_act4_cloud && next.simTime >= 165.0 + d) {
    next = spawnRogueProcess(next, 'cloud_backup');
    const rolled = rollNextRogueInterval(next.prngState);
    next = {
      ...next,
      prngState: rolled.prngState,
      nextRogueAt: next.simTime + rolled.interval,
      actFlags: { ...next.actFlags, rogue_act4_cloud: true },
    };
    return next;
  }

  // 3. Seeded random rogue raids strictly respecting 20-30s cadence (skip colliding right before scripted Act 4 cloud_backup)
  const waitingForAct4Cloud = next.act === 4 && !next.actFlags.rogue_act4_cloud;
  if (next.act >= 2 && next.act <= 4 && !waitingForAct4Cloud && next.simTime >= next.nextRogueAt) {
    let chosenType: RogueProcessType | null = null;
    let nextPrng = next.prngState;

    if (!next.actFlags.rogue_short_video_seen && next.simTime >= 75.0 + d) {
      chosenType = 'short_video';
    } else {
      const picked = pickRogueType(next.prngState, ROGUE_POOL, next.processes);
      chosenType = picked.type;
      nextPrng = picked.prngState;
    }

    const rolled = rollNextRogueInterval(nextPrng);
    next = {
      ...next,
      prngState: rolled.prngState,
      nextRogueAt: next.simTime + rolled.interval,
    };

    if (chosenType) {
      next = spawnRogueProcess(next, chosenType);
      if (chosenType === 'short_video') {
        next = {
          ...next,
          actFlags: { ...next.actFlags, rogue_short_video_seen: true },
        };
      }
    }
  }

  return next;
}
