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

export function parseRound(value:string) {
 const ticket=parseTicketNumber(value);
 if(!ticket||!/^[1-9]{3}$/.test(ticket.digits))return null;
 return {number:`${ticket.group}-${ticket.digits}`,digit:Number(ticket.digits.slice(-1))};
}

export type RoundTicket = {number:string; name:string; agglomeration:string};

export function prizeMatches(value:string, rows:RoundTicket[]) {
 const id=exactTicketId(value);
 const digits=parseTicketNumber(value)?.digits;
 const two:RoundTicket[]=[], one:RoundTicket[]=[];
 let main:(RoundTicket & {id:number})|null=null;
 if(id!==null && digits){
  for(const row of rows){
   if(exactTicketId(row.number)===id)main={...row,id};
   else if(row.number.endsWith(digits.slice(-2)))two.push(row);
   else if(row.number.endsWith(digits.slice(-1)))one.push(row);
  }
 }
 return {main,two,one};
}

export function drawnTicketIds(value:string):number[] {
 const ticket=parseTicketNumber(value);
 if(!ticket)return [];
 const {group,digits:[a,b,c]}=ticket;
 return [...new Set([a+b+c,a+c+b,b+a+c,b+c+a,c+a+b,c+b+a])]
  .map(digits=>(group-1)*1000+Number(digits)+1);
}
