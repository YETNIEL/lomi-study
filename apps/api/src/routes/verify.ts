import type { FastifyInstance } from "fastify";
import { verifyTokenSchema } from "@lomi-study/shared";
import { verifyRateLimit } from "../plugins/limits.js";
import { getCertificateByToken, toCertificatePublic } from "../services/certificates.js";
import { parseParams } from "./helpers.js";

/**
 * Public certificate verification.
 *
 * CONTRACT GAP (documented): the Phase 2 brief describes VerifyResponse as
 * { status, recipientName, categoryLabel, programLine, issuedAt }, but the
 * binding shared contract (packages/shared/src/types.ts) and docs/RULES.md
 * §2 define it as { valid, certificate, reason } with reason
 * "not_found" | "revoked" | null. This route implements the shared/RULES
 * shape — the web worker consumes that shape.
 *
 * The route is mounted twice: under /api/v1 (the versioned API prefix) and
 * under /api (the path docs/ARCHITECTURE.md says the SPA calls). Both
 * return the same response. Unknown tokens return 200 with valid:false
 * (not 404) so a verification page can render the "not found" state from
 * the same shape; the brief's "404 for unknown token" conflicts with
 * RULES.md §2 and was not followed.
 */
export async function verifyRoutes(fastify: FastifyInstance): Promise<void> {
  const handler = async (request: import("fastify").FastifyRequest) => {
    const params = parseParams(verifyTokenSchema, request.params);
    const cert = await getCertificateByToken(fastify.db, params.token);
    if (!cert) {
      return { valid: false, certificate: null, reason: "not_found" };
    }
    if (cert.status === "REVOKED") {
      return { valid: false, certificate: toCertificatePublic(cert), reason: "revoked" };
    }
    return { valid: true, certificate: toCertificatePublic(cert), reason: null };
  };

  fastify.get(
    "/verify/:token",
    { config: { rateLimit: verifyRateLimit(fastify.config) } },
    handler,
  );
}
