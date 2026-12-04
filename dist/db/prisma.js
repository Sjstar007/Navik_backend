import { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
const globalForPrisma = globalThis;
export const prisma = globalForPrisma.prisma ??
    new PrismaClient({
        log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
if (env.NODE_ENV !== 'production') {
    globalForPrisma.prisma = prisma;
}
export async function checkDatabaseConnection() {
    await prisma.$queryRaw `SELECT 1`;
    return true;
}
export async function disconnectPrisma() {
    await prisma.$disconnect();
}
//# sourceMappingURL=prisma.js.map