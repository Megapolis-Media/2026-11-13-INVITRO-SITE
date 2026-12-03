import {lotteryConfig,ticketCounts,responseError} from '@/lib/participant/server';
export const dynamic='force-dynamic';
export async function GET(){
 try{
  const config=await lotteryConfig();
  const counts=await ticketCounts(config.groups);
  return Response.json({registeredTickets:counts.tickets,registeredParticipants:counts.participants,
   totalTickets:counts.totalTickets,totalParticipants:counts.totalParticipants,
   registrationOpen:!!config.open,updatedAt:new Date().toISOString()},{headers:{'Cache-Control':'no-store'}});
 }catch(e){return responseError(e)}
}
