import { PrismaClient } from '@prisma/client';
import { env } from '../config/env';

let prismaInstance: PrismaClient = new PrismaClient({
  log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

export function getPrisma(): PrismaClient {
  return prismaInstance;
}

export function setPrismaClient(customClient: PrismaClient): void {
  prismaInstance = customClient;
}

export const prisma = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getPrisma() as unknown as Record<string | symbol, unknown>;
    const value = client[prop];
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
