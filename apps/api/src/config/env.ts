import path from 'path';
import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  API_PORT: z.coerce.number().int().positive().default(Number(process.env.PORT) || 4000),
  DATABASE_URL: z
    .string()
    .default('postgresql://worksphere:worksphere@localhost:5432/worksphere?schema=public'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev_access_secret_key_change_in_prod_32'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev_refresh_secret_key_change_in_prod_32'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  WEBHOOK_SIGNING_SECRET: z.string().default('dev_webhook_hmac_secret'),
  ANALYTICS_SERVICE_URL: z.string().default('http://localhost:8000'),
  ANALYTICS_INTERNAL_TOKEN: z.string().default('dev_internal_token'),
  EMAIL_WEBHOOK_URL: z.string().default('http://localhost:8000/v1/integrations/mock-email-sink'),
  ENABLE_CHAOS_DRILLS: z
    .string()
    .transform((v) => v === 'true')
    .default('true'),
  UPLOAD_DIR: z.string().default('./uploads'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
