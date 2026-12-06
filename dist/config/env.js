import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendEnvPath = path.resolve(__dirname, '../../.env');
if (process.env.NODE_ENV !== 'test') {
    dotenv.config({
        path: fs.existsSync(backendEnvPath) ? backendEnvPath : undefined,
        quiet: true,
    });
}
const envSchema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_NAME: z.string().min(1).default('AvsarPath'),
    APP_TIMEZONE: z.string().min(1).default('Asia/Kolkata'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    DATABASE_URL: z
        .string()
        .min(1)
        .default('postgresql://navik:navik_dev_password@localhost:5432/navik_dev?schema=public'),
    CORS_ORIGIN: z.string().default('http://localhost:3000'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
    ADMIN_EMAIL: z.string().email().default('admin@navik.local'),
    ADMIN_PASSWORD_HASH: z.string().optional(),
    ADMIN_JWT_SECRET: z.string().min(16).optional(),
});
export function parseEnv(raw = process.env) {
    const parsed = envSchema.safeParse(raw);
    if (!parsed.success) {
        const formatted = parsed.error.flatten().fieldErrors;
        throw new Error(`Invalid environment configuration: ${JSON.stringify(formatted)}`);
    }
    return parsed.data;
}
export const env = parseEnv();
export const corsOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
//# sourceMappingURL=env.js.map