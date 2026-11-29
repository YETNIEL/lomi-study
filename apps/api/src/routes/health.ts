import type { FastifyInstance } from "fastify";
import { ApiError } from "../errors.js";

export async function healthRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get("/health", async () => ({ ok: true }));

  fastify.get("/health/db", async (_request, reply) => {
    try {
      await fastify.db.$queryRaw`SELECT 1`;
      return { ok: true };
    } catch (error) {
      reply.status(503);
      throw new ApiError(
        503,
        "DB_UNAVAILABLE",
        `Database check failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  });
}
