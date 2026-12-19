import { describe, expect, it } from 'vitest';
import { evaluateAchievements } from '../src/data/endings';
import {
  chooseFinalSacrifice,
  createInitialState,
  freezeProcess,
  killProcess,
  setBrightness,
  setFlashlight,
  setGps,
  setNetwork,
  startAct5DualWindow,
  stepSim,
} from '../src/engine/batterySim';
import type { SimState } from '../src/engine/types';

/**
 * Deterministic Numerical Balance Regression Suite (seed = 42)
 * Validates all 4 player strategy archetypes per Section 7.2:
 *   1. AFK / Do Nothing -> Must shut down before Act 3 ends
 *   2. Scorched-Earth All-Off -> Must exhaust battery via repeated frustration cold-starts
 *   3. Regular On-Demand Scheduling -> Enters Act 5 steadily in [15, 35] mAh (hard-lock A/B)
 *   4. Extreme Micro-Management -> Enters Act 5 steadily >= 42 mAh & wins True Ending C
 */

function runAfkBot(seed: number): SimState {
  let s = createInitialState({ seed, startAct: 1 });
  for (let i = 0; i < 2200; i++) {
    if (s.isGameOver || s.act === 5) break;
    s = stepSim(s);
  }
  return s;
}

function runScorchedEarthBot(seed: number): SimState {
  let s = createInitialState({ seed, startAct: 1 });
  for (let i = 0; i < 2200; i++) {
    if (s.isGameOver || s.act === 5) break;

    // Every 0.5s aggressively kills ALL processes & disables ALL hardware
    if (i % 5 === 0) {
      s = setBrightness(s, 10);
      s = setNetwork(s, 'OFF');
      s = setGps(s, false);
      s = setFlashlight(s, false);
      for (const p of [...s.processes]) {
        if (p.requiresFreeze) {
          s = freezeProcess(s, p.id);
        } else {
          s = killProcess(s, p.id);
        }
      }
    }

    s = stepSim(s);
  }
  return s;
}

function runRegularOnDemandBot(seed: number): SimState {
  let s = createInitialState({ seed, startAct: 1 });

  for (let i = 0; i < 2400; i++) {
    if (s.isGameOver || s.act === 5) break;

    // Realistic on-demand human player:
    // - Keeps Rainy-Night Lo-Fi music during subway commute, sacrifices it in Act 3 storm
    // - Keeps WeChat until Wang Zong's 68s boss message and snipes it within 0.9s
    // - Reacts to rogues in ~1.2s (freezes slash_price in ~1.4s), cleans finished regular apps ~1.5s later
    // - Idles at comfortable 20% screen brightness, network OFF when idle (2G in Act 4 wait), GPS/flashlight on-demand
    for (const p of [...s.processes]) {
      const age = s.simTime - p.spawnedAt;
      if (p.isRogue) {
        if (p.requiresFreeze && age >= 1.4) {
          s = freezeProcess(s, p.id);
        } else if (!p.requiresFreeze && age >= 1.2) {
          s = killProcess(s, p.id);
        }
      } else if (
        p.type === 'wechat' &&
        p.badge === '老板消息!' &&
        s.bossMsgAt !== null &&
        s.simTime - s.bossMsgAt >= 0.9
      ) {
        s = killProcess(s, p.id);
      } else if (p.kind === 'regular' && !p.isCritical && age >= 4.5) {
        s = killProcess(s, p.id);
      } else if (p.type === 'music' && s.act >= 2) {
        // Regular player turns off Lo-Fi music when entering Act 2 subway tunnel to save battery
        s = killProcess(s, p.id);
      }
    }

    const taskId = s.task && !s.task.completed ? s.task.id : null;
    if (taskId === 'act1_gate_scan') {
      s = setBrightness(s, 65);
      s = setNetwork(s, '4G');
      s = setGps(s, s.simTime < 8);
      s = setFlashlight(s, false);
    } else if (taskId === 'act3_puddle_1' || taskId === 'act3_puddle_2') {
      s = setBrightness(s, 18);
      s = setNetwork(s, 'OFF');
      s = setGps(s, false);
      s = setFlashlight(s, true);
    } else if (taskId === 'act3_fork') {
      s = setBrightness(s, 65);
      s = setNetwork(s, '4G');
      s = setGps(s, true);
      s = setFlashlight(s, false);
    } else if (taskId === 'act4_ride_match') {
      s = setBrightness(s, 18);
      s = setNetwork(s, '4G');
      s = setGps(s, true);
      s = setFlashlight(s, false);
    } else {
      if (!s.processes.some((p) => p.type === 'ecommerce_popup')) {
        s = setBrightness(s, 18);
      }
      s = setNetwork(s, s.act === 4 && s.actFlags.act4_ride_matched ? '2G' : 'OFF');
      s = setGps(s, false);
      s = setFlashlight(s, false);
    }

    s = stepSim(s);
  }
  return s;
}

