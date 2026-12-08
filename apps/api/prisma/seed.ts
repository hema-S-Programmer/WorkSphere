import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding WorkSphere synthetic data...');

  const passwordHash = await bcrypt.hash('WorkSphere#2026', 10);

  // Organizations (Tenants)
  const acme = await prisma.organization.upsert({
    where: { slug: 'acme-cloud' },
    update: {},
    create: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Acme Cloud Engineering',
      slug: 'acme-cloud',
      plan: 'ENTERPRISE',
    },
  });

  const nova = await prisma.organization.upsert({
    where: { slug: 'nova-labs' },
    update: {},
    create: {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Nova Labs AI',
      slug: 'nova-labs',
      plan: 'PRO',
    },
  });

  // Synthetic Users
  const usersData = [
    {
      id: 'aaaa1111-1111-4111-8111-111111111111',
      email: 'owner@acme.demo',
      fullName: 'Aarav Mehta (Org Owner)',
      platformRole: 'PLATFORM_ADMIN' as const,
      avatarColor: '#2563eb',
    },
    {
      id: 'aaaa2222-2222-4222-8222-222222222222',
      email: 'pm@acme.demo',
      fullName: 'Priya Nair (Project Manager)',
      platformRole: 'USER' as const,
      avatarColor: '#7c3aed',
    },
    {
      id: 'aaaa3333-3333-4333-8333-333333333333',
      email: 'member@acme.demo',
      fullName: 'Rohan Kapoor (Engineer)',
      platformRole: 'USER' as const,
      avatarColor: '#059669',
    },
    {
      id: 'bbbb1111-1111-4111-8111-111111111111',
      email: 'owner@nova.demo',
      fullName: 'Elena Vance (Nova Owner)',
      platformRole: 'USER' as const,
      avatarColor: '#dc2626',
    },
  ];

  for (const u of usersData) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: {
        ...u,
        passwordHash,
      },
    });
  }

  // Memberships
  const memberships = [
    {
      id: 'mmmm1111-1111-4111-8111-111111111111',
      organizationId: acme.id,
      userId: usersData[0].id,
      role: 'ORG_OWNER' as const,
    },
    {
      id: 'mmmm2222-2222-4222-8222-222222222222',
      organizationId: acme.id,
      userId: usersData[1].id,
      role: 'PROJECT_MANAGER' as const,
    },
    {
      id: 'mmmm3333-3333-4333-8333-333333333333',
      organizationId: acme.id,
      userId: usersData[2].id,
      role: 'MEMBER' as const,
    },
    {
      id: 'mmmm4444-4444-4444-8444-444444444444',
      organizationId: nova.id,
      userId: usersData[3].id,
      role: 'ORG_OWNER' as const,
    },
  ];

  for (const m of memberships) {
    await prisma.membership.upsert({
      where: {
        organizationId_userId: {
          organizationId: m.organizationId,
          userId: m.userId,
        },
      },
      update: { role: m.role },
      create: m,
    });
  }
  // Teams
  const platformTeam = await prisma.team.upsert({
    where: { organizationId_name: { organizationId: acme.id, name: 'Core Platform' } },
    update: {},
    create: {
      id: '33331111-1111-4111-8111-111111111111',
      organizationId: acme.id,
      name: 'Core Platform',
      description: 'Backend APIs, data integrity, and cloud infrastructure',
    },
  });

  await prisma.teamMember.upsert({
    where: { teamId_userId: { teamId: platformTeam.id, userId: usersData[1].id } },
    update: {},
    create: {
      id: '33332222-2222-4222-8222-222222222222',
      teamId: platformTeam.id,
      userId: usersData[1].id,
    },
  });
  await prisma.teamMember.upsert({
    where: { teamId_userId: { teamId: platformTeam.id, userId: usersData[2].id } },
    update: {},
    create: {
      id: '33333333-3333-4333-8333-333333333333',
      teamId: platformTeam.id,
      userId: usersData[2].id,
    },
  });

  // Projects
  const proj1 = await prisma.project.upsert({
    where: { organizationId_key: { organizationId: acme.id, key: 'WS-CORE' } },
    update: {},
    create: {
      id: '44441111-1111-4111-8111-111111111111',
      organizationId: acme.id,
      teamId: platformTeam.id,
      key: 'WS-CORE',
      name: 'WorkSphere V2 Launch',
      description: 'Multi-tenant delivery platform with optimistic concurrency & streaming exports.',
      status: 'ACTIVE',
      startDate: new Date(Date.now() - 14 * 86400000),
      targetDate: new Date(Date.now() + 21 * 86400000),
    },
  });

  const proj2 = await prisma.project.upsert({
    where: { organizationId_key: { organizationId: nova.id, key: 'NOVA-1' } },
    update: {},
    create: {
      id: '44442222-2222-4222-8222-222222222222',
      organizationId: nova.id,
      key: 'NOVA-1',
      name: 'Nova Confidential Research',
      description: 'Tenant-isolated project that Acme users must never access.',
      status: 'ACTIVE',
    },
  });

  // Milestones
  const m1 = await prisma.milestone.upsert({
    where: { id: '55551111-1111-4111-8111-111111111111' },
    update: {},
    create: {
      id: '55551111-1111-4111-8111-111111111111',
      projectId: proj1.id,
      title: 'Beta Release & Security Audit',
      description: 'Complete RBAC, token rotation, and concurrency tests',
      dueDate: new Date(Date.now() + 7 * 86400000),
    },
  });

  // Tasks for Acme
  const acmeTasks = [
    {
      id: '66661111-1111-4111-8111-111111111111',
      title: 'Implement Optimistic Locking on Task Updates',
      description: 'Prevent silent overwrites using version column and 409 Conflict diff payload.',
      status: 'IN_PROGRESS' as const,
      priority: 'CRITICAL' as const,
      assigneeId: usersData[2].id,
      dueDate: new Date(Date.now() + 2 * 86400000),
      estimatedHours: 8,
      position: 0,
    },
    {
      id: '66662222-2222-4222-8222-222222222222',
      title: 'Build FastAPI Streaming Export Worker',
      description: 'Process 100k+ activity events in constant memory using Python generators.',
      status: 'IN_REVIEW' as const,
      priority: 'HIGH' as const,
      assigneeId: usersData[1].id,
      dueDate: new Date(Date.now() - 1 * 86400000), // Overdue for analytics demo
      estimatedHours: 6,
      position: 0,
    },
    {
      id: '66663333-3333-4333-8333-333333333333',
      title: 'Configure Nginx Reverse Proxy & HTTPS Headers',
      description: 'Restrict direct DB access and terminate TLS at edge.',
      status: 'TODO' as const,
      priority: 'MEDIUM' as const,
      assigneeId: usersData[2].id,
      dueDate: new Date(Date.now() + 5 * 86400000),
      estimatedHours: 4,
      position: 0,
    },
    {
      id: '66664444-4444-4444-8444-444444444444',
      title: 'Verify Refresh Token Rotation & Reuse Detection',
      description: 'Revoke entire token family on stolen refresh token replay.',
      status: 'DONE' as const,
      priority: 'HIGH' as const,
      assigneeId: usersData[0].id,
      dueDate: new Date(Date.now() - 3 * 86400000),
      estimatedHours: 5,
      position: 0,
    },
  ];

  for (const t of acmeTasks) {
    await prisma.task.upsert({
      where: { id: t.id },
      update: {},
      create: {
        ...t,
        organizationId: acme.id,
        projectId: proj1.id,
        milestoneId: m1.id,
        createdById: usersData[0].id,
      },
    });
  }

  // Nova confidential task (for cross-tenant verification)
  await prisma.task.upsert({
    where: { id: '66669999-9999-4999-8999-999999999999' },
    update: {},
    create: {
      id: '66669999-9999-4999-8999-999999999999',
      organizationId: nova.id,
      projectId: proj2.id,
      title: 'Nova Secret Roadmap Item',
      description: 'Must remain completely inaccessible to Acme Cloud users.',
      status: 'TODO',
      priority: 'CRITICAL',
      assigneeId: usersData[3].id,
      createdById: usersData[3].id,
      estimatedHours: 10,
    },
  });

  // Subtasks & Comments
  await prisma.subtask.upsert({
    where: { id: '77771111-1111-4111-8111-111111111111' },
    update: {},
    create: {
      id: '77771111-1111-4111-8111-111111111111',
      taskId: acmeTasks[0].id,
      title: 'Add atomic version check inside Prisma transaction',
      completed: true,
    },
  });
  await prisma.subtask.upsert({
    where: { id: '77772222-2222-4222-8222-222222222222' },
    update: {},
    create: {
      id: '77772222-2222-4222-8222-222222222222',
      taskId: acmeTasks[0].id,
      title: 'Wire Conflict Resolver Modal in Next.js UI',
      completed: false,
    },
  });

  await prisma.comment.upsert({
    where: { id: '88881111-1111-4111-8111-111111111111' },
    update: {},
    create: {
      id: '88881111-1111-4111-8111-111111111111',
      organizationId: acme.id,
      taskId: acmeTasks[0].id,
      authorId: usersData[1].id,
      body: 'Make sure 409 responses include both current server snapshot and conflicting fields.',
    },
  });

  // Initial Activity Events
  await prisma.activityEvent.upsert({
    where: { id: '99991111-1111-4111-8111-111111111111' },
    update: {},
    create: {
      id: '99991111-1111-4111-8111-111111111111',
      organizationId: acme.id,
      actorId: usersData[0].id,
      entityType: 'TASK',
      entityId: acmeTasks[0].id,
      action: 'TASK_CREATED',
      previousState: undefined,
      newState: { title: acmeTasks[0].title, status: 'TODO', version: 1 },
      requestId: 'seed-req-001',
    },
  });

  await prisma.activityEvent.upsert({
    where: { id: '99992222-2222-4222-8222-222222222222' },
    update: {},
    create: {
      id: '99992222-2222-4222-8222-222222222222',
      organizationId: acme.id,
      actorId: usersData[2].id,
      entityType: 'TASK',
      entityId: acmeTasks[0].id,
      action: 'TASK_UPDATED',
      previousState: { status: 'TODO', version: 1 },
      newState: { status: 'IN_PROGRESS', version: 2 },
      requestId: 'seed-req-002',
    },
  });

  console.log('Seed completed successfully.');
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

