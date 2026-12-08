'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { API_BASE, apiFetch, ApiClientError } from '@/lib/api';
import { ConflictPayload, ConflictResolverModal } from '@/components/ConflictResolverModal';
import { Plus, Zap } from 'lucide-react';

interface Project {
  id: string;
  key: string;
  name: string;
  description: string | null;
  status: string;
}

interface Task {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  version: number;
  assignee?: { id: string; fullName: string } | null;
  project?: { key: string; name: string };
}

interface Milestone {
  id: string;
  title: string;
  description: string | null;
  dueDate: string | null;
  completed: boolean;
}
const COLUMNS: Array<{ key: Task['status']; label: string }> = [
  { key: 'TODO', label: 'To Do' },
  { key: 'IN_PROGRESS', label: 'In Progress' },
  { key: 'IN_REVIEW', label: 'In Review' },
  { key: 'DONE', label: 'Done' },
];

export default function ProjectsKanbanPage() {
  const { session } = useAuth();
  const orgId = session?.activeOrgId;
  const queryClient = useQueryClient();

  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [newProjOpen, setNewProjOpen] = useState(false);
  const [projKey, setProjKey] = useState('');
  const [projName, setProjName] = useState('');

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<Task['priority']>('MEDIUM');
  const [draggedTask, setDraggedTask] = useState<Task | null>(null);
  const [conflict, setConflict] = useState<ConflictPayload | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [milestoneTitle, setMilestoneTitle] = useState('');
  const [milestoneDescription, setMilestoneDescription] = useState('');
  const [milestoneDueDate, setMilestoneDueDate] = useState('');

  const projectsQuery = useQuery({
    queryKey: ['projects', orgId],
    queryFn: () => apiFetch<{ items: Project[] }>(`/orgs/${orgId}/projects`),
    enabled: Boolean(orgId),
  });

  const activeProjectId = selectedProjectId || projectsQuery.data?.items[0]?.id || '';

  const tasksQuery = useQuery({
    queryKey: ['tasks', orgId, activeProjectId],
    queryFn: () =>
      apiFetch<{ items: Task[] }>(
        `/orgs/${orgId}/tasks${activeProjectId ? `?projectId=${activeProjectId}` : ''}`
      ),
    enabled: Boolean(orgId),
  });

  const milestoneQuery = useQuery({
    queryKey: ['project-detail', orgId, activeProjectId],
    queryFn: () =>
      apiFetch<{ project: { milestones: Milestone[] } }>(
        `/orgs/${orgId}/projects/${activeProjectId}`
      ),
    enabled: Boolean(orgId && activeProjectId),
  });
  // Real-time SSE live board refresh
  useEffect(() => {
    if (!orgId || !session?.accessToken) return;
    const es = new EventSource(
      `${API_BASE}/orgs/${orgId}/stream?token=${encodeURIComponent(session.accessToken)}`
    );
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['tasks', orgId] });
    es.addEventListener('task.created', refresh);
    es.addEventListener('task.updated', refresh);
    es.addEventListener('task.deleted', refresh);
    return () => es.close();
  }, [orgId, session?.accessToken, queryClient]);

  async function createProject(e: React.FormEvent) {
    e.preventDefault();
    if (!orgId) return;
    setBanner(null);
    try {
      const res = await apiFetch<{ project: Project }>(`/orgs/${orgId}/projects`, {
        method: 'POST',
        body: JSON.stringify({ key: projKey.toUpperCase(), name: projName }),
      });
      setProjKey('');
      setProjName('');
      setNewProjOpen(false);
      setSelectedProjectId(res.project.id);
      await projectsQuery.refetch();
    } catch (err) {
      setBanner(err instanceof ApiClientError ? err.message : 'Failed to create project');
    }
  }

  async function createTask(e: React.FormEvent) {
    e.preventDefault();

    if (!orgId) {
      setBanner('Organization not selected. Please select an organization.');
      return;
    }

    if (!activeProjectId) {
      setBanner('Please select a project before adding a task.');
      return;
    }

    if (newTaskTitle.trim().length < 2) {
      setBanner('Task title must contain at least 2 characters.');
      return;
    }

    setBanner(null);

    try {
      await apiFetch(`/orgs/${orgId}/tasks`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session?.accessToken ?? ''}`,
        },
        body: JSON.stringify({
          projectId: activeProjectId,
          title: newTaskTitle.trim(),
          priority: newTaskPriority,
        }),
      });

      setNewTaskTitle('');
      await tasksQuery.refetch();
      setBanner('Task created successfully!');
    } catch (err) {
      setBanner(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to create task. Please try again.'
      );
    }
  }

  async function createMilestone(e: React.FormEvent) {
    e.preventDefault();

    if (!orgId || !activeProjectId || milestoneTitle.trim().length < 2) {
      setBanner('Enter a milestone title with at least 2 characters.');
      return;
    }

    setBanner(null);

    try {
      await apiFetch(
        `/orgs/${orgId}/projects/${activeProjectId}/milestones`,
        {
          method: 'POST',
          body: JSON.stringify({
            title: milestoneTitle.trim(),
            description: milestoneDescription.trim() || undefined,
            dueDate: milestoneDueDate
              ? new Date(`${milestoneDueDate}T23:59:00`).toISOString()
              : undefined,
          }),
        }
      );

      setMilestoneTitle('');
      setMilestoneDescription('');
      setMilestoneDueDate('');
      await milestoneQuery.refetch();
      await projectsQuery.refetch();
      setBanner('Milestone created successfully!');
    } catch (err) {
      setBanner(
        err instanceof ApiClientError ? err.message : 'Failed to create milestone.'
      );
    }
  }

  async function toggleMilestone(milestone: Milestone) {
    if (!orgId || !activeProjectId) return;

    setBanner(null);

    try {
      await apiFetch(
        `/orgs/${orgId}/projects/${activeProjectId}/milestones/${milestone.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ completed: !milestone.completed }),
        }
      );

      await milestoneQuery.refetch();
      await projectsQuery.refetch();
    } catch (err) {
      setBanner(
        err instanceof ApiClientError ? err.message : 'Failed to update milestone.'
      );
    }
  }
  async function moveTask(task: Task, targetStatus: Task['status'], overrideVersion?: number) {
    if (!orgId) return;
    setBanner(null);
    try {
      await apiFetch(`/orgs/${orgId}/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          expectedVersion: overrideVersion ?? task.version,
          status: targetStatus,
        }),
      });
      await tasksQuery.refetch();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409 && err.details) {
        const d = err.details as Omit<ConflictPayload, 'taskId'>;
        setConflict({ ...d, taskId: task.id });
      } else {
        setBanner(err instanceof ApiClientError ? err.message : 'Update failed');
      }
    }
  }

  async function simulateConcurrentEditConflict(task: Task) {
    if (!orgId) return;
    // Step 1: Another user saves a silent background update bumping version by +1
    await apiFetch(`/orgs/${orgId}/tasks/${task.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        expectedVersion: task.version,
        priority: task.priority === 'CRITICAL' ? 'HIGH' : 'CRITICAL',
        status: task.status === 'TODO' ? 'IN_PROGRESS' : 'IN_REVIEW',
      }),
    });
    // Step 2: Current user submits their stale local version (`task.version`) -> triggers 409 Conflict Modal!
    try {
      await apiFetch(`/orgs/${orgId}/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          expectedVersion: task.version,
          title: `${task.title} (Edited Locally)`,
          status: 'DONE',
          priority: 'LOW',
        }),
      });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409 && err.details) {
        const d = err.details as Omit<ConflictPayload, 'taskId'>;
        setConflict({ ...d, taskId: task.id });
      }
    }
  }

  async function handleResolveConflict(resolvedFields: Record<string, unknown>, latestVersion: number) {
    if (!orgId || !conflict) return;
    await apiFetch(`/orgs/${orgId}/tasks/${conflict.taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        expectedVersion: latestVersion,
        ...resolvedFields,
      }),
    });
    setConflict(null);
    await tasksQuery.refetch();
  }

  const tasks = tasksQuery.data?.items || [];
  const role = session?.memberships.find((m) => m.organizationId === orgId)?.role;
  const canManageProjects = role === 'ORG_OWNER' || role === 'PROJECT_MANAGER';

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Projects & Live Kanban Board</h1>
            <p className="text-sm text-slate-500">
              Drag tasks between columns or trigger a concurrent edit to test Optimistic Locking (409 Conflict).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Select Project"
              value={activeProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
            >
              {(projectsQuery.data?.items || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.key} â€” {p.name}
                </option>
              ))}
            </select>
            {canManageProjects && (
              <button
                onClick={() => setNewProjOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
              >
                <Plus className="w-4 h-4" />
                New Project
              </button>
            )}
          </div>
        </div>

        {banner && (
          <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-sm text-red-700">
            {banner}
          </div>
        )}

        {newProjOpen && (
          <form
            onSubmit={createProject}
            className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Key (e.g. WS-2)</label>
              <input
                required
                value={projKey}
                onChange={(e) => setProjKey(e.target.value)}
                className="rounded border border-slate-300 px-3 py-1.5 text-sm w-32"
              />
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-slate-600 mb-1">Project Name</label>
              <input
                required
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                className="rounded border border-slate-300 px-3 py-1.5 text-sm w-full"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-blue-600 text-white text-sm font-semibold"
            >
              Create
            </button>
          </form>
        )}

        {/* Quick Create Task */}
        {activeProjectId && (
          <form onSubmit={createTask} className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Add a new task to this project..."
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={newTaskPriority}
              onChange={(e) => setNewTaskPriority(e.target.value as Task['priority'])}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="CRITICAL">CRITICAL</option>
            </select>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
            >
              Add Task
            </button>
          </form>
        )}

        {/* Project Milestones */}
        {activeProjectId && (
          <section className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Project Milestones</h2>
                <p className="text-sm text-slate-500">
                  Track important project goals and completion.
                </p>
              </div>
              <span className="text-sm font-semibold text-blue-700">
                {(milestoneQuery.data?.project.milestones || []).filter(m => m.completed).length}
                {' / '}
                {(milestoneQuery.data?.project.milestones || []).length} completed
              </span>
            </div>

            {canManageProjects && (
              <form onSubmit={createMilestone} className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  placeholder="Milestone title"
                  value={milestoneTitle}
                  onChange={e => setMilestoneTitle(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="date"
                  value={milestoneDueDate}
                  onChange={e => setMilestoneDueDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  maxLength={600}
                  placeholder="Description (optional)"
                  value={milestoneDescription}
                  onChange={e => setMilestoneDescription(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm md:col-span-2"
                />
                <button
                  type="submit"
                  className="md:col-span-2 justify-self-start rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  Add Milestone
                </button>
              </form>
            )}

            {milestoneQuery.isLoading ? (
              <p className="text-sm text-slate-500">Loading milestones...</p>
            ) : milestoneQuery.isError ? (
              <p className="text-sm text-red-600">Could not load milestones. Refresh the page to retry.</p>
            ) : (
              <div className="space-y-2">
                {(milestoneQuery.data?.project.milestones || []).length === 0 ? (
                  <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
                    No milestones yet. Add your first project milestone above.
                  </p>
                ) : (
                  (milestoneQuery.data?.project.milestones || []).map(milestone => (
                    <div
                      key={milestone.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className={`font-semibold text-sm ${milestone.completed ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                          {milestone.title}
                        </p>
                        {milestone.description && (
                          <p className="mt-1 text-xs text-slate-500">{milestone.description}</p>
                        )}
                        {milestone.dueDate && (
                          <p className="mt-1 text-xs text-slate-500">
                            Due: {new Date(milestone.dueDate).toLocaleDateString()}
                          </p>
                        )}
                      </div>
                      {canManageProjects && (
                        <button
                          type="button"
                          onClick={() => toggleMilestone(milestone)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                            milestone.completed
                              ? 'bg-slate-100 text-slate-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {milestone.completed ? 'Mark Incomplete' : 'Mark Complete'}
                        </button>
                      )}
                      {!canManageProjects && (
                        <span className="text-xs font-semibold text-slate-500">
                          {milestone.completed ? 'Completed' : 'Pending'}
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        )}
        {/* Kanban Columns */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {COLUMNS.map((col) => {
            const colTasks = tasks.filter((t) => t.status === col.key);
            return (
              <div
                key={col.key}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggedTask && draggedTask.status !== col.key) {
                    moveTask(draggedTask, col.key);
                  }
                  setDraggedTask(null);
                }}
                className="bg-slate-100 rounded-xl p-3 min-h-[380px] flex flex-col border border-slate-200"
              >
                <div className="flex items-center justify-between mb-3 px-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    {col.label}
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white text-slate-600">
                    {colTasks.length}
                  </span>
                </div>

                <div className="space-y-2.5 flex-1">
                  {colTasks.map((t) => (
                    <div
                      key={t.id}
                      draggable
                      onDragStart={() => setDraggedTask(t)}
                      className="bg-white rounded-lg p-3.5 border border-slate-200 shadow-xs cursor-grab active:cursor-grabbing space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                          {t.priority}
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono">v{t.version}</span>
                      </div>

                      <Link
                        href={`/tasks/${t.id}`}
                        className="block font-semibold text-sm text-slate-900 hover:text-blue-600"
                      >
                        {t.title}
                      </Link>

                      <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                        <span className="text-[11px] text-slate-500 truncate">
                          {t.assignee?.fullName || 'Unassigned'}
                        </span>
                        <button
                          type="button"
                          onClick={() => simulateConcurrentEditConflict(t)}
                          title="Simulate two users editing this task concurrently"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 hover:text-amber-900 bg-amber-50 px-2 py-0.5 rounded border border-amber-200"
                        >
                          <Zap className="w-3 h-3" />
                          Test Conflict
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {conflict && (
        <ConflictResolverModal
          conflict={conflict}
          onClose={() => setConflict(null)}
          onResolve={handleResolveConflict}
        />
      )}
    </AppShell>
  );
}


