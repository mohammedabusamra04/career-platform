import type { User, UserStatus, CreateUserInput } from '../user.types.js';
import type { Specialization } from '../../../shared/types/domain.types.js';

export interface UserPreferenceReconciliationRecord {
  telegramId: bigint;
  preferenceHash: string | null;
}

export interface SubscriberHealthSummaryItem {
  telegramId: string;
  name: string;
  status: string;
  specializations: Specialization[];
  experienceLevel: string;
  totalSentJobs: number;
  lastSentAt: string | null;
  latestDeliveryStatus: string;
}

export interface SubscribersHealthSummary {
  total: number;
  active: number;
  paused: number;
  list: SubscriberHealthSummaryItem[];
}

export interface IUserRepository {
  findByTelegramId(telegramId: number | bigint): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  create(data: CreateUserInput): Promise<User>;
  updateStatus(
    telegramId: number | bigint,
    status: UserStatus,
    pausedUntil?: Date | null,
  ): Promise<User>;
  updateStatusById(id: string, status: UserStatus, pausedUntil?: Date | null): Promise<User>;
  markAsDeleted(telegramId: number | bigint): Promise<User>;
  findActiveRecipients(now?: Date): Promise<User[]>;
  count?(): Promise<number>;
  existsAny?(): Promise<boolean>;
  findUsersWithPreferenceByTelegramIds?(
    telegramIds: Array<number | bigint>,
  ): Promise<UserPreferenceReconciliationRecord[]>;
  getSubscribersHealthSummary?(): Promise<SubscribersHealthSummary>;
}
