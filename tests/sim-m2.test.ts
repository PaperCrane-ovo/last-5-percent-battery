import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  freezeProcess,
  killProcess,
  setBrightness,
  setFlashlight,
  setGps,
  setNetwork,
  SIM_DT,
  stepSim,
} from '../src/engine/batterySim';
import { spawnRogueProcess } from '../src/engine/rogueSpawner';
import type { SimState } from '../src/engine/types';

function advanceSeconds(state: SimState, seconds: number): SimState {
  const ticks = Math.round(seconds / SIM_DT);
  let cur = state;
  for (let i = 0; i < ticks; i++) {
    cur = stepSim(cur);
  }
  return cur;
}

describe('Milestone 2: Full 5-Act Script, 5 Rogue Classes & Freeze Mechanics', () => {
  it('Act 2: triggers 2.2 mA/s tunnel GPS spike, OS_Updater debut, and 2s boss-WeChat worker_hero', () => {
    let s = createInitialState({ seed: 42, startAct: 2 });
    expect(s.inTunnel).toBe(true);
    expect(s.drainBreakdown.gps).toBeCloseTo(2.2, 4);

    // Cut GPS immediately in tunnel
    s = setGps(s, false);
    expect(s.drainBreakdown.gps).toBe(0);

    // Advance to t = 55.5s (10.5s into Act 2) -> OS_Updater.apk debuts per 5.md
    s = advanceSeconds(s, 10.5);
    const updater = s.processes.find((p) => p.type === 'os_updater');
    expect(updater).toBeDefined();
    expect(updater?.drainRate).toBe(4.5);
    s = killProcess(s, updater!.id);
    expect(s.processes.some((p) => p.type === 'os_updater')).toBe(false);

    // Advance to t = 68.5s (13s more -> simTime = 68.5s) -> Boss message pops on WeChat!
    s = advanceSeconds(s, 13.0);
    expect(s.bossMsgAt).toBe(68.0);
    const wechat = s.processes.find((p) => p.type === 'wechat');
    expect(wechat).toBeDefined();
    expect(wechat?.badge).toBe('老板消息!');

    // Kill WeChat within 2.0s -> worker_hero unlocked!
    s = killProcess(s, wechat!.id);
    expect(s.actFlags.worker_hero).toBe(true);
    expect(s.killedLog.some((k) => k.note?.includes('老板消息'))).toBe(true);
  });

  it('Act 3: puddle bypass with flashlight vs dark trip (+10s delay & frustration)', () => {
    // Case A: Safe bypass using flashlight
    let safe = createInitialState({ seed: 42, startAct: 3 });
    safe = advanceSeconds(safe, 5.2); // t = 100.2s -> Puddle #1 active
    expect(safe.task?.id).toBe('act3_puddle_1');
    safe = setFlashlight(safe, true);
    safe = advanceSeconds(safe, 3.2);
    expect(safe.actFlags.act3_puddle1_done).toBe(true);
    expect(safe.delayOffsetSec).toBe(0);
    safe = setFlashlight(safe, false);

    // Case B: Ignore flashlight -> trip in puddle!
    let tripped = createInitialState({ seed: 42, startAct: 3 });
    tripped = advanceSeconds(tripped, 5.2);
    const frustBefore = tripped.frustration;
    tripped = advanceSeconds(tripped, 4.2); // exceeds 3.8s dark exposure
    expect(tripped.delayOffsetSec).toBe(10);
    expect(tripped.ownerState).toBe('puddle_trip');
    expect(tripped.frustration).toBeGreaterThan(frustBefore + 20);
  });

  it('Act 3: dark alley fork requires maps + GPS + >=4G + brightness >= 60%', () => {
    let s = createInitialState({ seed: 42, startAct: 3 });
    // Clear puddle #1
    s = advanceSeconds(s, 5.2);
    s = setFlashlight(s, true);
    s = advanceSeconds(s, 3.2);
    s = setFlashlight(s, false);

    // At t = 112s ecommerce_popup hijacks brightness to 100%; clear it promptly
    s = advanceSeconds(s, 9.0); // ~112.4s
    const ecom = s.processes.find((p) => p.type === 'ecommerce_popup');
    expect(ecom).toBeDefined();
    expect(s.hardware.brightness).toBe(100);
    s = killProcess(s, ecom!.id);
    s = setBrightness(s, 20);

    // Advance to fork at t = 119s (currently ~112.4s -> +7s)
    s = advanceSeconds(s, 7.0);
    expect(s.task?.id).toBe('act3_fork');
    expect(s.processes.some((p) => p.type === 'maps')).toBe(true);
    expect(s.task?.blockedReason).not.toBeNull();

    // Satisfy all requirements: brightness >= 60, 4G, GPS ON
    s = setBrightness(s, 65);
    s = setNetwork(s, '4G');
    s = setGps(s, true);
    s = advanceSeconds(s, 4.2);
    expect(s.actFlags.act3_fork_done).toBe(true);

    // Kill maps cleanly after 认路
    const maps = s.processes.find((p) => p.type === 'maps')!;
    s = killProcess(s, maps.id);
    expect(s.processes.some((p) => p.type === 'maps')).toBe(false);
  });

  it('Rogue mechanics: ecommerce_popup hijacks brightness to 100%, slash_price revives on swipe-kill and dies on freezeProcess', () => {
    let s = createInitialState({ seed: 42, startAct: 3 });
    s = setBrightness(s, 15);
    expect(s.hardware.brightness).toBe(15);

    // Spawn ecommerce_popup -> brightness forcefully jumps to 100%!
    s = spawnRogueProcess(s, 'ecommerce_popup');
    expect(s.hardware.brightness).toBe(100);
    const ecom = s.processes.find((p) => p.type === 'ecommerce_popup')!;
    s = killProcess(s, ecom.id);
    expect(s.processes.some((p) => p.type === 'ecommerce_popup')).toBe(false);

    // Spawn slash_price (dual-process)
    s = spawnRogueProcess(s, 'slash_price');
    const slash = s.processes.find((p) => p.type === 'slash_price')!;
    expect(slash.requiresFreeze).toBe(true);

    // Normal swipe-kill -> disappears temporarily, revives 2.0s later!
    s = killProcess(s, slash.id);
    expect(s.processes.some((p) => p.type === 'slash_price')).toBe(false);
    s = advanceSeconds(s, 2.2);
    const revived = s.processes.find((p) => p.type === 'slash_price');
    expect(revived).toBeDefined();
    expect(revived?.reviveCount).toBe(1);

    // Deep freeze (0.8s hold) -> permanently gone!
    s = freezeProcess(s, revived!.id);
    expect(s.processes.some((p) => p.type === 'slash_price')).toBe(false);
    s = advanceSeconds(s, 3.0);
    expect(s.processes.some((p) => p.type === 'slash_price')).toBe(false);
  });

  it('Extreme micro-management bot traverses Acts 1 -> 4 cleanly and enters Act 5 with >= 42 mAh', () => {
    let s = createInitialState({ seed: 42, startAct: 1 });

    // Kill music and wechat immediately at start for extreme battery preservation
    for (const p of [...s.processes]) {
      if (p.type === 'music' || p.type === 'wechat') {
        s = killProcess(s, p.id);
      }
    }
    s = setGps(s, false);

    // Step through up to 220s with reactive optimal bot
    for (let i = 0; i < 2200; i++) {
      if (s.isGameOver || s.act === 5) break;

      // Immediately handle any active rogues (freeze slash_price after 0.8s, kill others after 0.3s)
      for (const p of [...s.processes]) {
        if (p.isRogue) {
          const age = s.simTime - p.spawnedAt;
          if (p.requiresFreeze && age >= 0.8) {
            s = freezeProcess(s, p.id);
          } else if (!p.requiresFreeze && age >= 0.3) {
            s = killProcess(s, p.id);
          }
        }
        // Snipe boss WeChat within 0.4s
        if (p.type === 'wechat' && p.badge === '老板消息!' && s.simTime - p.spawnedAt >= 0.3) {
          s = killProcess(s, p.id);
        }
        // Kill non-critical regular apps immediately after tasks finish
        if (p.kind === 'regular' && !p.isCritical) {
          s = killProcess(s, p.id);
        }
      }

      // Optimal hardware scheduling per active task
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
        // Idle ultra-low power state
        s = setBrightness(s, 10);
        s = setNetwork(s, 'OFF');
        s = setGps(s, false);
        s = setFlashlight(s, false);
      }

      s = stepSim(s);
    }

    expect(s.isGameOver).toBe(false);
    expect(s.act).toBe(5);
    expect(s.act5Mode).toBe('dual_intro');
    expect(s.mah).toBeGreaterThanOrEqual(42);
    expect(s.actFlags.worker_hero).toBe(true);
    expect(s.rogueSpawnCount).toBeGreaterThanOrEqual(5);
  });
});
