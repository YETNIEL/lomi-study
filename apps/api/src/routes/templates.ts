import type { FastifyInstance } from "fastify";
import { toTemplatePublic } from "../services/certificates.js";

export async function templateRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get("/templates", async () => {
    const templates = await fastify.db.certificateTemplate.findMany({
      orderBy: { key: "asc" },
    });
    return templates.map(toTemplatePublic);
  });
}
