import { createInvestigationService, services } from '../src/server/service.ts';
import { isSolanaAddress } from '../src/shared/solana.ts';
import { isExampleIdentifier } from '../src/shared/example-identifiers.ts';

const mint = process.argv[2] ?? '';
if (!isSolanaAddress(mint) || isExampleIdentifier(mint)) {
  console.error('Usage: npm run investigate -- <Solana mint> [--events]');
  process.exitCode = 2;
} else {
  const dependencies = services();
  const stream = process.argv.includes('--events');
  try {
    const service = createInvestigationService(dependencies);
    const { id, promise } = service.start(mint, stream ? event => console.log(JSON.stringify(event)) : undefined);
    const report = await promise;
    if (!service.authorized()) {
      const safe = service.expiredReport(id, mint);
      if (stream) console.log(JSON.stringify({ type: 'report', id, report: safe }));
      else console.log(JSON.stringify(safe, null, 2));
    } else if (!stream) console.log(JSON.stringify(report, null, 2));
    if (report.state === 'unavailable') process.exitCode = 1;
  } catch {
    console.error('The investigation could not be completed.');
    process.exitCode = 1;
  } finally {
    dependencies.transport.close();
  }
}
