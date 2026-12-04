export type Participant={id:string,email:string,first:string,last:string,position:string,agglomeration:string,name:string,number:string,seconds:number,gameProgress:Record<'yak'|'pelsh',{solved:number,total:number}>,tickets:{id:number,number:string,kind:string}[],media:{id:string,name:string,type:string,kind:string,size:number}[]};
export async function api(action?:string,data:Record<string,unknown>={}) {
  const r=await fetch('/api/participant',action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...data})}:{cache:'no-store'});
  const v:any=await r.json();
  if (action==='code' && r.status===429 && v.reason==='code_pending') return v;
  if (!r.ok) throw new Error(v.error||'Не удалось выполнить запрос.');
  if (action && ['profile','answer','reward'].includes(action)) window.dispatchEvent(new Event('lottery:changed'));
  return v;
}
export async function upload(file:File,kind:string){const f=new FormData();f.set('file',file);f.set('kind',kind);f.set('consent','true');const r=await fetch('/api/participant',{method:'POST',body:f});const v:any=await r.json();if(!r.ok)throw new Error(v.error||'Файл не сохранён. Попробуйте ещё раз.');return v}
