/**
 * Seed helpers (upsert logic only).
 *
 * The seed DATA lives in apps/api/prisma/seed-data.ts and is passed in by
 * the caller (prisma/seed.ts). This module deliberately does NOT import
 * that file: the build tsconfig roots the compiled output at src/, and an
 * import of a file outside src/ breaks `tsc -p tsconfig.build.json`
 * (TS6059). The seed shape is therefore declared structurally here; the
 * TemplateSeed interface in prisma/seed-data.ts is identical, so the
 * runner's data satisfies it without a cross-boundary import.
 */
import type { CategoryKey, CertificateDesign } from "@lomi-study/shared";
import type { Prisma, PrismaClient } from "@prisma/client";

export interface TemplateSeedInput {
  key: CategoryKey;
  label: string;
  code: string;
  citation: string;
  designJson: CertificateDesign;
}

export async function seedTemplates(
  db: PrismaClient,
  seeds: TemplateSeedInput[],
): Promise<{ upserted: number; total: number }> {
  let upserted = 0;
  for (const seed of seeds) {
    await db.certificateTemplate.upsert({
      where: { key: seed.key },
      update: {
        label: seed.label,
        code: seed.code,
        citation: seed.citation,
        designJson: seed.designJson as unknown as Prisma.InputJsonValue,
      },
      create: {
        key: seed.key,
        label: seed.label,
        code: seed.code,
        citation: seed.citation,
        designJson: seed.designJson as unknown as Prisma.InputJsonValue,
      },
    });
    upserted += 1;
  }
  const total = await db.certificateTemplate.count();
  return { upserted, total };
}
