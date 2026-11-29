import { ZipArchive } from "archiver";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { CertificateDesign } from "@lomi-study/shared";
import {
  batchIssueSchema,
  issueCertificateSchema,
  revokeCertificateSchema,
} from "@lomi-study/shared";
import { notFound } from "../errors.js";
import { requireAdmin, requireAdminOrIssuer } from "../plugins/auth.js";
import {
  getCertificateById,
  issueCertificate,
  issueCertificateBatch,
  listBatchCertificates,
  listCertificates,
  revokeCertificate,
  toCertificatePublic,
} from "../services/certificates.js";
import {
  CERT_HEIGHT,
  CERT_WIDTH,
  renderCertificatePdf,
  renderCertificatePng,
} from "../certificates/render.js";
import { parseBody, parseParams, parseQuery } from "./helpers.js";

const idParamsSchema = z.object({ id: z.string().trim().min(1).max(64) });
const batchIdParamsSchema = z.object({ batchId: z.string().trim().min(1).max(64) });

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  template: z.enum(["coordinator", "supervisor", "volunteer"]).optional(),
  status: z.enum(["VALID", "REVOKED"]).optional(),
  search: z.string().trim().min(1).max(200).optional(),
});

export async function certificateRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get("/certificates", { preHandler: [requireAdmin] }, async (request) => {
    const query = parseQuery(listQuerySchema, request.query);
    const result = await listCertificates(
      fastify.db,
      { templateKey: query.template, status: query.status, search: query.search },
      query.page,
      query.limit,
    );
    return result;
  });

  fastify.post("/certificates", { preHandler: [requireAdminOrIssuer] }, async (request, reply) => {
    const input = parseBody(issueCertificateSchema, request.body);
    const created = await issueCertificate(fastify.db, input, request.user?.id ?? "");
    reply.status(201);
    return created;
  });

  fastify.post(
    "/certificates/batch",
    { preHandler: [requireAdminOrIssuer] },
    async (request, reply) => {
      const input = parseBody(batchIssueSchema, request.body);
      // Per-recipient validation happens in the Zod schema above; a recipient
      // with an empty name is rejected with 400 and reported, never skipped
      // silently. The batch itself runs in ONE transaction (see services).
      const recipients = input.recipients.map((recipient) => ({
        templateKey: input.templateKey,
        recipientName: recipient.recipientName,
        programLine: recipient.programLine,
        dateText: recipient.dateText,
        placeText: recipient.placeText,
        presidentName: recipient.presidentName,
        presidentTitle: recipient.presidentTitle,
        citation: recipient.citation,
        signatureImageUrl: recipient.signatureImageUrl,
      }));
      const result = await issueCertificateBatch(
        fastify.db,
        input.templateKey,
        recipients,
        request.user?.id ?? "",
      );
      reply.status(201);
      // Response shape from the brief: { batchId, created, errors }.
      // errors is empty here: invalid recipients fail validation up front
      // (400) and a mid-batch failure aborts the whole batch instead of
      // silently dropping names.
      return { batchId: result.batchId, created: result.created, errors: [] };
    },
  );

  fastify.get("/certificates/:id", { preHandler: [requireAdmin] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const cert = await getCertificateById(fastify.db, params.id);
    return toCertificatePublic(cert);
  });

  fastify.post("/certificates/:id/revoke", { preHandler: [requireAdmin] }, async (request) => {
    const params = parseParams(idParamsSchema, request.params);
    const input = parseBody(revokeCertificateSchema, request.body);
    return revokeCertificate(fastify.db, params.id, input.reason, request.user?.id ?? "");
  });

  fastify.get("/certificates/:id/png", { preHandler: [requireAdmin] }, async (request, reply) => {
    const params = parseParams(idParamsSchema, request.params);
    const cert = await getCertificateById(fastify.db, params.id);
    const png = await renderCertificatePng(
      toCertificatePublic(cert),
      cert.template.designJson as unknown as CertificateDesign,
      {
        appUrl: fastify.config.APP_URL,
        crestPath: fastify.config.CREST_PATH,
        officialDraft: fastify.config.OFFICIAL_DRAFT,
        chromiumExecutablePath: fastify.config.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      },
    );
    reply
      .header("Content-Type", "image/png")
      .header("Content-Disposition", `attachment; filename="${cert.number}.png"`)
      .header("X-Certificate-Width", String(CERT_WIDTH))
      .header("X-Certificate-Height", String(CERT_HEIGHT));
    return reply.send(png);
  });

  fastify.get("/certificates/:id/pdf", { preHandler: [requireAdmin] }, async (request, reply) => {
    const params = parseParams(idParamsSchema, request.params);
    const cert = await getCertificateById(fastify.db, params.id);
    const pdf = await renderCertificatePdf(
      toCertificatePublic(cert),
      cert.template.designJson as unknown as CertificateDesign,
      {
        appUrl: fastify.config.APP_URL,
        crestPath: fastify.config.CREST_PATH,
        officialDraft: fastify.config.OFFICIAL_DRAFT,
        chromiumExecutablePath: fastify.config.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      },
    );
    reply
      .header("Content-Type", "application/pdf")
      .header("Content-Disposition", `attachment; filename="${cert.number}.pdf"`);
    return reply.send(pdf);
  });

  fastify.get(
    "/certificates/batch/:batchId/zip",
    { preHandler: [requireAdmin] },
    async (request, reply) => {
      const params = parseParams(batchIdParamsSchema, request.params);
      const certs = await listBatchCertificates(fastify.db, params.batchId);
      if (certs.length === 0) {
        throw notFound(`No certificates found for batch "${params.batchId}".`);
      }
      const renderOptions = {
        appUrl: fastify.config.APP_URL,
        crestPath: fastify.config.CREST_PATH,
        officialDraft: fastify.config.OFFICIAL_DRAFT,
        chromiumExecutablePath: fastify.config.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      };
      reply.hijack();
      reply.raw.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="batch-${params.batchId}.zip"`,
      });
      const archive = new ZipArchive({ zlib: { level: 9 } });
      archive.on("error", (error: Error) => {
        reply.raw.destroy(error);
      });
      archive.pipe(reply.raw);
      for (const cert of certs) {
        const png = await renderCertificatePng(
          toCertificatePublic(cert),
          cert.template.designJson as unknown as CertificateDesign,
          renderOptions,
        );
        archive.append(png, { name: `${cert.number}.png` });
      }
      await archive.finalize();
    },
  );
}
