import { Response } from 'express';

interface SseClient {
  id: string;
  organizationId: string;
  userId: string;
  res: Response;
}

class SseBroadcaster {
  private clients: Map<string, SseClient> = new Map();

  addClient(client: SseClient) {
    this.clients.set(client.id, client);
  }

  removeClient(id: string) {
    this.clients.delete(id);
  }

  publishToOrg(organizationId: string, event: string, data: unknown) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of this.clients.values()) {
      if (client.organizationId === organizationId) {
        client.res.write(payload);
      }
    }
  }

  publishToUser(organizationId: string, userId: string, event: string, data: unknown) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of this.clients.values()) {
      if (client.organizationId === organizationId && client.userId === userId) {
        client.res.write(payload);
      }
    }
  }

  clientCount(): number {
    return this.clients.size;
  }
}

export const sseBroadcaster = new SseBroadcaster();