function runExtremeMicroBot(seed: number): SimState {
  let s = createInitialState({ seed, startAct: 1 });

  // Cut emotional background apps right at start for maximum battery preservation
  for (const p of [...s.processes]) {
    if (p.type === 'music' || p.type === 'wechat') {
      s = killProcess(s, p.id);
    }
  }
  s = setGps(s, false);

  for (let i = 0; i < 2600; i++) {
    if (s.isGameOver) break;

    // Enter 15s dual-keepalive window immediately upon reaching Act 5
    if (s.act === 5 && s.act5Mode === 'dual_intro') {
      s = startAct5DualWindow(s);
    }

    // Surgical process cleanup (<= 0.4s kill, 0.8s exact freeze)
    for (const p of [...s.processes]) {
      const age = s.simTime - p.spawnedAt;
      if (p.isRogue) {
        if (p.requiresFreeze && age >= 0.8) {
          s = freezeProcess(s, p.id);
        } else if (!p.requiresFreeze && age >= 0.3) {
          s = killProcess(s, p.id);
        }
      } else if (p.type === 'wechat' && p.badge === '老板消息!' && age >= 0.3) {
        s = killProcess(s, p.id);
      } else if (p.kind === 'regular' && !p.isCritical) {
        s = killProcess(s, p.id);
      }
    }

    if (s.act === 5 && s.act5Mode === 'dual_window') {
      s = setBrightness(s, 10);
      s = setNetwork(s, '2G');
      s = setGps(s, false);
      s = setFlashlight(s, false);
    } else {
      const taskId = s.task && !s.task.completed ? s.task.id : null;
      if (taskId === 'act1_gate_scan') {
        s = setBrightness(s, 60);
        s = setNetwork(s, '4G');
        s = setGps(s, false);
        s = setFlashlight(s, false);
      } else if (taskId === 'act3_puddle_1' || taskId === 'act3_puddle_2') {
        s = setBrightness(s, 10);
        s = setNetwork(s, 'OFF');
        s = setGps(s, false);
        s = setFlashlight(s, true);
      } else if (taskId === 'act3_fork') {
        s = setBrightness(s, 60);
        s = setNetwork(s, '4G');
        s = setGps(s, true);
        s = setFlashlight(s, false);
      } else if (taskId === 'act4_ride_match') {
        s = setBrightness(s, 10);
        s = setNetwork(s, '4G');
        s = setGps(s, true);
        s = setFlashlight(s, false);
      } else {
        s = setBrightness(s, 10);
        s = setNetwork(s, 'OFF');
        s = setGps(s, false);
        s = setFlashlight(s, false);
      }
    }

    s = stepSim(s);
  }
  return s;
}

describe('Deterministic Balance Regression (seed=42)', () => {
  it('Strategy 1 (挂机不管): must shut down before Act 3 ends', () => {
    const res = runAfkBot(42);
    expect(res.isGameOver).toBe(true);
    expect(res.ending).toBe('DEAD');
    expect(res.mah).toBe(0);
    expect(res.act).toBeLessThanOrEqual(3);
    expect(res.simTime).toBeLessThan(150);
  });

  it('Strategy 2 (一刀切全关): must die from repeated frustration cold-starts', () => {
    const res = runScorchedEarthBot(42);
    expect(res.isGameOver).toBe(true);
    expect(res.ending).toBe('DEAD');
    expect(res.mah).toBe(0);
    expect(res.coldStartCount).toBeGreaterThanOrEqual(4);
    expect(res.act).toBeLessThan(5);
  });

  it('Strategy 3 (常规按需调度): stably enters Act 5 with 15..35 mAh triggering binary choice', () => {
    const res = runRegularOnDemandBot(42);
    expect(res.isGameOver).toBe(false);
    expect(res.act).toBe(5);
    expect(res.act5Mode).toBe('hard_lock');
    expect(res.act5EntryMah).not.toBeNull();
    expect(res.act5EntryMah!).toBeGreaterThanOrEqual(15);
    expect(res.act5EntryMah!).toBeLessThanOrEqual(35);

    // Resolving binary choice reaches Ending A or B cleanly
    const endingB = chooseFinalSacrifice(res, 'final_ride');
    expect(endingB.ending).toBe('B');
    expect(endingB.isGameOver).toBe(true);
  });

  it('Strategy 4 (极限微操策略): stably enters Act 5 with >= 42 mAh and wins Hidden True Ending C', () => {
    const res = runExtremeMicroBot(42);
    expect(res.act).toBe(5);
    expect(res.act5EntryMah).not.toBeNull();
    expect(res.act5EntryMah!).toBeGreaterThanOrEqual(42);
    expect(res.isGameOver).toBe(true);
    expect(res.ending).toBe('C');
    expect(res.mah).toBeGreaterThan(0);

    const achievements = evaluateAchievements(res);
    expect(achievements.find((a) => a.id === 'miracle_1_percent')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'worker_hero')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'night_vision')?.unlocked).toBe(true);
    expect(achievements.find((a) => a.id === 'rogue_bane')?.unlocked).toBe(true);
  });

  it('Cross-seed stability: Regular lands in 15..35 mAh and Extreme beats True Ending C across multiple seeds', () => {
    for (const seed of [7, 42, 2026]) {
      const reg = runRegularOnDemandBot(seed);
      expect(reg.act).toBe(5);
      expect(reg.act5Mode).toBe('hard_lock');
      expect(reg.act5EntryMah!).toBeGreaterThanOrEqual(15);
      expect(reg.act5EntryMah!).toBeLessThanOrEqual(35);

      const ext = runExtremeMicroBot(seed);
      expect(ext.act5EntryMah!).toBeGreaterThanOrEqual(42);
      expect(ext.ending).toBe('C');
    }
  });
});
