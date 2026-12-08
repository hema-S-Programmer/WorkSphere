import { v4 as uuidv4 } from 'uuid';
import { PrismaClient } from '@prisma/client';

type Row = Record<string, any>;

function matchesWhere(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
      if ('contains' in v) {
        const hay = String(row[k] ?? '').toLowerCase();
        const needle = String(v.contains ?? '').toLowerCase();
        if (!hay.includes(needle)) return false;
      } else if ('organizationId_userId' === k) {
        if (row.organizationId !== v.organizationId || row.userId !== v.userId) return false;
      } else if ('organizationId_key' === k) {
        if (row.organizationId !== v.organizationId || row.key !== v.key) return false;
      } else if ('organizationId_name' === k) {
        if (row.organizationId !== v.organizationId || row.name !== v.name) return false;
      } else if ('teamId_userId' === k) {
        if (row.teamId !== v.teamId || row.userId !== v.userId) return false;
      } else if (k === 'user' && v.email) {
        // handled by caller or relation
      } else {
        if (row[k] !== v) return false;
      }
    } else {
      if (v === null ? row[k] != null : row[k] !== v) return false;
    }
  }
  return true;
}

export function createInMemoryPrisma(): PrismaClient {
  const store: Record<string, Row[]> = {
    organization: [],
    user: [],
    membership: [],
    refreshToken: [],
    invitation: [],
    team: [],
    teamMember: [],
    project: [],
    milestone: [],
    task: [],
    subtask: [],
    comment: [],
    attachment: [],
    activityEvent: [],
    notification: [],
    idempotencyRecord: [],
    webhookEvent: [],
    exportJob: [],
  };

  function hydrate(table: string, row: Row | null, include?: Row): Row | null {
    if (!row) return null;
    const copy: Row = { ...row };
    if (!include) return copy;

    if (table === 'user' && include.memberships) {
      copy.memberships = store.membership
        .filter((m) => m.userId === row.id)
        .map((m) => ({
          ...m,
          organization: store.organization.find((o) => o.id === m.organizationId),
        }));
    }
    if (table === 'refreshToken' && include.user) {
      copy.user = store.user.find((u) => u.id === row.userId);
    }
    if (table === 'membership' && include.user) {
      copy.user = store.user.find((u) => u.id === row.userId);
    }
    if (table === 'project') {
      if (include.team) copy.team = store.team.find((t) => t.id === row.teamId) ?? null;
      if (include.milestones) copy.milestones = store.milestone.filter((m) => m.projectId === row.id);
      if (include._count) {
        copy._count = {
          tasks: store.task.filter((t) => t.projectId === row.id).length,
          milestones: store.milestone.filter((m) => m.projectId === row.id).length,
        };
      }
    }
    if (table === 'task') {
      if (include.assignee) copy.assignee = store.user.find((u) => u.id === row.assigneeId) ?? null;
      if (include.createdBy) copy.createdBy = store.user.find((u) => u.id === row.createdById) ?? null;
      if (include.project) copy.project = store.project.find((p) => p.id === row.projectId) ?? null;
      if (include.milestone) copy.milestone = store.milestone.find((m) => m.id === row.milestoneId) ?? null;
      if (include.subtasks) copy.subtasks = store.subtask.filter((s) => s.taskId === row.id);
      if (include.comments) {
        copy.comments = store.comment
          .filter((c) => c.taskId === row.id)
          .map((c) => ({ ...c, author: store.user.find((u) => u.id === c.authorId) }));
      }
      if (include.attachments) {
        copy.attachments = store.attachment
          .filter((a) => a.taskId === row.id)
          .map((a) => ({ ...a, uploadedBy: store.user.find((u) => u.id === a.uploadedById) }));
      }
      if (include._count) {
        copy._count = {
          subtasks: store.subtask.filter((s) => s.taskId === row.id).length,
          comments: store.comment.filter((c) => c.taskId === row.id).length,
          attachments: store.attachment.filter((a) => a.taskId === row.id).length,
        };
      }
    }
    if (table === 'comment' && include.author) {
      copy.author = store.user.find((u) => u.id === row.authorId);
    }
    if (table === 'activityEvent' && include.actor) {
      copy.actor = store.user.find((u) => u.id === row.actorId) ?? null;
    }
    if (table === 'organization' && include._count) {
      copy._count = {
        memberships: store.membership.filter((m) => m.organizationId === row.id).length,
        projects: store.project.filter((p) => p.organizationId === row.id).length,
        tasks: store.task.filter((t) => t.organizationId === row.id).length,
        teams: store.team.filter((t) => t.organizationId === row.id).length,
      };
    }
    return copy;
  }

  function makeRepo(table: string) {
    return {
      async findUnique({ where, include }: { where: Row; include?: Row }) {
        let flatWhere = where;
        if (where.organizationId_userId) flatWhere = where.organizationId_userId;
        if (where.organizationId_key) flatWhere = where.organizationId_key;
        if (where.organizationId_name) flatWhere = where.organizationId_name;
        if (where.teamId_userId) flatWhere = where.teamId_userId;
        const found = store[table].find((r) => matchesWhere(r, flatWhere)) ?? null;
        return hydrate(table, found, include);
      },
      async findFirst({ where, include }: { where?: Row; include?: Row }) {
        const found =
          store[table].find((r) => {
            if (table === 'membership' && where?.user?.email) {
              const u = store.user.find((usr) => usr.id === r.userId);
              return r.organizationId === where.organizationId && u?.email === where.user.email;
            }
            return matchesWhere(r, where);
          }) ?? null;
        return hydrate(table, found, include);
      },
      async findFirstOrThrow({ where, include }: { where?: Row; include?: Row }) {
        const res = await this.findFirst({ where, include });
        if (!res) throw new Error(`${table} not found`);
        return res;
      },
      async findMany({ where, include, skip = 0, take }: { where?: Row; include?: Row; skip?: number; take?: number }) {
        let rows = store[table].filter((r) => matchesWhere(r, where));
        if (typeof take === 'number') {
          rows = rows.slice(skip, skip + take);
        }
        return rows.map((r) => hydrate(table, r, include));
      },
      async count({ where }: { where?: Row } = {}) {
        return store[table].filter((r) => matchesWhere(r, where)).length;
      },
      async create({ data, include }: { data: Row; include?: Row }) {
        // Check unique keys for Notification
        if (table === 'notification' && store[table].some((r) => r.idempotencyKey === data.idempotencyKey)) {
          const err = new Error('Unique constraint failed') as Error & { code: string };
          err.code = 'P2002';
          throw err;
        }
        const now = new Date();
        const defaults: Row =
          table === 'task'
            ? { version: 1, status: 'TODO', priority: 'MEDIUM', position: 0, estimatedHours: 4, dueDate: null, description: null, assigneeId: null }
            : table === 'user'
              ? { platformRole: 'USER', avatarColor: '#2563eb', isActive: true }
              : table === 'invitation'
                ? { status: 'PENDING' }
                : {};
        const row: Row = { id: uuidv4(), createdAt: now, updatedAt: now, ...defaults, ...data };
        store[table].push(row);
        return hydrate(table, row, include);
      },
      async update({ where, data, include }: { where: Row; data: Row; include?: Row }) {
        const idx = store[table].findIndex((r) => matchesWhere(r, where));
        if (idx === -1) throw new Error(`${table} not found`);
        const updated = { ...store[table][idx], ...data, updatedAt: new Date() };
        if (data.version && typeof data.version === 'object' && 'increment' in data.version) {
          updated.version = (store[table][idx].version ?? 1) + data.version.increment;
        }
        store[table][idx] = updated;
        return hydrate(table, updated, include);
      },
      async updateMany({ where, data }: { where: Row; data: Row }) {
        let count = 0;
        store[table] = store[table].map((r) => {
          if (!matchesWhere(r, where)) return r;
          count += 1;
          const next = { ...r, ...data, updatedAt: new Date() };
          if (data.version && typeof data.version === 'object' && 'increment' in data.version) {
            next.version = (r.version ?? 1) + data.version.increment;
          }
          return next;
        });
        return { count };
      },
      async delete({ where }: { where: Row }) {
        const idx = store[table].findIndex((r) => matchesWhere(r, where));
        if (idx === -1) throw new Error(`${table} not found`);
        const [removed] = store[table].splice(idx, 1);
        return removed;
      },
      async upsert({ where, update, create }: { where: Row; update: Row; create: Row }) {
        const existing = await this.findUnique({ where });
        if (existing) return this.update({ where: { id: existing.id }, data: update });
        return this.create({ data: create });
      },
    };
  }

  const client: Record<string, any> = {
    $transaction: async (fn: (tx: any) => Promise<any>) => fn(client),
    $queryRaw: async () => [{ '?column?': 1 }],
    $disconnect: async () => undefined,
  };

  for (const key of Object.keys(store)) {
    client[key] = makeRepo(key);
  }

  return client as PrismaClient;
}

