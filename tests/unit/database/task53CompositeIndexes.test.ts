import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('TASK-53: Prisma Composite Indexes for SentJob & DigestDelivery', () => {
  const schemaPath = path.resolve(process.cwd(), 'prisma/schema.prisma');
  const migrationsDir = path.resolve(process.cwd(), 'prisma/migrations');

  const schemaContent = fs.readFileSync(schemaPath, 'utf-8');
  const allMigrationSql = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(migrationsDir, entry.name, 'migration.sql'))
    .filter((sqlPath) => fs.existsSync(sqlPath))
    .map((sqlPath) => fs.readFileSync(sqlPath, 'utf-8'))
    .join('\n');

  it('ensures SentJob defines composite unique index on (userId, jobId) in schema and migrations', () => {
    expect(schemaContent).toContain('@@unique([userId, jobId])');
    expect(allMigrationSql).toContain(
      'CREATE UNIQUE INDEX "SentJob_userId_jobId_key" ON "SentJob"("userId", "jobId");',
    );
  });

  it('ensures DigestDelivery defines composite index on (slotId, status, id) in schema and migrations', () => {
    expect(schemaContent).toContain('@@index([slotId, status, id])');
    expect(allMigrationSql).toMatch(
      /CREATE INDEX(?:\s+IF NOT EXISTS)?\s+"DigestDelivery_slotId_status_id_idx"\s+ON\s+"DigestDelivery"\("slotId",\s*"status",\s*"id"\);/,
    );
  });
});
