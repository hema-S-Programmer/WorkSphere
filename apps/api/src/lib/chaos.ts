import { env } from '../config/env';

export interface ChaosState {
  dbLatencyMs: number;
  simulateRedisOutage: boolean;
  simulateEmailFailure: boolean;
}

const chaosState: ChaosState = {
  dbLatencyMs: 0,
  simulateRedisOutage: false,
  simulateEmailFailure: false,
};

export const chaos = {
  getState(): ChaosState {
    return { ...chaosState };
  },
  updateState(patch: Partial<ChaosState>): ChaosState {
    if (!env.ENABLE_CHAOS_DRILLS) {
      throw new Error('Chaos drills are disabled in this environment');
    }
    if (typeof patch.dbLatencyMs === 'number') {
      chaosState.dbLatencyMs = Math.max(0, Math.min(5000, patch.dbLatencyMs));
    }
    if (typeof patch.simulateRedisOutage === 'boolean') {
      chaosState.simulateRedisOutage = patch.simulateRedisOutage;
    }
    if (typeof patch.simulateEmailFailure === 'boolean') {
      chaosState.simulateEmailFailure = patch.simulateEmailFailure;
    }
    return { ...chaosState };
  },
  async maybeInjectDbLatency() {
    if (env.ENABLE_CHAOS_DRILLS && chaosState.dbLatencyMs > 0) {
      await new Promise((r) => setTimeout(r, chaosState.dbLatencyMs));
    }
  },
  reset() {
    chaosState.dbLatencyMs = 0;
    chaosState.simulateRedisOutage = false;
    chaosState.simulateEmailFailure = false;
  },
};
