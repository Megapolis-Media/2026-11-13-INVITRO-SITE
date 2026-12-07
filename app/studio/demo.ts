import {type InboxRow, type Section} from '@/lib/broadcast/inbox';

// Synthetic examples for the existing /admin?demo=1 mode. No private media or mail actions.
const examples: Record<Section,InboxRow[]> = {
  greetings: [
    {id:'g1',created:3,sender:'Мария Соколова',details:'Москва',recipient:'Команде лаборатории',body:'С наступающим! Спасибо за поддержку в самые загруженные дни. Пусть в новом году будет больше поводов встречаться всей командой!'},
    {id:'g2',created:2,sender:'Илья Волков',details:'Урал',recipient:'Коллегам из Екатеринбурга',body:'Передаю привет нашей утренней смене!',media:'demo'},
    {id:'g3',created:1,sender:'Анна Белова',details:'Центр',recipient:'Всем филиалам',body:'Пусть новый год начнётся с хороших новостей!'},
  ],
  orders: [
    {id:'o1',created:2,sender:'Елена Морозова',track:'Алсу — Зимний сон',body:'Коллегам из Казани'},
    {id:'o2',created:1,sender:'Алексей Смирнов',track:'ABBA — Happy New Year'},
  ],
  postcards: [
    {id:'p1',created:3,sender:'Алексей Смирнов',recipient:'Мария Соколова',email:'maria@example.test',delivery:'queued'},
    {id:'p2',created:2,sender:'Мария Соколова',recipient:'Илья Волков',email:'ilya@example.test',delivery:'sending'},
    {id:'p3',created:1,sender:'Елена Морозова',recipient:'Анна Белова',email:'anna@example.test',delivery:'sent'},
  ],
  messages: [{id:'m1',created:1,sender:'Илья Волков',kind:'support',body:'Как включить радио на телефоне?'}],
  files: [{id:'f1',created:1,sender:'Илья Волков',media:'demo',body:'Привет из Екатеринбурга.mp3',kind:'audio/mpeg'}],
};
export function demoPage(section:Section,filter:string,oldest:boolean){
  const rows=examples[section].filter(row=>{
    if(filter==='all')return true;
    if(filter==='media')return !!row.media;
    if(filter==='text')return !row.media;
    if(filter==='dedication')return !!row.body;
    return row.delivery===filter || row.kind?.split('/')[0]===filter;
  }).map(row=>({...row,created:Date.UTC(2026,11,7,8,row.created*11)}));
  const counts=Object.fromEntries(Object.entries(examples).map(([key,list])=>[key,list.length])) as Record<Section,number>;
  return {counts,total:rows.length,rows:oldest?rows.reverse():rows,mailReady:false};
}
