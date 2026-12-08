'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { API_BASE, apiFetch } from '@/lib/api';
import { Download, FileSpreadsheet } from 'lucide-react';

export default function ExportsPage() {
  const { session } = useAuth();
  const orgId = session?.activeOrgId;
  const [format, setFormat] = useState<'csv' | 'ndjson'>('csv');

  const exportsQuery = useQuery({
    queryKey: ['exports', orgId],
    queryFn: () => apiFetch<{ items: any[] }>(`/orgs/${orgId}/exports`, { headers: { Authorization: `Bearer ${session?.accessToken ?? ""}` } }),
    enabled: Boolean(orgId),
    refetchInterval: 2000,
  });

  async function triggerExport() {
    if (!orgId) return;
    await apiFetch(`/orgs/${orgId}/exports`, {
      method: 'POST',
      body: JSON.stringify({ format }),
      headers: { Authorization: `Bearer ${session?.accessToken ?? ""}` },
    });
    await exportsQuery.refetch();
  }

  async function downloadJob(jobId: string, fmt: string) {
    if (!orgId || !session?.accessToken) return;
    const res = await fetch(`${API_BASE}/orgs/${orgId}/exports/${jobId}/download`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `worksphere-activity-${jobId}.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Streaming Activity Exports</h1>
            <p className="text-sm text-slate-500">
              Generate constant-memory CSV or NDJSON exports of tenant task activity.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as 'csv' | 'ndjson')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="csv">CSV</option>
              <option value="ndjson">NDJSON (Streaming)</option>
            </select>
            <button
              onClick={triggerExport}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Start Export Job
            </button>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {(exportsQuery.data?.items || []).length === 0 ? (
            <p className="p-6 text-sm text-slate-400 text-center">No export jobs started yet.</p>
          ) : (
            (exportsQuery.data?.items || []).map((job) => (
              <div key={job.id} className="p-4 flex items-center justify-between gap-4">
                <div className="flex-1 space-y-1.5">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-semibold uppercase">{job.format}</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-slate-100 font-medium">
                      {job.status}
                    </span>
                    <span className="text-xs text-slate-500">{job.totalRows} rows</span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden max-w-md">
                    <div
                      className="h-full bg-blue-600 transition-all"
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                </div>
                {job.status === 'COMPLETED' && (
                  <button
                    onClick={() => downloadJob(job.id, job.format)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}



