import type { Update, UserFromGetMe } from 'grammy/types';

export type SimulatedBotCommand = '/jobs' | '/start';

export const TEST_BOT_INFO: UserFromGetMe = {
  id: 123456,
  is_bot: true,
  first_name: 'DeployMeLoadBot',
  username: 'deployme_load_bot',
  can_join_groups: true,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
};

/**
 * Generates a unique Telegram Bot API Update JSON payload for `/jobs` or `/start`
 * so `deduplicateMiddleware` treats each simulated request as distinct.
 */
export function createSimulatedTelegramUpdate(
  sequenceId: number,
  command: SimulatedBotCommand,
  userIdBase: number = 100_000_000,
  subscriberPoolSize: number = 10_000,
): Update {
  const userIndex = ((sequenceId - 1) % Math.max(1, subscriberPoolSize)) + 1;
  const telegramUserId = userIdBase + userIndex;
  const messageId = sequenceId;

  return {
    update_id: 900_000_000 + sequenceId,
    message: {
      message_id: messageId,
      date: Math.floor(Date.now() / 1000),
      chat: {
        id: telegramUserId,
        type: 'private',
        first_name: `LoadUser${userIndex}`,
        username: `load_user_${userIndex}`,
      },
      from: {
        id: telegramUserId,
        is_bot: false,
        first_name: `LoadUser${userIndex}`,
        username: `load_user_${userIndex}`,
        language_code: 'ar',
      },
      text: command,
      entities: [
        {
          offset: 0,
          length: command.length,
          type: 'bot_command',
        },
      ],
    },
  };
}
