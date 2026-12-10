import { initializeQuota, quotaConfig } from '../src/server/durable-quota.ts';

try {
  initializeQuota(quotaConfig());
  console.log(JSON.stringify({ event: 'quota_initialized' }));
} catch {
  console.error(JSON.stringify({ event: 'quota_initialization_failed' }));
  process.exitCode = 1;
}
