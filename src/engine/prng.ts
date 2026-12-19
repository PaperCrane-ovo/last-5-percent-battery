/**
 * Mulberry32 deterministic PRNG.
 * Pure functional variant so state can live directly inside SimState
 * and stay 100% reproducible across Node Vitest and browser sessions.
 */
export function normalizeSeed(seed: number): number {
  const n = Math.trunc(seed);
  return (n >>> 0) || 0x9e3779b9;
}

/**
 * Advances Mulberry32 state by one step.
 * Returns [valueIn0To1, nextState].
 */
export function nextRandom(state: number): [number, number] {
  const nextState = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, nextState >>> 0];
}

export function createPrng(seed: number): () => number {
  let s = normalizeSeed(seed);
  return () => {
    const [val, next] = nextRandom(s);
    s = next;
    return val;
  };
}
