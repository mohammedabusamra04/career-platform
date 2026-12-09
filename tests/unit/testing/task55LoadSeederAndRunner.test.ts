import { describe, it, expect, vi } from 'vitest';
import ms from 'ms';
import { SubscriberLoadSeeder } from '../../../src/testing/subscriberLoadSeeder.js';
import { LoadTestRunner } from '../../../src/testing/loadTestRunner.js';
import { MockTelegramServer } from '../../../src/testing/mockTelegramServer.js';
import { Specialization } from '../../../src/shared/types/domain.types.js';

describe('TASK-55: SubscriberLoadSeeder Schema Alignment & LoadTestRunner DI', () => {
  it('seeds User, UserPreference, and Job records matching Prisma schema fields', async () => {
    const userCreateMany = vi.fn().mockResolvedValue({ count: 5 });
    const prefCreateMany = vi.fn().mockResolvedValue({ count: 5 });
    const jobCreateMany = vi.fn().mockResolvedValue({ count: 4 });

    const mockPrisma = {
      user: { createMany: userCreateMany },
      userPreference: { createMany: prefCreateMany },
      job: { createMany: jobCreateMany },
    };

    const result = await SubscriberLoadSeeder.seedDatabase(mockPrisma as never, {
      subscribersCount: 5,
      jobsCount: 4,
    });

    expect(result.subscribersSeeded).toBe(5);
    expect(result.jobsSeeded).toBe(4);

    const prefData = prefCreateMany.mock.calls[0]?.[0]?.data as Array<Record<string, unknown>>;
    expect(prefData).toHaveLength(5);
    for (const row of prefData) {
      expect(typeof row.preferenceHash).toBe('string');
      expect((row.preferenceHash as string).length).toBe(64);
      expect(Array.isArray(row.specializations)).toBe(true);
      expect(Object.values(Specialization)).toContain((row.specializations as string[])[0]);
      expect(row).toHaveProperty('regionPreference');
      expect(row).not.toHaveProperty('experienceLevels');
      expect(row).not.toHaveProperty('workTypes');
      expect(row).not.toHaveProperty('targetRegions');
      expect(row).not.toHaveProperty('keywords');
    }

    const jobData = jobCreateMany.mock.calls[0]?.[0]?.data as Array<Record<string, unknown>>;
    expect(jobData).toHaveLength(4);
    for (const row of jobData) {
      expect(typeof row.deduplicationKey).toBe('string');
      expect(typeof row.semanticKey).toBe('string');
      expect(Object.values(Specialization)).toContain(row.primarySpecialization);
      expect(row.status).toBe('ACTIVE');
      expect(row.publishedAt).toBeInstanceOf(Date);
      expect(row).toHaveProperty('remoteScope');
      expect(row).not.toHaveProperty('isActive');
      expect(row).not.toHaveProperty('regionScope');
    }
  });

  it('seeds a DeliverySlot and chunked DigestDelivery rows via seedDeliverySlot', async () => {
    const slotUpsert = vi.fn().mockResolvedValue({
      id: 'slot-db-1',
      slotKey: 'digest:2026-12-06:2100',
      scheduledTime: new Date(),
      status: 'PENDING',
      totalRecipients: 4,
      sentCount: 0,
      failedCount: 0,
      startedAt: new Date(),
      completedAt: null,
    });
    const deliveryCreateMany = vi.fn().mockResolvedValue({ count: 4 });

    const mockPrisma = {
      deliverySlot: { upsert: slotUpsert },
      digestDelivery: { createMany: deliveryCreateMany },
    };

    const seeded = await SubscriberLoadSeeder.seedDeliverySlot(
      mockPrisma as never,
      'digest:2026-12-06:2100',
      ['u1', 'u2', 'u3', 'u4'],
    );

    expect(seeded.slotId).toBe('slot-db-1');
    expect(seeded.deliveriesSeeded).toBe(4);
    expect(slotUpsert).toHaveBeenCalledTimes(1);
    expect(deliveryCreateMany).toHaveBeenCalledTimes(1);
  });

  it('allows LoadTestRunner to accept injected repositories for real DB/Redis execution', async () => {
    const telegramServer = new MockTelegramServer();
    const { slot, deliveries } = SubscriberLoadSeeder.generateDeliverySlotWithRecipients(
      'digest:2026-12-06:2100',
      10,
    );

    const customRepo = {
      findSlotById: vi.fn().mockResolvedValue(slot),
      findSlotByKey: vi.fn().mockResolvedValue(slot),
      getOrCreateSlot: vi.fn().mockResolvedValue(slot),
      findUnfinishedSlots: vi.fn().mockResolvedValue([slot]),
      markSlotSkippedExpired: vi.fn().mockResolvedValue(slot),
      initializeDeliveries: vi.fn().mockResolvedValue(10),
      getPendingDeliveries: vi.fn().mockResolvedValue(deliveries),
      getPendingDeliveriesChunk: vi
        .fn()
        .mockResolvedValueOnce(deliveries)
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]),
      updateDeliveryStatus: vi.fn(),
      updateBatchDeliveryStatus: vi.fn().mockResolvedValue(undefined),
      completeSlot: vi.fn().mockResolvedValue({ ...slot, status: 'SENT' }),
    };

    const customUserRepo = {
      updateStatusById: vi.fn().mockResolvedValue({}),
    };

    const runner = new LoadTestRunner(telegramServer, {
      subscribersCount: 10,
      batchSize: 25,
      enablePacingDelay: false,
      slotId: slot.id,
      deliverySlotRepository: customRepo as never,
      userRepository: customUserRepo as never,
    });

    const { report } = await runner.execute();

    expect(report.status).toBe('PASSED');
    expect(report.delivery.totalSent).toBe(10);
    expect(report.delivery.duplicateCount).toBe(0);
    expect(customRepo.getPendingDeliveriesChunk).toHaveBeenCalled();
    expect(customRepo.updateBatchDeliveryStatus).toHaveBeenCalledTimes(1);
    expect(customRepo.completeSlot).toHaveBeenCalledWith(slot.id);
    expect(ms(report.durationMs)).toBeDefined();
  });
});
