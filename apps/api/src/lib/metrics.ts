interface MetricsState {
  requestsTotal: number;
  errorsTotal: number;
  conflicts409Total: number;
  tenantDeniedTotal: number;
  notificationsSentTotal: number;
  notificationsDeduplicatedTotal: number;
  emailRetriesTotal: number;
  totalLatencyMs: number;
}

const state: MetricsState = {
  requestsTotal: 0,
  errorsTotal: 0,
  conflicts409Total: 0,
  tenantDeniedTotal: 0,
  notificationsSentTotal: 0,
  notificationsDeduplicatedTotal: 0,
  emailRetriesTotal: 0,
  totalLatencyMs: 0,
};

export const metrics = {
  recordRequest(latencyMs: number, statusCode: number) {
    state.requestsTotal += 1;
    state.totalLatencyMs += latencyMs;
    if (statusCode >= 500) state.errorsTotal += 1;
    if (statusCode === 409) state.conflicts409Total += 1;
    if (statusCode === 403) state.tenantDeniedTotal += 1;
  },
  recordNotificationSent() {
    state.notificationsSentTotal += 1;
  },
  recordNotificationDeduplicated() {
    state.notificationsDeduplicatedTotal += 1;
  },
  recordEmailRetry() {
    state.emailRetriesTotal += 1;
  },
  snapshot() {
    return {
      ...state,
      avgLatencyMs:
        state.requestsTotal > 0 ? Number((state.totalLatencyMs / state.requestsTotal).toFixed(2)) : 0,
      uptimeSeconds: Math.floor(process.uptime()),
    };
  },
  reset() {
    Object.keys(state).forEach((k) => {
      state[k as keyof MetricsState] = 0;
    });
  },
};
