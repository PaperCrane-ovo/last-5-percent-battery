import { describe, expect, it } from 'vitest';
import {
  COLD_START_PENALTY_MAH,
  computeBrightnessDrain,
  computeDisplayPercent,
  computeGpsDrain,
  createInitialState,
  killProcess,
  setBrightness,
  setFlashlight,
  setGps,
  setNetwork,
  SIM_DT,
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

describe('Milestone 1: 10Hz Battery Simulation Kernel', () => {
  it('enforces exact nonlinear battery display percentage thresholds', () => {
    expect(computeDisplayPercent(250.0)).toBe(5);
    expect(computeDisplayPercent(205.1)).toBe(5);
    expect(computeDisplayPercent(205.0)).toBe(4);
    expect(computeDisplayPercent(160.1)).toBe(4);
    expect(computeDisplayPercent(160.0)).toBe(3);
    expect(computeDisplayPercent(115.1)).toBe(3);
    expect(computeDisplayPercent(115.0)).toBe(2);
    expect(computeDisplayPercent(70.1)).toBe(2);
    expect(computeDisplayPercent(70.0)).toBe(1);
    expect(computeDisplayPercent(0.1)).toBe(1);
    expect(computeDisplayPercent(0)).toBe(0);
    expect(computeDisplayPercent(-5)).toBe(0);
  });

  it('computes exact hardware power draw formulas', () => {
    expect(computeBrightnessDrain(10)).toBeCloseTo(0.4, 5);
    expect(computeBrightnessDrain(100)).toBeCloseTo(2.8, 5);
    expect(computeBrightnessDrain(55)).toBeCloseTo(1.6, 5);
    expect(computeGpsDrain(false, false)).toBe(0);
    expect(computeGpsDrain(true, false)).toBe(1.2);
    expect(computeGpsDrain(true, true)).toBe(2.2);
  });

  it('runs deterministically at 10Hz with identical seed and inputs', () => {
    const a = advanceSeconds(createInitialState({ seed: 42 }), 15);
    const b = advanceSeconds(createInitialState({ seed: 42 }), 15);
    expect(a.tickCount).toBe(150);
    expect(a.simTime).toBe(15);
    expect(a.mah).toBe(b.mah);
    expect(a.frustration).toBe(b.frustration);
    expect(a.processes.map((p) => p.id)).toEqual(b.processes.map((p) => p.id));
  });

  it('completes Act 1 metro gate scan when brightness >= 60% and network >= 4G, then allows clean kill', () => {
    let s = createInitialState({ seed: 42, startAct: 1 });
    // Advance past t=4.0s when transit_code auto-launches
    s = advanceSeconds(s, 4.2);
    expect(s.processes.some((p) => p.type === 'transit_code')).toBe(true);
    expect(s.task?.id).toBe('act1_gate_scan');

    // Keep brightness 70% and 4G for 3.2s -> gate passes
    s = advanceSeconds(s, 3.2);
    expect(s.actFlags.act1_gate_passed).toBe(true);

    // Owner never closes transit_code automatically
    const transit = s.processes.find((p) => p.type === 'transit_code');
    expect(transit).toBeDefined();
    expect(transit?.isCritical).toBe(false);

    // Player kills transit_code, lowers brightness, turns off GPS
    const drainBefore = s.currentDrainMa;
    s = killProcess(s, transit!.id);
    s = setBrightness(s, 20);
    s = setGps(s, false);
    expect(s.currentDrainMa).toBeLessThan(drainBefore - 2.5);

    // Confirm transit_code stays dead (no relaunch after passing gate)
    s = advanceSeconds(s, 5);
    expect(s.processes.some((p) => p.type === 'transit_code')).toBe(false);
  });

  it('blocks Act 1 scan at low brightness and triggers frustration takeover (+8.0 mAh)', () => {
    let s = createInitialState({ seed: 42, startAct: 1 });
    s = setBrightness(s, 25); // too dark (< 60%)
    s = advanceSeconds(s, 4.2);
    expect(s.task?.blockedReason).toContain('60%');

    const mahBeforeTakeover = s.mah;
    // Wait until frustration climbs >= 60 (~4.5s)
    s = advanceSeconds(s, 5.0);
    expect(s.coldStartCount).toBeGreaterThanOrEqual(1);
    expect(s.hardware.brightness).toBeGreaterThanOrEqual(85);
    expect(mahBeforeTakeover - s.mah).toBeGreaterThan(COLD_START_PENALTY_MAH);
  });

  it('penalizes killing transit_code mid-scan with +8.0 mAh cold-start spike', () => {
    let s = createInitialState({ seed: 42, startAct: 1 });
    s = advanceSeconds(s, 4.2);
    const transit = s.processes.find((p) => p.type === 'transit_code')!;
    s = killProcess(s, transit.id);
    expect(s.processes.some((p) => p.type === 'transit_code')).toBe(false);

    // Within 2s (< 5s cold start window), owner relaunches transit_code
    s = advanceSeconds(s, 2.2);
    expect(s.processes.some((p) => p.type === 'transit_code')).toBe(true);
    expect(s.coldStartCount).toBe(1);
  });

  it('completes Act 4 ride-hailing causal loop (>= 4G + GPS for 8s) and rewards cutting GPS after match', () => {
    let s = createInitialState({ seed: 42, startAct: 4, overrideMah: 95 });
    // Advance to t = 153s (ride_hail launches at 152.5s)
    s = advanceSeconds(s, 3.0);
    expect(s.processes.some((p) => p.type === 'ride_hail')).toBe(true);
    expect(s.task?.id).toBe('act4_ride_match');
    // Starts at 2G + GPS OFF -> should be blocked
    expect(s.task?.blockedReason).not.toBeNull();

    // Enable 4G + GPS
    s = setNetwork(s, '4G');
    s = setGps(s, true);
    s = setFlashlight(s, false);

    // Wait 8.2s -> driver accepts
    s = advanceSeconds(s, 8.2);
    expect(s.actFlags.act4_ride_matched).toBe(true);

    // Cut GPS immediately after match -> drain drops by 1.2 mA/s
    const drainWithGps = s.currentDrainMa;
    s = setGps(s, false);
    expect(drainWithGps - s.currentDrainMa).toBeCloseTo(1.2, 4);
  });
});
