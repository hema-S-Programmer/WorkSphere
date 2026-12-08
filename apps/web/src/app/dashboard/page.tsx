'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { apiFetch } from '@/lib/api';
import { AlertCircle, CheckCircle2, Clock, Layers, Sparkles } from 'lucide-react';

interface AnalyticsData {
  totalTasks: number;
  overdueCount: number;
  completionRate: number;
  byStatus: Record<string, number>;
  byPriority: Record<string, number>;
  workload: Array<{ name: string; total: number; done: number; overdue: number; hours: number }>;
  burndown: Array<{ date: string; ideal: number; actual: number }>;
  cacheHit: boolean;
}

export default function DashboardPage() {
  const { session } = useAuth();
  const orgId = session?.activeOrgId;
  const [pythonReport, setPythonReport] = useState<any>(null);
  const [loadingPy, setLoadingPy] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['analytics', orgId],
    queryFn: () => apiFetch<AnalyticsData>(`/orgs/${orgId}/analytics`, { headers: { Authorization: `Bearer ${session?.accessToken ?? ""}` } }),
    enabled: Boolean(orgId),
  });

  async function runPythonReport() {
    if (!orgId) return;
    setLoadingPy(true);
    try {
      const res = await apiFetch(`/orgs/${orgId}/reports/python-productivity`, { method: 'POST', headers: { Authorization: `Bearer ${session?.accessToken ?? ""}` } });
      setPythonReport(res);
    } finally {
      setLoadingPy(false);
    }
  }

  const maxBurn = Math.max(1, ...(data?.burndown.map((b) => Math.max(b.ideal, b.actual)) || [1]));

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Delivery & Analytics Dashboard</h1>
            <p className="text-sm text-slate-500">
              Tenant-scoped burn-down, overdue risks, and team workload.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {data && (
              <span className="text-xs px-2.5 py-1 rounded-full bg-slate-200 text-slate-700 font-medium">
                {data.cacheHit ? 'Redis Cache Hit' : 'Live PostgreSQL Query'}
              </span>
            )}
            <button
              onClick={runPythonReport}
              disabled={loadingPy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              <Sparkles className="w-4 h-4" />
              {loadingPy ? 'Running FastAPI...' : 'Run Python Productivity Report'}
            </button>
            <button
              onClick={() => refetch()}
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold"
            >
              Refresh
            </button>
          </div>
        </div>

        {!orgId ? (
          <div className="p-8 bg-white rounded-xl border border-red-200 text-center text-sm text-red-700">
            Organization context is missing. Please sign out and sign in again.
          </div>
        ) : isError ? (
          <div className="p-8 bg-white rounded-xl border border-red-200 text-center text-sm text-red-700">
            <p className="font-semibold">Unable to load tenant analytics.</p>
            <p className="mt-2">{error instanceof Error ? error.message : 'Unknown API error'}</p>
            <button onClick={() => refetch()} className="mt-4 px-4 py-2 rounded-lg bg-indigo-600 text-white">
              Try Again
            </button>
          </div>
        ) : isLoading || !data ? (
          <div className="p-8 bg-white rounded-xl border border-slate-200 text-center text-sm text-slate-500">
            Loading tenant analytics...
          </div>
        ) : (
          <>
            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                  <span>Total Tasks</span>
                  <Layers className="w-4 h-4 text-blue-500" />
                </div>
                <p className="text-3xl font-bold mt-2">{data.totalTasks}</p>
              </div>
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                  <span>Completion Rate</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                </div>
                <p className="text-3xl font-bold mt-2 text-emerald-600">{data.completionRate}%</p>
              </div>
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                  <span>Overdue Tasks</span>
                  <AlertCircle className="w-4 h-4 text-red-500" />
                </div>
                <p className="text-3xl font-bold mt-2 text-red-600">{data.overdueCount}</p>
              </div>
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                  <span>In Progress / Review</span>
                  <Clock className="w-4 h-4 text-amber-500" />
                </div>
                <p className="text-3xl font-bold mt-2 text-amber-600">
                  {(data.byStatus.IN_PROGRESS || 0) + (data.byStatus.IN_REVIEW || 0)}
                </p>
              </div>
            </div>

            {/* Burn-down & Status Distribution */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white p-5 rounded-xl border border-slate-200">
                <h2 className="font-semibold text-sm text-slate-800 mb-4">7-Day Sprint Burn-Down</h2>
                <svg viewBox="0 0 400 180" className="w-full h-44">
                  <line x1="30" y1="150" x2="380" y2="150" stroke="#cbd5e1" strokeWidth="1" />
                  <line x1="30" y1="20" x2="30" y2="150" stroke="#cbd5e1" strokeWidth="1" />
                  {/* Ideal line */}
                  <polyline
                    fill="none"
                    stroke="#94a3b8"
                    strokeDasharray="4 4"
                    strokeWidth="2"
                    points={data.burndown
                      .map((b, i) => {
                        const x = 40 + (i * 330) / Math.max(1, data.burndown.length - 1);
                        const y = 150 - (b.ideal / maxBurn) * 120;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                  {/* Actual line */}
                  <polyline
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth="3"
                    points={data.burndown
                      .map((b, i) => {
                        const x = 40 + (i * 330) / Math.max(1, data.burndown.length - 1);
                        const y = 150 - (b.actual / maxBurn) * 120;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                  {data.burndown.map((b, i) => {
                    const x = 40 + (i * 330) / Math.max(1, data.burndown.length - 1);
                    const y = 150 - (b.actual / maxBurn) * 120;
                    return (
                      <g key={b.date}>
                        <circle cx={x} cy={y} r="4" fill="#2563eb" />
                        <text x={x} y="168" textAnchor="middle" fontSize="9" fill="#64748b">
                          {b.date.slice(5)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
                <div className="flex gap-4 text-xs text-slate-500 mt-2">
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-blue-600 inline-block" /> Actual Remaining
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-0.5 bg-slate-400 inline-block" /> Ideal Trend
                  </span>
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200">
                <h2 className="font-semibold text-sm text-slate-800 mb-4">Workflow Status Breakdown</h2>
                <div className="space-y-3">
                  {(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'] as const).map((status) => {
                    const count = data.byStatus[status] || 0;
                    const pct = data.totalTasks > 0 ? Math.round((count / data.totalTasks) * 100) : 0;
                    const colors: Record<string, string> = {
                      TODO: 'bg-slate-400',
                      IN_PROGRESS: 'bg-blue-500',
                      IN_REVIEW: 'bg-amber-500',
                      DONE: 'bg-emerald-500',
                    };
                    return (
                      <div key={status}>
                        <div className="flex justify-between text-xs font-medium mb-1">
                          <span>{status.replace('_', ' ')}</span>
                          <span>
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                          <div className={`h-full ${colors[status]}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Team Workload Table */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="font-semibold text-sm text-slate-800">Team Workload & SLA Risk</h2>
              </div>
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Assignee</th>
                    <th className="px-5 py-3">Assigned</th>
                    <th className="px-5 py-3">Completed</th>
                    <th className="px-5 py-3">Overdue</th>
                    <th className="px-5 py-3">Est. Hours</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.workload.map((w) => (
                    <tr key={w.name}>
                      <td className="px-5 py-3 font-medium">{w.name}</td>
                      <td className="px-5 py-3">{w.total}</td>
                      <td className="px-5 py-3 text-emerald-600 font-medium">{w.done}</td>
                      <td className="px-5 py-3">
                        {w.overdue > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-xs font-semibold">
                            {w.overdue} overdue
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="px-5 py-3">{w.hours}h</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {pythonReport && (
              <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-5">
                <h3 className="text-sm font-bold text-indigo-950 mb-2">
                  Python FastAPI Productivity Output (Source: {pythonReport.source})
                </h3>
                <pre className="text-xs bg-white p-3 rounded border border-indigo-100 overflow-x-auto">
                  {JSON.stringify(pythonReport.report, null, 2)}
                </pre>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

