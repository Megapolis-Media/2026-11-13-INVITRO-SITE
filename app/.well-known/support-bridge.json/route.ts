import { forwardSupport } from '@/lib/support/forward';
import { supportProof } from '@/lib/support/bridge';

export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  return await forwardSupport(request) ?? supportProof(request);
}
