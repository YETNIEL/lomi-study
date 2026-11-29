import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CERT_EVENT_CODE } from "@lomi-study/shared";
import { prisma } from "../db.js";
import { templateSeeds } from "../../prisma/seed-data.js";
import { seedTemplates } from "./seed.js";
import { issueCertificate } from "./certificates.js";

const hasDb = Boolean(process.env.DATABASE_URL);
const maybeDescribe = hasDb ? describe : describe.skip;

maybeDescribe("concurrent certificate numbering (real PostgreSQL)", () => {
  let adminId: string;

  beforeAll(async () => {
    await prisma.certificate.deleteMany();
    await prisma.certificateCounter.deleteMany();
    await prisma.user.deleteMany({ where: { email: "numbering-test@example.com" } });
    await seedTemplates(prisma, templateSeeds);
    const admin = await prisma.user.create({
      data: {
        email: "numbering-test@example.com",
        passwordHash: "not-a-real-hash",
        name: "Numbering Test",
        role: "ADMIN",
        emailVerified: true,
      },
    });
    adminId = admin.id;
  });

  afterAll(async () => {
    await prisma.certificate.deleteMany();
    await prisma.certificateCounter.deleteMany();
    await prisma.user.deleteMany({ where: { email: "numbering-test@example.com" } });
    await prisma.$disconnect();
  });

  it("never duplicates a number across 20 parallel issues", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        issueCertificate(
          prisma,
          { templateKey: "coordinator", recipientName: `Recipient ${i + 1}` },
          adminId,
        ),
      ),
    );
    const numbers = results.map((row) => row.number);
    expect(new Set(numbers).size).toBe(20);
    const sequences = results.map((row) => row.sequence).sort((a, b) => a - b);
    expect(sequences).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(numbers).toContain(`${CERT_EVENT_CODE}-CO-000001`);
    expect(numbers).toContain(`${CERT_EVENT_CODE}-CO-000020`);
  });

  it("keeps a separate sequence per template", async () => {
    const volunteer = await issueCertificate(
      prisma,
      { templateKey: "volunteer", recipientName: "First Volunteer" },
      adminId,
    );
    expect(volunteer.number).toBe(`${CERT_EVENT_CODE}-VO-000001`);
    const supervisor = await issueCertificate(
      prisma,
      { templateKey: "supervisor", recipientName: "First Supervisor" },
      adminId,
    );
    expect(supervisor.number).toBe(`${CERT_EVENT_CODE}-SU-000001`);
  });
});
