import { createInvestigationService, services } from '../src/server/service.ts';
import { key, mint, now, synthetic } from '../tests/fixtures/synthetic.ts';

const selected = process.argv[2] ?? 'positive';
const cases = {
  positive: { deposits: 'multi' },
  'single-signer': { deposits: 'single' },
  'missing-creator': { creator: false },
} as const;
if (!Object.hasOwn(cases, selected)) {
  console.error('Use positive, single-signer or missing-creator.');
  process.exitCode = 2;
} else {
  const mock = synthetic(cases[selected as keyof typeof cases]);
  const deps = services({ ...mock, key, now, cache: false, rpcEndpoint: 'solana',
    dailyLimit: 120, rpcLimit: 60, accessExpiresAt: Infinity });
  try {
    const report = await createInvestigationService(deps).start(mint).promise;
    console.log(JSON.stringify({ mode: 'synthetic', label: 'Synthetic example with invented data', case: selected, report }, null, 2));
  } finally { deps.transport.close(); }
}
