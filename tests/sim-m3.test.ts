import { describe, expect, it } from 'vitest';
import { ENDINGS_DATA, evaluateAchievements } from '../src/data/endings';
import {
  chooseFinalSacrifice,
  createInitialState,
  killProcess,
  setBrightness,
  setNetwork,
  SIM_DT,
  startAct5DualWindow,
  stepSim,
} from '../src/engine/batterySim';
import type { SimState } from '../src/engine/types';

function advanceSeconds(state: SimState, seconds: number): SimState {
  const ticks = Math.round(seconds / SIM_DT);
  let cur = state;
  for (let i = 0; i < ticks; i++) {
    cur = stepSim(cur);
  }
  return cur;
}

describe('Milestone 3: Act 5 Endings & 6 Achievements', () => {
  it('Hard-locks Act 5 when mah < 42 and resolves Ending A (kill mom) and Ending B (kill ride)', () => {
    const base = createInitialState({ seed: 42, startAct: 5, overrideMah: 30 });
    expect(base.act).toBe(5);
    expect(base.act5Mode).toBe('hard_lock');
    expect(base.processes.some((p) => p.type === 'final_ride')).toBe(true);
    expect(base.processes.some((p) => p.type === 'final_mom')).toBe(true);

    const endA = chooseFinalSacrifice(base, 'final_mom');
    expect(endA.ending).toBe('A');
    expect(endA.isGameOver).toBe(true);
    expect(ENDINGS_DATA[endA.ending!].stamp).toBe('安全到家');

    const endB = chooseFinalSacrifice(base, 'final_ride');
    expect(endB.ending).toBe('B');
    expect(endB.isGameOver).toBe(true);
    expect(ENDINGS_DATA[endB.ending!].stamp).toBe('语音接通');

    const achsB = evaluateAchievements(endB);
    expect(achsB.find((a) => a.id === 'cyber_filial')?.unlocked).toBe(true);
    expect(achsB.find((a) => a.id === 'miracle_1_percent')?.unlocked).toBe(false);
  });

  it('Unlocks 15s dual-keepalive window when mah >= 42 and achieves True Ending C after holding 12s + clearing final rogue', () => {
    let s = createInitialState({ seed: 42, startAct: 5, overrideMah: 45 });
    expect(s.act5Mode).toBe('dual_intro');

    s = startAct5DualWindow(s);
    expect(s.act5Mode).toBe('dual_window');

    // Immediately configure extreme survival mode: brightness <= 15%, 2G, kill music if alive
    const music = s.processes.find((p) => p.type === 'music');
    if (music) s = killProcess(s, music.id);
    s = setBrightness(s, 12);
    s = setNetwork(s, '2G');

    // Step through the 15s window reacting promptly to the 3.0s final ecommerce_popup
    for (let i = 0; i < 160; i++) {
      if (s.isGameOver) break;
      for (const p of [...s.processes]) {
        if (p.isRogue && s.simTime - p.spawnedAt >= 0.3) {
          s = killProcess(s, p.id);
        }
      }
      if (s.hardware.brightness > 15) {
        s = setBrightness(s, 12);
      }
      s = stepSim(s);
    }

    expect(s.isGameOver).toBe(true);
    expect(s.ending).toBe('C');
    expect(s.mah).toBeGreaterThan(0);
    expect(s.actFlags.act5_final_rogue_spawned).toBe(true);

    const achs = evaluateAchievements(s);
    expect(achs.find((a) => a.id === 'miracle_1_percent')?.unlocked).toBe(true);
    expect(achs.find((a) => a.id === 'night_vision')?.unlocked).toBe(true);
  });

  it('Falls back to hard_lock if 15s dual window expires with remaining battery, or DEAD if drained', () => {
    let s = createInitialState({ seed: 42, startAct: 5, overrideMah: 150 });
    s = startAct5DualWindow(s);
    // Keep 4G (wrong network mode) so dual hold progress stays 0 until 15s window expires
    s = setNetwork(s, '4G');
    s = setBrightness(s, 12);
    s = advanceSeconds(s, 15.2);

    expect(s.isGameOver).toBe(false);
    expect(s.act5Mode).toBe('hard_lock');

    // Conversely, ignoring the final ecommerce rogue at 45 mAh drains to DEAD
    let drained = createInitialState({ seed: 42, startAct: 5, overrideMah: 45 });
    drained = startAct5DualWindow(drained);
    drained = advanceSeconds(drained, 15.2);
    expect(drained.isGameOver).toBe(true);
    expect(drained.ending).toBe('DEAD');
  });

  it('Evaluates all 6 achievements accurately (cold_reaper, worker_hero, cyber_filial, miracle_1_percent, night_vision, rogue_bane)', () => {
    const base = createInitialState({ seed: 42, startAct: 5, overrideMah: 45 });
    const mockWin: SimState = {
      ...base,
      ending: 'C',
      isGameOver: true,
      act5Mode: 'none',
      brightnessSum: 2000,
      brightnessSamples: 100, // avg 20% <= 25%
      actFlags: { worker_hero: true },
      rogueSpawnCount: 5,
      allRoguesFastCleared: true,
      rogueSavedMah: 60,
      processes: [],
      killedLog: Array.from({ length: 12 }, (_, idx) => ({
        id: `k_${idx}`,
        type: 'os_updater',
        name: 'OS_Updater.apk',
        killedAt: idx * 10,
        isRogue: true,
        responseTime: 0.6,
        estimatedSavedMah: 10,
      })),
    };

    const achs = evaluateAchievements(mockWin);
    expect(achs.find((a) => a.id === 'cold_reaper')?.unlocked).toBe(true);
    expect(achs.find((a) => a.id === 'worker_hero')?.unlocked).toBe(true);
    expect(achs.find((a) => a.id === 'miracle_1_percent')?.unlocked).toBe(true);
    expect(achs.find((a) => a.id === 'night_vision')?.unlocked).toBe(true);
    expect(achs.find((a) => a.id === 'rogue_bane')?.unlocked).toBe(true);
    expect(achs.find((a) => a.id === 'cyber_filial')?.unlocked).toBe(false);
  });
});
