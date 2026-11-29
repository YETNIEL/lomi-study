/**
 * Seed runner: upserts the three certificate templates from
 * prisma/seed-data.ts by key, inside a transaction, and reports counts.
 * Idempotent — safe to run on every deploy (the docker entrypoint runs it
 * after `prisma migrate deploy`).
 *
 * Usage:  DATABASE_URL=... pnpm --filter @lomi-study/api run seed
 */
import { prisma } from "../src/db.js";
import { seedTemplates } from "../src/services/seed.js";
import { templateSeeds } from "./seed-data.js";

async function main(): Promise<void> {
  const { upserted, total } = await seedTemplates(prisma, templateSeeds);

  console.log(
    `lomi-study seed: upserted ${upserted} template(s) ` +
      `(${templateSeeds.map((seed) => seed.key).join(", ")}); ${total} template(s) in database.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error("lomi-study seed failed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
