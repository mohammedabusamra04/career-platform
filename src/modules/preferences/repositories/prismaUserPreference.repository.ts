import type { PrismaClient, UserPreference as PrismaUserPreferenceRecord } from '@prisma/client';
import { prisma as defaultPrisma } from '../../../shared/database/prisma.service.js';
import type {
  IUserPreferenceRepository,
  UserPreferenceEntity,
  UserPreferenceGroup,
} from './userPreference.repository.interface.js';
import {
  Specialization,
  RegionPreference,
  type MarketScope,
  type FrameworkFilterMode,
} from '../preference.taxonomy.js';
import { validateUserPreferences, type UserPreferenceInput } from '../preference.schema.js';
import { computePreferenceHash } from '../preference.hasher.js';
import { isUserEligibleForDigest } from '../../users/user.stateMachine.js';

export class PrismaUserPreferenceRepository implements IUserPreferenceRepository {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  public async savePreferences(
    userId: string,
    data: UserPreferenceInput,
  ): Promise<UserPreferenceEntity> {
    const validated = validateUserPreferences(data);
    const preferenceHash = computePreferenceHash(validated);

    const marketFields =
      data.targetMarkets !== undefined || data.targetCountry !== undefined
        ? {
            ...(data.targetMarkets !== undefined
              ? {
                  targetMarkets: (validated.targetMarkets ??
                    []) as PrismaUserPreferenceRecord['targetMarkets'],
                }
              : {}),
            ...(data.targetCountry !== undefined
              ? { targetCountry: validated.targetCountry ?? null }
              : {}),
          }
        : {};

    const frameworkFields =
      data.frameworks !== undefined || data.frameworkFilterMode !== undefined
        ? {
            ...(data.frameworks !== undefined ? { frameworks: validated.frameworks ?? [] } : {}),
            ...(data.frameworkFilterMode !== undefined
              ? { frameworkFilterMode: validated.frameworkFilterMode ?? 'BOOST' }
              : {}),
          }
        : {};

    const record = await this.db.userPreference.upsert({
      where: { userId },
      update: {
        specializations: validated.specializations as PrismaUserPreferenceRecord['specializations'],
        regionPreference:
          validated.regionPreference as PrismaUserPreferenceRecord['regionPreference'],
        ...marketFields,
        ...frameworkFields,
        experienceLevel: validated.experienceLevel ?? null,
        workType: validated.workType ?? null,
        preferenceHash,
      },
      create: {
        userId,
        specializations: validated.specializations as PrismaUserPreferenceRecord['specializations'],
        regionPreference:
          validated.regionPreference as PrismaUserPreferenceRecord['regionPreference'],
        ...marketFields,
        ...frameworkFields,
        experienceLevel: validated.experienceLevel ?? null,
        workType: validated.workType ?? null,
        preferenceHash,
      },
    });

    return this.mapToEntity(record);
  }

  public async findByUserId(userId: string): Promise<UserPreferenceEntity | null> {
    const record = await this.db.userPreference.findUnique({
      where: { userId },
    });

    return record ? this.mapToEntity(record) : null;
  }

  public async findByPreferenceHash(preferenceHash: string): Promise<UserPreferenceEntity[]> {
    const records = await this.db.userPreference.findMany({
      where: { preferenceHash },
    });

    return records.map((r) => this.mapToEntity(r));
  }

  public async findEquivalenceGroups(options?: {
    eligibleOnly?: boolean;
    now?: Date;
  }): Promise<Map<string, UserPreferenceGroup>> {
    const records = await this.db.userPreference.findMany({
      include: {
        user: true,
      },
    });

    const groups = new Map<string, UserPreferenceGroup>();
    const eligibleOnly = options?.eligibleOnly ?? false;
    const now = options?.now ?? new Date();

    for (const record of records) {
      if (eligibleOnly && record.user) {
        const isEligible = isUserEligibleForDigest(
          {
            status: record.user.status as any,
            pausedUntil: record.user.pausedUntil,
          },
          now,
        );

        if (!isEligible) {
          continue;
        }
      }

      const hash = record.preferenceHash;
      const existing = groups.get(hash);

      if (existing) {
        existing.userIds.push(record.userId);
      } else {
        groups.set(hash, {
          preferenceHash: hash,
          specializations: record.specializations as Specialization[],
          regionPreference: record.regionPreference as RegionPreference,
          ...(Array.isArray(record.targetMarkets) && record.targetMarkets.length > 0
            ? { targetMarkets: record.targetMarkets as MarketScope[] }
            : {}),
          ...(record.targetCountry ? { targetCountry: record.targetCountry } : {}),
          ...(Array.isArray(record.frameworks) && record.frameworks.length > 0
            ? { frameworks: record.frameworks }
            : {}),
          ...(record.frameworkFilterMode
            ? { frameworkFilterMode: record.frameworkFilterMode as FrameworkFilterMode }
            : {}),
          experienceLevel: record.experienceLevel,
          workType: record.workType,
          userIds: [record.userId],
        });
      }
    }

    return groups;
  }

  public async deleteByUserId(userId: string): Promise<void> {
    await this.db.userPreference.deleteMany({
      where: { userId },
    });
  }

  public async count(): Promise<number> {
    return this.db.userPreference.count();
  }

  public async existsAny(): Promise<boolean> {
    await this.db.userPreference.findFirst({ select: { id: true } });
    return true;
  }

  private mapToEntity(row: PrismaUserPreferenceRecord): UserPreferenceEntity {
    return {
      id: row.id,
      userId: row.userId,
      specializations: row.specializations as Specialization[],
      regionPreference: row.regionPreference as RegionPreference,
      ...(Array.isArray(row.targetMarkets) && row.targetMarkets.length > 0
        ? { targetMarkets: row.targetMarkets as MarketScope[] }
        : {}),
      ...(row.targetCountry ? { targetCountry: row.targetCountry } : {}),
      ...(Array.isArray(row.frameworks) && row.frameworks.length > 0
        ? { frameworks: row.frameworks }
        : {}),
      ...(row.frameworkFilterMode
        ? { frameworkFilterMode: row.frameworkFilterMode as FrameworkFilterMode }
        : {}),
      experienceLevel: row.experienceLevel,
      workType: row.workType,
      preferenceHash: row.preferenceHash,
      updatedAt: row.updatedAt,
    };
  }
}

export const userPreferenceRepository = new PrismaUserPreferenceRepository();
