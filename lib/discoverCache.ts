// Only catalog JSON is shared, scoped by account and exact query.
type Value = Awaited<ReturnType<Response["json"]>>;
const responses=new Map<string,{expires:number;value:Value}>();
const pending=new Map<string,{job:Promise<Value>;controller:AbortController;readers:number}>();
export async function catalogJSON(user:string,url:string,init:RequestInit,refresh=false){
  const key=JSON.stringify([user,url,init.method,init.body]);
  const signal=init.signal;
  signal?.throwIfAborted();
  const hit=responses.get(key);
  if(!refresh && hit && hit.expires>Date.now())return hit.value;
  let entry=pending.get(key);
  if(!entry || entry.controller.signal.aborted){
    const controller=new AbortController();
    const job=fetch(url,{...init,signal:controller.signal}).then(async res=>{
      if(!res.ok)throw Error("Catalog unavailable");
      const value=await res.json();
      if(!controller.signal.aborted&&value&&!value.errors&&!value.error){
        responses.delete(key);
        if(responses.size>=80)responses.delete(responses.keys().next().value!);
        responses.set(key,{value,expires:Date.now()+300000});
      }
      return value;
    }).finally(()=>{if(pending.get(key)?.controller===controller)pending.delete(key)});
    entry={job,controller,readers:0};pending.set(key,entry);
  }
  entry.readers++;
  let abort=()=>{};
  try{
    if(!signal)return await entry.job;
    const stopped=new Promise<never>((_,reject)=>{
      abort=()=>reject(signal.reason);
      signal.addEventListener("abort",abort,{once:true});
    });
    return await Promise.race([entry.job,stopped]);
  }finally{
    signal?.removeEventListener("abort",abort);
    if(--entry.readers===0&&pending.get(key)===entry)entry.controller.abort();
  }
}
