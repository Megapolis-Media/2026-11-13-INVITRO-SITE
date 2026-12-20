export const postcards=[
 {id:'snow-mail',title:'Снежная почта',subtitle:'Снегири, хвоя и добрые вести',image:'/postcards/snow-mail.webp'},
 {id:'warm-radio',title:'Тёплый эфир',subtitle:'Любимая волна и уют у окна',image:'/postcards/warm-radio.webp'},
 {id:'space-new-year',title:'Навстречу чудесам',subtitle:'Новый год космического масштаба',image:'/postcards/space-new-year.webp'},
 {id:'holiday-tv',title:'Праздничный телецентр',subtitle:'Ретро-телевизор у окна с видом на зимний город',image:'/postcards/holiday-tv.webp'},
 {id:'gift-delivery',title:'Доставка чудес',subtitle:'Голубой фургон с подарками в заснеженном лесу',image:'/postcards/gift-delivery.webp'},
 {id:'winter-warmth',title:'Зимнее тепло',subtitle:'Две кружки горячего чая у морозного окна',image:'/postcards/winter-warmth.webp'},
];
export async function sendBroadcast(form:FormData){const r=await fetch('/api/messages',{method:'POST',body:form});const value:any=await r.json();if(!r.ok)throw new Error(value.error||'Не удалось отправить. ваш текст остался в форме.');return value as {saved:boolean,delivery:'sent'|'queued'|'editor'|'undelivered',id:string};}
