export const cacheKeys = {
  job: (fingerprint: string) => `job:${fingerprint}`,

  jobAnalysis: (fingerprint: string) => `job:analysis:${fingerprint}`,

  jobs: (query: string) => `jobs:${query}`,

  explorerSharedJobs: (preferenceHash: string) => `explorer:jobs:${preferenceHash}`,

  preferences: (userId: string) => `preferences:${userId}`,

  userPreference: (userId: string) => `user:preference:${userId}`,

  fingerprint: (fingerprint: string) => `fingerprint:${fingerprint}`,

  subscriptionStatus: (userId: string) => `subscription:${userId}`,

  userSentJob: (userId: string | number, fingerprint: string) =>
    `user:${userId}:sent:${fingerprint}`,

  linkLiveness: (hash: string) => `link:liveness:${hash}`,

  jobEnrichment: (hash: string) => `job:enrichment:${hash}`,

  enrichmentQueueList: () => 'jobs:enrichment:queue',

  enrichmentQueueSet: () => 'jobs:enrichment:queued',

  publicJobs: (queryKey: string) => `public:jobs:${queryKey}`,

  publicStats: () => 'public:stats',

  publicJobReportDedup: (jobId: string, ipHash: string) => `public:report:dedup:${jobId}:${ipHash}`,

  publicJobReportReporters: (jobId: string) => `public:report:ips:${jobId}`,

  publicApplyClicks: (jobId: string) => `public:clicks:${jobId}`,

  webBotReferrals: () => 'public:bot:referrals:web',
};
