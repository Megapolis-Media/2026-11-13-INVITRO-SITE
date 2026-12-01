export function parseTicketNumber(value:string) {
 const match=value.trim().match(/^(\d{1,2})\s*[-–—]\s*(\d{3})$|^(\d{1,2})(\d{3})$/);
 const group=Number(match?.[1]??match?.[3]);
 if(!match||group<1)return null;
 return {group,digits:match[2]??match[4]};
}

export function exactTicketId(value:string):number|null {
 const ticket=parseTicketNumber(value);
 return ticket?(ticket.group-1)*1000+Number(ticket.digits)+1:null;
}

export function drawnTicketIds(value:string):number[] {
 const ticket=parseTicketNumber(value);
 if(!ticket)return [];
 const {group,digits:[a,b,c]}=ticket;
 return [...new Set([a+b+c,a+c+b,b+a+c,b+c+a,c+a+b,c+b+a])]
  .map(digits=>(group-1)*1000+Number(digits)+1);
}
