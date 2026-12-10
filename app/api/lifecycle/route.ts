import { lifecycleHandler } from '../../../src/server/lifecycle-handler.ts';
import { runtime as sharedRuntime } from '../../../src/server/runtime.ts';
import { localListenConfigured } from '../../../src/server/admission.ts';
import { quotaReady } from '../../../src/server/operations.ts';
import { liveAgreement } from '../../../src/server/live-agreement.ts';

export const runtime = 'nodejs';
export const maxDuration = 25;
const { service, admit } = sharedRuntime();
const handle = lifecycleHandler(service, Date.now, admit);
export async function POST(request: Request) {
  if (process.env.FOXY_ACCESS_MODE === 'public-single' && (!localListenConfigured(process.argv) || !quotaReady())) {
    return Response.json({ error: { code: 'public_unavailable', message: 'Live investigations are temporarily unavailable.' } }, {
      status: 503, headers: { 'Cache-Control': 'no-store' },
    });
  }
  return liveAgreement.require(request) ?? handle(request);
}
