import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

function resolveGeminiApiKeys(envKeys?: string, singleKey?: string): string[] {
  if (envKeys) {
    return envKeys
      .split(',')
      .map((key) => key.trim())
      .filter((key) => key.length > 0);
  }
  return singleKey ? [singleKey] : [];
}

function parseCommaList(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  DATABASE_URL: z
    .string({
      required_error: 'DATABASE_URL is required',
      invalid_type_error: 'DATABASE_URL must be a string',
    })
    .min(1, 'DATABASE_URL cannot be empty')
    .refine((val) => val.startsWith('postgresql://') || val.startsWith('postgres://'), {
      message:
        'DATABASE_URL must be a valid PostgreSQL connection string starting with postgresql:// or postgres://',
    }),
  DATABASE_URL_UNPOOLED: z.string().optional(),
  DATABASE_POOL_SIZE: z.coerce.number().int().positive().default(20),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_API_KEYS: z.string().optional().default(''),
  PIPELINE_API_SECRET: z.string().optional().default(''),
  JOB_RUN_TIME_1: z.string().default('21:00'),
  JOB_RUN_TIME_2: z.string().default('21:00'),
  DAILY_DIGEST_TIME: z.string().default('21:00'),
  JOB_COLLECTION_LOCK_ID: z.coerce.number().int().default(824401),
  DIGEST_DELIVERY_LOCK_ID: z.coerce.number().int().default(824402),
  JOB_PIPELINE_LOCK_ID: z.coerce.number().int().default(824403),
  TIMEZONE: z.string().default('Asia/Gaza'),
  ADZUNA_APP_ID: z.string().optional().default(''),
  ADZUNA_APP_KEY: z.string().optional().default(''),
  JOOBLE_API_KEY: z.string().optional().default(''),
  RAPIDAPI_KEY: z.string().optional().default(''),
  MIN_MATCH_SCORE: z.coerce.number().default(40),
  MIN_DIGEST_SCORE_THRESHOLD: z.coerce.number().default(65),
  FIRECRAWL_API_KEY: z.string().optional().default(''),
  GREENHOUSE_BOARDS: z.string().optional().default(''),
  LEVER_BOARDS: z.string().optional().default(''),
  ASHBY_BOARDS: z.string().optional().default(''),
  WORKABLE_BOARDS: z.string().optional().default(''),
  TEAMTAILOR_BOARDS: z.string().optional().default(''),
  RECRUITEE_BOARDS: z.string().optional().default(''),
  BREEZY_BOARDS: z.string().optional().default(''),
  SMART_RECRUITERS_BOARDS: z.string().optional().default(''),
  GOOGLE_CSE_API_KEY: z.string().optional().default(''),
  GOOGLE_CSE_CX: z.string().optional().default(''),
  SERPER_API_KEY: z.string().optional().default(''),
  ADMIN_CHAT_ID: z.string().optional().default(''),
  ADMIN_TELEGRAM_ID: z.string().optional().default(''),
  TELEGRAM_BOT_USERNAME: z.string().optional().default('DeployMeRadarBot'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(20).default(1),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  CORS_ALLOWED_ORIGINS: z.string().optional().default(''),
  PUBLIC_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  PUBLIC_JOBS_RATE_LIMIT: z.coerce.number().int().positive().default(60),
  PUBLIC_STATS_RATE_LIMIT: z.coerce.number().int().positive().default(60),
  PUBLIC_REPORT_RATE_LIMIT: z.coerce.number().int().positive().default(10),
  PUBLIC_REPORT_MAX_PER_JOB: z.coerce.number().int().positive().default(10),
  PUBLIC_REPORT_JOB_WINDOW_MS: z.coerce.number().int().positive().default(86_400_000),
});

export type RawEnv = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown> = process.env): RawEnv {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const formattedErrors = result.error.issues
      .map((issue) => `[${issue.path.join('.') || 'env'}]: ${issue.message}`)
      .join('\n');
    throw new Error(`Environment validation failed:\n${formattedErrors}`);
  }
  return result.data;
}

const rawValidated = validateEnv({
  ...process.env,
  DATABASE_URL:
    process.env.DATABASE_URL ||
    (process.env.NODE_ENV === 'test'
      ? 'postgresql://postgres:postgres@localhost:5432/career_platform?schema=public'
      : undefined),
});

