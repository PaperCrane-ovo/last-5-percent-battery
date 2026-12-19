import type { ActId, QaConfig } from './types';

/**
 * Parses URL QA debugging hooks:
 *   ?seed=42   - deterministic PRNG seed
 *   ?act=1..5  - jump directly to a specific act
 *   ?mah=45    - override starting mAh
 *   ?fast=1    - run simulation at 3x speed
 */
export function parseQaHooks(search?: string): QaConfig {
  const query =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';

  const params = new URLSearchParams(query);

  const seedRaw = params.get('seed');
  let seed = 42;
  if (seedRaw !== null && seedRaw.trim() !== '') {
    const parsed = Number(seedRaw);
    if (Number.isFinite(parsed)) {
      seed = Math.trunc(parsed);
    }
  }

  const actRaw = params.get('act');
  let startAct: ActId | null = null;
  if (actRaw !== null) {
    const parsed = Number(actRaw);
    if (parsed >= 1 && parsed <= 5 && Number.isInteger(parsed)) {
      startAct = parsed as ActId;
    }
  }

  const mahRaw = params.get('mah');
  let overrideMah: number | null = null;
  if (mahRaw !== null && mahRaw.trim() !== '') {
    const parsed = Number(mahRaw);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 250) {
      overrideMah = parsed;
    }
  }

  const fast = params.get('fast') === '1' || params.get('fast') === 'true';

  return {
    seed,
    startAct,
    overrideMah,
    fast,
  };
}
