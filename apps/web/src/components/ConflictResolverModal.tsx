'use client';

import React, { useState } from 'react';
import { AlertTriangle, Check, GitMerge } from 'lucide-react';

export interface ConflictPayload {
  taskId: string;
  expectedVersion: number;
  actualVersion: number;
  conflictingFields: string[];
  currentTask: {
    title: string;
    description: string | null;
    status: string;
    priority: string;
    assigneeId: string | null;
    version: number;
  };
  proposedChanges: {
    title?: string;
    description?: string | null;
    status?: string;
    priority?: string;
    assigneeId?: string | null;
  };
}

interface Props {
  conflict: ConflictPayload;
  onClose: () => void;
  onResolve: (resolvedFields: Record<string, unknown>, latestVersion: number) => Promise<void>;
}

export function ConflictResolverModal({ conflict, onClose, onResolve }: Props) {
  const fields = ['title', 'description', 'status', 'priority'] as const;
  const [choices, setChoices] = useState<Record<string, 'mine' | 'server'>>(() => {
    const init: Record<string, 'mine' | 'server'> = {};
    for (const f of fields) {
      init[f] = conflict.conflictingFields.includes(f) ? 'mine' : 'server';
    }
    return init;
  });
  const [submitting, setSubmitting] = useState(false);

  async function applyMerge(mode: 'custom' | 'accept_server' | 'keep_mine') {
    setSubmitting(true);
    try {
      const merged: Record<string, unknown> = {};
      for (const f of fields) {
        const mineVal = conflict.proposedChanges[f];
        const serverVal = conflict.currentTask[f];
        if (mode === 'accept_server') {
          merged[f] = serverVal;
        } else if (mode === 'keep_mine') {
          merged[f] = mineVal !== undefined ? mineVal : serverVal;
        } else {
          merged[f] = choices[f] === 'mine' && mineVal !== undefined ? mineVal : serverVal;
        }
      }
      await onResolve(merged, conflict.actualVersion);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Task Version Conflict Resolver"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
    >
      <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full overflow-hidden border border-slate-200">
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-4 flex items-start gap-3">
          <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-bold text-amber-950">
              409 Conflict — Concurrent Edit Detected
            </h2>
            <p className="text-xs text-amber-800 mt-0.5">
              You edited version <strong>v{conflict.expectedVersion}</strong>, but another user saved{' '}
              <strong>v{conflict.actualVersion}</strong>. Choose which fields to keep to prevent a
              silent overwrite.
            </p>
          </div>
        </div>

        <div className="p-6 space-y-4 max-h-[60vh] overflow-y-auto">
          <div className="grid grid-cols-12 text-xs font-semibold text-slate-500 uppercase tracking-wider pb-2 border-b">
            <div className="col-span-2">Field</div>
            <div className="col-span-5">Your Draft (v{conflict.expectedVersion})</div>
            <div className="col-span-5">Server Latest (v{conflict.actualVersion})</div>
          </div>

          {fields.map((field) => {
            const mineVal = conflict.proposedChanges[field];
            const serverVal = conflict.currentTask[field];
            const hasDiff = mineVal !== undefined && String(mineVal ?? '') !== String(serverVal ?? '');
            return (
              <div
                key={field}
                className={`grid grid-cols-12 gap-3 items-center p-2.5 rounded-lg border ${
                  hasDiff ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200 bg-slate-50/40'
                }`}
              >
                <div className="col-span-2 text-xs font-semibold capitalize text-slate-700">
                  {field}
                </div>

                <label className="col-span-5 flex items-start gap-2 text-xs cursor-pointer">
                  <input
                    type="radio"
                    name={`choice-${field}`}
                    checked={choices[field] === 'mine'}
                    disabled={mineVal === undefined}
                    onChange={() => setChoices((prev) => ({ ...prev, [field]: 'mine' }))}
                    className="mt-0.5"
                  />
                  <span className="break-words text-slate-800">
                    {mineVal !== undefined ? String(mineVal ?? '(empty)') : '(unchanged)'}
                  </span>
                </label>

                <label className="col-span-5 flex items-start gap-2 text-xs cursor-pointer">
                  <input
                    type="radio"
                    name={`choice-${field}`}
                    checked={choices[field] === 'server'}
                    onChange={() => setChoices((prev) => ({ ...prev, [field]: 'server' }))}
                    className="mt-0.5"
                  />
                  <span className="break-words text-slate-800">{String(serverVal ?? '(empty)')}</span>
                </label>
              </div>
            );
          })}
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-sm text-slate-600 hover:text-slate-900"
          >
            Cancel
          </button>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => applyMerge('accept_server')}
              className="px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-100"
            >
              Accept Server (v{conflict.actualVersion})
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => applyMerge('keep_mine')}
              className="px-3 py-1.5 text-xs font-semibold rounded-md border border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100"
            >
              Force Keep Mine
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => applyMerge('custom')}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700"
            >
              <GitMerge className="w-3.5 h-3.5" />
              Save Merged Version
              <Check className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