const env = {
  nodeEnv: rawValidated.NODE_ENV,
  port: rawValidated.PORT,
  telegramBotToken: rawValidated.TELEGRAM_BOT_TOKEN,
  redisUrl: rawValidated.REDIS_URL,
  databaseUrl: rawValidated.DATABASE_URL,
  databaseUrlUnpooled: rawValidated.DATABASE_URL_UNPOOLED || rawValidated.DATABASE_URL,
  databasePoolSize: rawValidated.DATABASE_POOL_SIZE,
  /** @deprecated use geminiApiKeys — kept for any code still reading the single key. */
  geminiApiKey: rawValidated.GEMINI_API_KEY,
  geminiApiKeys: resolveGeminiApiKeys(rawValidated.GEMINI_API_KEYS, rawValidated.GEMINI_API_KEY),
  pipelineApiKey: rawValidated.PIPELINE_API_SECRET,
  jobRunTime1: rawValidated.DAILY_DIGEST_TIME || '21:00',
  jobRunTime2: rawValidated.DAILY_DIGEST_TIME || '21:00',
  dailyDigestTime: rawValidated.DAILY_DIGEST_TIME || '21:00',
  digestDeliveryLockId: rawValidated.DIGEST_DELIVERY_LOCK_ID,
  jobCollectionLockId: rawValidated.JOB_COLLECTION_LOCK_ID,
  jobPipelineLockId: rawValidated.JOB_PIPELINE_LOCK_ID,
  timezone: rawValidated.TIMEZONE,
  adzunaAppId: rawValidated.ADZUNA_APP_ID,
  adzunaAppKey: rawValidated.ADZUNA_APP_KEY,
  joobleApiKey: rawValidated.JOOBLE_API_KEY,
  rapidApiKey: rawValidated.RAPIDAPI_KEY,
  minMatchScore: rawValidated.MIN_MATCH_SCORE,
  minDigestScoreThreshold: rawValidated.MIN_DIGEST_SCORE_THRESHOLD,
  firecrawlApiKey: rawValidated.FIRECRAWL_API_KEY,
  greenhouseBoards: parseCommaList(rawValidated.GREENHOUSE_BOARDS),
  leverBoards: parseCommaList(rawValidated.LEVER_BOARDS),
  ashbyBoards: parseCommaList(rawValidated.ASHBY_BOARDS),
  workableBoards: parseCommaList(rawValidated.WORKABLE_BOARDS),
  teamtailorBoards: parseCommaList(rawValidated.TEAMTAILOR_BOARDS),
  recruiteeBoards: parseCommaList(rawValidated.RECRUITEE_BOARDS),
  breezyBoards: parseCommaList(rawValidated.BREEZY_BOARDS),
  smartRecruitersBoards: parseCommaList(rawValidated.SMART_RECRUITERS_BOARDS),
  googleCseApiKey: rawValidated.GOOGLE_CSE_API_KEY,
  googleCseCx: rawValidated.GOOGLE_CSE_CX,
  serperApiKey: rawValidated.SERPER_API_KEY,
  adminChatId: rawValidated.ADMIN_CHAT_ID || rawValidated.ADMIN_TELEGRAM_ID || '',
  telegramBotUsername: rawValidated.TELEGRAM_BOT_USERNAME || 'DeployMeRadarBot',
  trustProxyHops: rawValidated.TRUST_PROXY_HOPS,
  requestTimeoutMs: rawValidated.REQUEST_TIMEOUT_MS,
  corsAllowedOrigins: parseCommaList(rawValidated.CORS_ALLOWED_ORIGINS),
  publicRateLimitWindowMs: rawValidated.PUBLIC_RATE_LIMIT_WINDOW_MS,
  publicJobsRateLimit: rawValidated.PUBLIC_JOBS_RATE_LIMIT,
  publicStatsRateLimit: rawValidated.PUBLIC_STATS_RATE_LIMIT,
  publicReportRateLimit: rawValidated.PUBLIC_REPORT_RATE_LIMIT,
  publicReportMaxPerJob: rawValidated.PUBLIC_REPORT_MAX_PER_JOB,
  publicReportJobWindowMs: rawValidated.PUBLIC_REPORT_JOB_WINDOW_MS,
};

export default env;
