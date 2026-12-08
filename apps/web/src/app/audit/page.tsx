'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { API_BASE, apiFetch } from '@/lib/api';
import { Download } from 'lucide-react';

export default function AuditExplorerPage() {
  const { session } = useAuth();
  const orgId = session?.activeOrgId;
  const [entityType, setEntityType] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<any | null>(null);

  const auditQuery = useQuery({
    queryKey: ['audit-logs', orgId, entityType],
    queryFn: () =>
      apiFetch<{ items: any[] }>(
        `/orgs/${orgId}/audit-logs?pageSize=50${entityType ? `&entityType=${entityType}` : ''}`
      ),
    enabled: Boolean(orgId),
  });

  async function downloadCsv() {
    if (!orgId || !session?.accessToken) return;
    const res = await fetch(`${API_BASE}/orgs/${orgId}/audit-logs/export.csv`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-${orgId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Audit Log Explorer</h1>
            <p className="text-sm text-slate-500">
              Immutable activity history with before/after JSON diffs and tenant-scoped CSV export.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={entityType}
              onChange={(e) => setEntityType(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">All Entities</option>
              <option value="TASK">TASK</option>
              <option value="PROJECT">PROJECT</option>
              <option value="COMMENT">COMMENT</option>
              <option value="MEMBERSHIP">MEMBERSHIP</option>
            </select>
            <button
              onClick={downloadCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              <Download className="w-4 h-4" />
              Export Audit CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Entity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(auditQuery.data?.items || []).map((ev) => (
                  <tr
                    key={ev.id}
                    onClick={() => setSelectedEvent(ev)}
                    className={`cursor-pointer hover:bg-blue-50/50 ${
                      selectedEvent?.id === ev.id ? 'bg-blue-50' : ''
                    }`}
                  >
                    <td className="px-4 py-2.5 text-slate-500">
                      {new Date(ev.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-medium">{ev.actor?.fullName || 'System'}</td>
                    <td className="px-4 py-2.5">
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-mono">{ev.action}</span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{ev.entityType}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <h2 className="font-semibold text-sm">State Diff Inspector</h2>
            {!selectedEvent ? (
              <p className="text-xs text-slate-400">
                Select any audit event row to inspect its previousState and newState snapshot.
              </p>
            ) : (
              <div className="space-y-3 text-xs">
                <div>
                  <span className="font-semibold text-slate-500">Request ID:</span>{' '}
                  <span className="font-mono">{selectedEvent.requestId || 'n/a'}</span>
                </div>
                <div>
                  <p className="font-semibold text-red-700 mb-1">Previous State</p>
                  <pre className="bg-red-50 border border-red-100 p-2.5 rounded overflow-x-auto">
                    {JSON.stringify(selectedEvent.previousState ?? null, null, 2)}
                  </pre>
                </div>
                <div>
                  <p className="font-semibold text-emerald-700 mb-1">New State</p>
                  <pre className="bg-emerald-50 border border-emerald-100 p-2.5 rounded overflow-x-auto">
                    {JSON.stringify(selectedEvent.newState ?? null, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
