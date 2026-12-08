'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { apiFetch, ApiClientError } from '@/lib/api';
import { AlertTriangle, Play, RotateCcw, ShieldAlert } from 'lucide-react';

export default function IncidentDrillsPage() {
  const { session } = useAuth();
  const orgId = session?.activeOrgId;
  const [drillOutput, setDrillOutput] = useState<any>(null);

  const statusQuery = useQuery({
    queryKey: ['drill-status', orgId],
    queryFn: () => apiFetch<{ chaos: any; redisHealthy: boolean; metrics: any }>(`/orgs/${orgId}/drills/status`, { headers: { Authorization: `Bearer ${session?.accessToken ?? ""}` } }),
    enabled: Boolean(orgId),
    refetchInterval: 3000,
  });

  async function updateChaos(patch: Record<string, unknown>) {
    if (!orgId) return;
    await apiFetch(`/orgs/${orgId}/drills/chaos`, {
      method: 'POST',
      body: JSON.stringify(patch),
      headers: { Authorization: `Bearer ${session?.accessToken ?? ""}` },
    });
    await statusQuery.refetch();
  }

  async function resetChaos() {
    if (!orgId) return;
    await apiFetch(`/orgs/${orgId}/drills/reset`, { method: 'POST', headers: { Authorization: `Bearer ${session?.accessToken ?? ""}` } });
    setDrillOutput(null);
    await statusQuery.refetch();
  }

  async function runDuplicateJobDrill() {
    if (!orgId) return;
    const res = await apiFetch(`/orgs/${orgId}/drills/duplicate-job`, {
      method: 'POST',
      body: JSON.stringify({ idempotencyKey: `ui-drill-${Date.now()}` }),
      headers: { Authorization: `Bearer ${session?.accessToken ?? ""}` },
    });
    setDrillOutput({ drill: '3x Duplicate Job Retry', result: res });
    await statusQuery.refetch();
  }

  async function runCrossTenantProbe() {
    const fakeOtherOrgId = '99999999-9999-4999-8999-999999999999';
    try {
      await apiFetch(`/orgs/${fakeOtherOrgId}/projects`, { headers: { Authorization: `Bearer ${session?.accessToken ?? ""}` } });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setDrillOutput({
          drill: 'Cross-Tenant Access Probe',
          expected: '403 FORBIDDEN',
          actualStatus: err.status,
          code: err.code,
          message: err.message,
        });
      }
    }
    await statusQuery.refetch();
  }

  const chaos = statusQuery.data?.chaos || { dbLatencyMs: 0, simulateRedisOutage: false, simulateEmailFailure: false };
  const metrics = statusQuery.data?.metrics || {};

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Incident-Drill Simulator & Chaos Controls</h1>
            <p className="text-sm text-slate-500">
              Inject controlled failures (DB latency, Redis outage, email outage, duplicate retries) and observe safe recovery.
            </p>
          </div>
          <button
            onClick={resetChaos}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold hover:bg-slate-50"
          >
            <RotateCcw className="w-4 h-4" />
            Reset All Faults
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
            <h2 className="font-semibold text-sm flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              Database Latency Injection
            </h2>
            <p className="text-xs text-slate-500">Current delay: {chaos.dbLatencyMs} ms</p>
            <input
              type="range"
              min={0}
              max={2000}
              step={250}
              value={chaos.dbLatencyMs}
              onChange={(e) => updateChaos({ dbLatencyMs: Number(e.target.value) })}
              className="w-full"
            />
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
            <h2 className="font-semibold text-sm">Redis Outage Simulation</h2>
            <p className="text-xs text-slate-500">
              API falls back to PostgreSQL unique keys & in-memory breaker when Redis is down.
            </p>
            <button
              onClick={() => updateChaos({ simulateRedisOutage: !chaos.simulateRedisOutage })}
              className={`w-full py-2 rounded-lg text-xs font-semibold ${
                chaos.simulateRedisOutage
                  ? 'bg-red-600 text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              {chaos.simulateRedisOutage ? 'Redis Outage ACTIVE (Click to Recover)' : 'Simulate Redis Outage'}
            </button>
          </div>

          <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-3">
            <h2 className="font-semibold text-sm">Email Provider Outage</h2>
            <p className="text-xs text-slate-500">
              Triggers bounded exponential backoff retries without failing core task transactions.
            </p>
            <button
              onClick={() => updateChaos({ simulateEmailFailure: !chaos.simulateEmailFailure })}
              className={`w-full py-2 rounded-lg text-xs font-semibold ${
                chaos.simulateEmailFailure
                  ? 'bg-red-600 text-white'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              }`}
            >
              {chaos.simulateEmailFailure ? 'Email 503 ACTIVE (Click to Recover)' : 'Simulate Email 503 Failure'}
            </button>
          </div>
        </div>

        {/* One-click automated drills */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-4">
          <h2 className="font-semibold text-sm">Run Automated Verification Drills</h2>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={runDuplicateJobDrill}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
            >
              <Play className="w-3.5 h-3.5" />
              Trigger 3x Duplicate Notification Job
            </button>
            <button
              onClick={runCrossTenantProbe}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Run Cross-Tenant Access Probe (403)
            </button>
          </div>

          {drillOutput && (
            <pre className="text-xs bg-slate-900 text-emerald-300 p-4 rounded-lg overflow-x-auto">
              {JSON.stringify(drillOutput, null, 2)}
            </pre>
          )}
        </div>

        {/* Live Telemetry */}
        <div className="bg-white p-5 rounded-xl border border-slate-200">
          <h2 className="font-semibold text-sm mb-3">Live API Observability Metrics</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-500 block">Total Requests</span>
              <span className="text-lg font-bold">{metrics.requestsTotal ?? 0}</span>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-500 block">409 Conflicts Blocked</span>
              <span className="text-lg font-bold text-amber-600">{metrics.conflicts409Total ?? 0}</span>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-500 block">Jobs Deduplicated</span>
              <span className="text-lg font-bold text-blue-600">{metrics.notificationsDeduplicatedTotal ?? 0}</span>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-500 block">403 Tenant Denials</span>
              <span className="text-lg font-bold text-red-600">{metrics.tenantDeniedTotal ?? 0}</span>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

