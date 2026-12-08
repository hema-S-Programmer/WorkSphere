'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { API_BASE, apiFetch, ApiClientError } from '@/lib/api';
import { ConflictPayload, ConflictResolverModal } from '@/components/ConflictResolverModal';
import { FileUp, MessageSquare, Paperclip, Save } from 'lucide-react';

export default function TaskDetailPage() {
  const { taskId } = useParams<{ taskId: string }>();
  const { session } = useAuth();
  const orgId = session?.activeOrgId;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('TODO');
  const [priority, setPriority] = useState('MEDIUM');

  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [commentBody, setCommentBody] = useState('');
  const [conflict, setConflict] = useState<ConflictPayload | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['task-detail', orgId, taskId],
    queryFn: async () => {
      const res = await apiFetch<{ task: any; history: any[] }>(`/orgs/${orgId}/tasks/${taskId}`);
      setTitle(res.task.title);
      setDescription(res.task.description || '');
      setStatus(res.task.status);
      setPriority(res.task.priority);
      return res;
    },
    enabled: Boolean(orgId && taskId),
  });

  useEffect(() => {
    const loadedTask = detailQuery.data?.task;
    if (!loadedTask) return;

    setTitle(loadedTask.title ?? '');
    setDescription(loadedTask.description || '');
    setStatus(loadedTask.status);
    setPriority(loadedTask.priority);
  }, [detailQuery.data]);

  const loadedVersion = detailQuery.data?.task?.version ?? null;

  async function saveTask(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId) {
      setFeedback('Error: Organization ID is missing. Please refresh the page.');
      return;
    }
    if (loadedVersion === null) {
      setFeedback('Please wait: Task version has not loaded yet.');
      return;
    }
    setFeedback(null);
    try {
      await apiFetch(`/orgs/${orgId}/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          expectedVersion: loadedVersion,
          title,
          description,
          status,
          priority,
        }),
      });
      setFeedback('Saved successfully.');
      await detailQuery.refetch();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409 && err.details) {
        const d = err.details as Omit<ConflictPayload, 'taskId'>;
        setConflict({ ...d, taskId });
      } else {
        setFeedback(err instanceof ApiClientError ? err.message : 'Save failed');
      }
    }
  }

  async function addSubtask(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId || !subtaskTitle.trim()) return;
    await apiFetch(`/orgs/${orgId}/tasks/${taskId}/subtasks`, {
      method: 'POST',
      body: JSON.stringify({ title: subtaskTitle.trim() }),
    });
    setSubtaskTitle('');
    await detailQuery.refetch();
  }

  async function toggleSubtask(subId: string, completed: boolean) {
    if (!orgId) return;
    await apiFetch(`/orgs/${orgId}/tasks/${taskId}/subtasks/${subId}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed }),
    });
    await detailQuery.refetch();
  }

  async function addComment(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId || !commentBody.trim()) return;
    await apiFetch(`/orgs/${orgId}/tasks/${taskId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body: commentBody.trim() }),
    });
    setCommentBody('');
    await detailQuery.refetch();
  }

  async function uploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !orgId) return;
    const form = new FormData();
    form.append('file', file);
    await apiFetch(`/orgs/${orgId}/tasks/${taskId}/attachments`, {
      method: 'POST',
      body: form,
    });
    await detailQuery.refetch();
  }

  const task = detailQuery.data?.task;
  const history = detailQuery.data?.history || [];

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto space-y-6">
        {!task ? (
          <div className="p-8 bg-white rounded-xl border border-slate-200 text-center text-sm text-slate-500">
            Loading task...
          </div>
        ) : (
          <>
            <div className="bg-white rounded-xl border border-slate-200 p-6">
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs font-semibold text-blue-600 bg-blue-50 px-2.5 py-1 rounded">
                  {task.project?.key} • Version v{task.version}
                </span>
                {feedback && <span className="text-xs font-medium text-emerald-700">{feedback}</span>}
              </div>

              <form onSubmit={saveTask} className="space-y-4">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full text-xl font-bold border border-slate-200 rounded-lg px-3 py-2"
                />
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Task description..."
                  className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2"
                />
                <div className="flex flex-wrap gap-3 items-center">
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  >
                    <option value="TODO">TODO</option>
                    <option value="IN_PROGRESS">IN_PROGRESS</option>
                    <option value="IN_REVIEW">IN_REVIEW</option>
                    <option value="DONE">DONE</option>
                  </select>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  >
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="CRITICAL">CRITICAL</option>
                  </select>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
                  >
                    <Save className="w-4 h-4" />
                    Save Changes
                  </button>
                </div>
              </form>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Subtasks & Attachments */}
              <div className="space-y-6">
                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                  <h2 className="font-semibold text-sm">Subtasks</h2>
                  <div className="space-y-2">
                    {task.subtasks.map((s: any) => (
                      <label key={s.id} className="flex items-center gap-2 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={s.completed}
                          onChange={(e) => toggleSubtask(s.id, e.target.checked)}
                        />
                        <span className={s.completed ? 'line-through text-slate-400' : ''}>
                          {s.title}
                        </span>
                      </label>
                    ))}
                  </div>
                  <form onSubmit={addSubtask} className="flex gap-2 pt-2">
                    <input
                      value={subtaskTitle}
                      onChange={(e) => setSubtaskTitle(e.target.value)}
                      placeholder="New subtask..."
                      className="flex-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <button type="submit" className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs">
                      Add
                    </button>
                  </form>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-semibold text-sm flex items-center gap-1.5">
                      <Paperclip className="w-4 h-4" /> Attachments
                    </h2>
                    <label className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 cursor-pointer hover:underline">
                      <FileUp className="w-3.5 h-3.5" />
                      Upload File
                      <input type="file" onChange={uploadFile} className="hidden" />
                    </label>
                  </div>
                  {task.attachments.length === 0 ? (
                    <p className="text-xs text-slate-400">No files attached yet.</p>
                  ) : (
                    <ul className="space-y-1.5 text-xs">
                      {task.attachments.map((att: any) => (
                        <li key={att.id} className="flex items-center justify-between bg-slate-50 p-2 rounded">
                          <span className="truncate">{att.fileName}</span>
                          <a
                            href={`${API_BASE}/orgs/${orgId}/attachments/${att.id}/download`}
                            className="text-blue-600 hover:underline ml-2 shrink-0"
                          >
                            Download
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Comments & Activity */}
              <div className="space-y-6">
                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                  <h2 className="font-semibold text-sm flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4" /> Comments
                  </h2>
                  <div className="space-y-2.5 max-h-56 overflow-y-auto">
                    {task.comments.map((c: any) => (
                      <div key={c.id} className="bg-slate-50 rounded-lg p-3 text-xs">
                        <p className="font-semibold text-slate-800">{c.author.fullName}</p>
                        <p className="text-slate-600 mt-1">{c.body}</p>
                      </div>
                    ))}
                  </div>
                  <form onSubmit={addComment} className="flex gap-2">
                    <input
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      placeholder="Write a comment..."
                      className="flex-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <button type="submit" className="px-3 py-1.5 rounded bg-blue-600 text-white text-xs">
                      Post
                    </button>
                  </form>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                  <h2 className="font-semibold text-sm">Activity History</h2>
                  <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
                    {history.map((ev: any) => (
                      <div key={ev.id} className="border-l-2 border-blue-500 pl-3 py-1">
                        <p className="font-semibold text-slate-800">{ev.action}</p>
                        <p className="text-slate-500">
                          {ev.actor?.fullName || 'System'} • {new Date(ev.createdAt).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {conflict && (
        <ConflictResolverModal
          conflict={conflict}
          onClose={() => setConflict(null)}
          onResolve={async (resolvedFields, latestVersion) => {
            await apiFetch(`/orgs/${orgId}/tasks/${taskId}`, {
              method: 'PATCH',
              body: JSON.stringify({ expectedVersion: latestVersion, ...resolvedFields }),
            });
            setConflict(null);
            await detailQuery.refetch();
          }}
        />
      )}
    </AppShell>
  );
}
