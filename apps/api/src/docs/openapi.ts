export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'WorkSphere Core API',
    version: '1.0.0',
    description:
      'Multi-tenant B2B project & task delivery REST API with JWT rotation, server-side RBAC, optimistic concurrency control (409 Conflict), and idempotent notifications.',
  },
  servers: [{ url: '/api/v1', description: 'Versioned REST API v1' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'CONFLICT' },
              message: { type: 'string' },
              details: { type: 'object' },
              requestId: { type: 'string' },
            },
          },
        },
      },
      TaskUpdateRequest: {
        type: 'object',
        required: ['expectedVersion'],
        properties: {
          expectedVersion: { type: 'integer', example: 1 },
          title: { type: 'string' },
          description: { type: 'string', nullable: true },
          status: { type: 'string', enum: ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'] },
          priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] },
          assigneeId: { type: 'string', format: 'uuid', nullable: true },
        },
      },
    },
  },
  paths: {
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register user and create initial organization',
        responses: {
          '201': { description: 'User & organization created with JWT tokens' },
          '409': { description: 'Email already registered' },
        },
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Authenticate and receive access + refresh tokens',
        responses: { '200': { description: 'Authenticated' }, '401': { description: 'Invalid credentials' } },
      },
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate refresh token with replay detection',
        responses: { '200': { description: 'New token pair' }, '401': { description: 'Revoked/expired token' } },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke refresh token',
        responses: { '200': { description: 'Logged out' } },
      },
    },
    '/orgs/{orgId}/projects': {
      get: {
        tags: ['Projects'],
        security: [{ bearerAuth: [] }],
        summary: 'List paginated tenant projects',
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'pageSize', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: { '200': { description: 'Paginated project list' }, '403': { description: 'Tenant denied' } },
      },
      post: {
        tags: ['Projects'],
        security: [{ bearerAuth: [] }],
        summary: 'Create project (ORG_OWNER or PROJECT_MANAGER)',
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '201': { description: 'Project created' }, '403': { description: 'Role denied' } },
      },
    },
    '/orgs/{orgId}/tasks': {
      get: {
        tags: ['Tasks'],
        security: [{ bearerAuth: [] }],
        summary: 'List filtered & paginated tasks',
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Task list' } },
      },
      post: {
        tags: ['Tasks'],
        security: [{ bearerAuth: [] }],
        summary: 'Create task',
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '201': { description: 'Task created' } },
      },
    },
    '/orgs/{orgId}/tasks/{taskId}': {
      patch: {
        tags: ['Tasks'],
        security: [{ bearerAuth: [] }],
        summary: 'Update task with optimistic locking (expectedVersion)',
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'taskId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/TaskUpdateRequest' } } },
        },
        responses: {
          '200': { description: 'Task updated and version incremented' },
          '409': { description: 'Stale version conflict with server snapshot and diff' },
        },
      },
    },
    '/orgs/{orgId}/audit-logs': {
      get: {
        tags: ['Audit'],
        security: [{ bearerAuth: [] }],
        summary: 'Query immutable activity history',
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Audit events' } },
      },
    },
    '/orgs/{orgId}/exports': {
      post: {
        tags: ['Exports'],
        security: [{ bearerAuth: [] }],
        summary: 'Trigger async CSV/NDJSON activity export job',
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '202': { description: 'Export job accepted' } },
      },
    },
    '/webhooks/inbound': {
      post: {
        tags: ['Webhooks'],
        summary: 'Receive HMAC-SHA256 signed webhook idempotently',
        responses: { '201': { description: 'Processed' }, '401': { description: 'Invalid signature' } },
      },
    },
  },
};
