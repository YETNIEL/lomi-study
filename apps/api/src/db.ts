import { PrismaClient } from "@prisma/client";

declare global {
  var __lomiPrisma: PrismaClient | undefined;
}

/**
 * PrismaClient singleton. In dev/test the module may be reloaded (tsx watch,
 * vitest); keeping the client on a global avoids exhausting the Postgres
 * connection pool with one client per reload.
 */
export const prisma: PrismaClient =
  globalThis.__lomiPrisma ?? new PrismaClient({ log: ["error", "warn"] });

if (process.env.NODE_ENV !== "production") {
  globalThis.__lomiPrisma = prisma;
}
