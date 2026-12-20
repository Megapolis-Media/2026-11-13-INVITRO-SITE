import { overlayAuthorized } from '@/lib/event/server';
import { lookup } from '@/lib/event/draw';
import { forwardEvent } from '@/lib/event/forward';
import { db, responseError, ticketNumber } from '@/lib/participant/server';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

export async function GET(req: Request) {
  try {
    await overlayAuthorized(req);
    const forwarded = await forwardEvent(req, '/api/overlay');
    if (forwarded) return forwarded;
    const state = await db().prepare('SELECT * FROM overlay_state WHERE id=1')
      .first<{ visible: number; ticket: number; revision: number }>();
    if (!state?.visible) return Response.json({ visible: false, revision: state?.revision || 0 }, { headers });
    const ticket = await lookup(state.ticket);
    return Response.json({ ...ticket, number: ticketNumber(ticket.id), visible: true, revision: state.revision }, { headers });
  } catch (error) { return responseError(error); }
}
