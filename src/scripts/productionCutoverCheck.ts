import { ProductionCutoverChecker } from '../modules/production/cutoverChecker.js';
import { prisma } from '../shared/database/prisma.service.js';
import { DatabaseHealthService } from '../shared/database/databaseHealth.service.js';
import { PrismaUserRepository } from '../modules/users/repositories/prismaUser.repository.js';
import { PrismaUserPreferenceRepository } from '../modules/preferences/repositories/prismaUserPreference.repository.js';
import { PrismaJobRepository } from '../modules/jobs/repositories/prismaJob.repository.js';
import { PrismaSentJobRepository } from '../modules/notifications/repositories/prismaSentJob.repository.js';
import { PrismaDeliverySlotRepository } from '../modules/notifications/repositories/prismaDeliverySlot.repository.js';
import redisClient from '../config/redis.js';
import logger from '../shared/utils/logger.js';

async function main() {
  logger.info('Starting Production Cutover Pre-flight Verification...');

  const checker = new ProductionCutoverChecker({
    databaseHealth: new DatabaseHealthService(prisma),
    userRepository: new PrismaUserRepository(prisma),
    userPreferenceRepository: new PrismaUserPreferenceRepository(prisma),
    jobRepository: new PrismaJobRepository(prisma),
    sentJobRepository: new PrismaSentJobRepository(prisma),
    deliverySlotRepository: new PrismaDeliverySlotRepository(prisma),
    redis: redisClient,
  });
  const report = await checker.executePreflight();

  const markdown = checker.generateMarkdownReport(report);
  console.log(markdown);

  await prisma.disconnect();
  if (redisClient.isOpen) {
    await redisClient.quit();
  }

  if (!report.allPassed) {
    logger.error('Cutover verification failed! One or more checks failed.');
    process.exit(1);
  }

  logger.info('✅ Production Cutover Pre-flight PASSED! System is ready for live traffic.');
  process.exit(0);
}

main().catch((err: unknown) => {
  logger.error(`Cutover check crashed: ${(err as Error).message}`);
  process.exit(1);
});
