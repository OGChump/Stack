"use client";
import React,{useEffect,useState} from "react";
import {supabase} from "@/lib/supabaseClient";
import type {MediaItem} from "./StackApp";
const field="rounded-xl bg-neutral-900 border border-white/15 px-3 py-2 text-sm max-w-full";
const btn=field+" hover:bg-white/15 disabled:opacity-40";
type Entry={id:string;author:string;title:string;kind:string;item_id:string;stack_checks:{member:string}[]};
type List={id:string;name:string;owner:string;stack_entries:Entry[];stack_invites:{member:string}[]};
export function Lists({items,user,shared,friends}:{items:MediaItem[];user:string;shared:boolean;friends:{id:string;name:string}[]}){
 const [lists,set]=useState<List[]>([]),[id,select]=useState(""),[name,rename]=useState(""),[q,search]=useState(""),[msg,status]=useState(""),[tick,reload]=useState(0);
 const list=lists.find(l=>l.id===id)??lists[0];
 useEffect(()=>{
 let alive=true;
 async function read(){
 const request=++seq;
 const {data,error}=await supabase.from("stack_lists").select("id,name,owner,stack_invites(member),stack_entries(id,title,kind,item_id,author,stack_checks(member))").eq("shared",shared).order("name");
 if(alive&&request===seq){if(error)status("Unable to load lists. Retry.");else {set(data??[]);status("")}}
 }
 let seq=0;
 const focus=()=>{if(!document.hidden)void read().catch(()=>{if(alive)status("Unable to load lists. Retry.")})};
 focus();const timer=setInterval(focus,60000);window.addEventListener("focus",focus);document.addEventListener("visibilitychange",focus);window.addEventListener("online",focus);
 return ()=>{alive=false;clearInterval(timer);document.removeEventListener("visibilitychange",focus);window.removeEventListener("online",focus);window.removeEventListener("focus",focus)};
 },[shared,tick,user]);
 async function run(action:PromiseLike<{error:{message:string}|null;data?:unknown}>,create=false){
 status("Saving…");const {error,data}=await action;
 if(error){status("Change failed. Refresh and try again.");return}
 if(create){select((data as {id:string}).id);rename("")}
 search("");reload(x=>x+1);
 }
 const label=(uid:string)=>uid===user?"You":friends.find(f=>f.id===uid)?.name??"Member";
 return <section className="stack-surface rounded-3xl p-5 space-y-4">
 <div className="flex items-center justify-between"><h2 className="font-semibold">{shared?"Shared watchlists":"Collections"}</h2><button className={btn} onClick={()=>reload(x=>x+1)}>Refresh</button></div>
 <form className="flex gap-2 flex-wrap" onSubmit={e=>{e.preventDefault();if(name.trim())void run(supabase.from("stack_lists").insert({name:name.trim(),shared,owner:user}).select("id").single(),true)}}>
 <input className={field} value={name} maxLength={80} onChange={e=>rename(e.target.value)} placeholder={shared?"Watchlist name":"Collection name"} required/><button className={btn} disabled={!name.trim()}>Create</button></form>
 <div role="status" className="text-xs">{msg}</div>
 <div className="ui-options">{lists.map(l=><button key={l.id} aria-pressed={l.id===list?.id} onClick={()=>{select(l.id);search("")}}>{l.name} · {l.stack_entries.length}</button>)}</div>
 {list&&<>
 {shared&&list.owner===user&&<details><summary className="cursor-pointer">Manage friends</summary><div className="flex gap-2 flex-wrap mt-3">{friends.map(f=>{
 const joined=list.stack_invites.some(i=>i.member===f.id);
 return <button className={btn} key={f.id} onClick={()=>void run(joined?supabase.from("stack_invites").delete().eq("list_id",list.id).eq("member",f.id):supabase.from("stack_invites").insert({list_id:list.id,member:f.id,owner:user}))}>{joined?"Remove ":"Invite "}{f.name}</button>
 })}{!friends.length&&"No friends yet"}</div></details>}
 <input className={field+" w-full"} placeholder="Add a title from your library" value={q} onChange={e=>search(e.target.value)}/>
 {q.trim()&&<div className="flex flex-wrap gap-2">{items.filter(i=>i.title.toLowerCase().includes(q.trim().toLowerCase())&&!list.stack_entries.some(e=>e.item_id===i.id&&e.author===user)).slice(0,10).map(i=><button key={i.id} className={btn} onClick={()=>{if(shared&&!confirm("Share the title and format of "+i.title+" with this watchlist?"))return;void run(supabase.from("stack_entries").insert({list_id:list.id,author:user,item_id:i.id,title:i.title,kind:i.type}))}}>+ {i.title} · {i.type}</button>)}</div>}
 {list.stack_entries.map(e=>{
 const checked=e.stack_checks.some(c=>c.member===user);
 return <div key={e.id} className="flex items-center flex-wrap gap-3 border-t border-white/10 pt-3"><div className="flex-1 min-w-32 break-words">{e.title}<div className="text-xs text-neutral-400">{e.kind}{shared&&" · Added by "+label(e.author)}</div>{shared&&<div className="text-xs text-emerald-300">Finished · {e.stack_checks.map(c=>label(c.member)).join(", ")||"0"}</div>}</div>
 {shared&&<button className={btn} aria-pressed={checked} onClick={()=>void run(checked?supabase.from("stack_checks").delete().eq("entry_id",e.id).eq("member",user):supabase.from("stack_checks").insert({entry_id:e.id,member:user}))}>{checked?"✓ Finished":"Mark finished"}</button>}
 {(e.author===user||list.owner===user)&&<button className={btn} onClick={()=>{if(confirm("Remove "+e.title+" from this list?"))void run(supabase.from("stack_entries").delete().eq("id",e.id))}}>Remove</button>}</div>
 })}
 <button className="text-xs text-neutral-400" onClick={()=>{if(confirm(list.owner===user?"Delete this list and its progress? Library titles stay intact.":"Leave this watchlist?"))void run(list.owner===user?supabase.from("stack_lists").delete().eq("id",list.id):supabase.from("stack_invites").delete().eq("list_id",list.id).eq("member",user))}}>{list.owner===user?"Delete list":"Leave list"}</button>
 </>}
 </section>
}