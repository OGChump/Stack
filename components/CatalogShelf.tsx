"use client";
import Image from "next/image";
import { catalogJSON } from "@/lib/discoverCache";
import React,{useEffect,useState} from "react";
import {supabase} from "@/lib/supabaseClient";
import type {MediaItem} from "./StackApp";
type Card={type:"movie"|"tv";id:number;title:string;posterUrl?:string;date:string};
type Row={id:number;title?:string;name?:string;poster_path?:string;release_date?:string;first_air_date?:string;season_number?:number;episode_count?:number};
export function CatalogShelf({items,add,upcoming}:{items:MediaItem[];add:(card:Card)=>void;upcoming:boolean}){
 const [selected,choose]=useState(""),[rows,set]=useState<Card[]>([]),[msg,status]=useState(""),[retry,refresh]=useState(0);
 const choices=React.useMemo(()=>items.filter(i=>i.tmdbId&&i.tmdbType),[items]);
 const matches=React.useMemo(()=>new Map(choices.slice().reverse().map(i=>[i.tmdbType+":"+i.tmdbId,i])),[choices]);
 const seed=choices.find(i=>i.id===selected)??choices[0];
 const id=seed?.tmdbId,type=seed?.tmdbType;
 useEffect(()=>{
 const controller=new AbortController();
 async function load(){
 set([]);status("Loading…");
 const {data}=await supabase.auth.getSession();
 async function get(path:string){
 return catalogJSON(data.session?.user?.id || "", "/api/stack-catalog/"+path,{headers:{Authorization:"Bearer "+data.session?.access_token},signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])},retry>0);
 }
 function cards(list:Row[],kind:"movie"|"tv"):Card[]{return list.map(r=>({id:r.id,title:r.title||r.name||"Untitled",type:kind,date:r.release_date||r.first_air_date||"",posterUrl:r.poster_path?"https://image.tmdb.org/t/p/w342"+r.poster_path:undefined}))}
 let titles:Card[]=[];
 if(upcoming){
 const [movies,tv]=await Promise.all([get("discover/movie?upcoming=1"),get("discover/tv?upcoming=1")]);
 titles=[...cards(movies.results,"movie"),...cards(tv.results,"tv")].filter(c=>c.date).sort((a,b)=>a.date.localeCompare(b.date));
 }else if(id&&type){
 const detail=await get(type+"/"+id);
 if(detail.belongs_to_collection?.id)titles=cards((await get("collection/"+detail.belongs_to_collection.id)).parts,"movie").sort((a,b)=>a.date.localeCompare(b.date));
 if(type==="tv")titles=(detail.seasons??[]).map((s:Row)=>({...cards([s],"tv")[0],title:s.name+" · "+s.episode_count+" episodes"}));
 }
 if(!controller.signal.aborted){set(titles);status(titles.length?"":upcoming?"No upcoming releases.":"No linked series found.")}
 }
 void load().catch(()=>{if(!controller.signal.aborted)status("Catalog unavailable. Try again.")});return ()=>controller.abort()
 },[id,type,upcoming,retry]);
 return <section className="stack-surface rounded-3xl p-5 space-y-4">
 {upcoming?<h3>Upcoming movies and TV · Next 90 days</h3>:<select aria-label="Library title" className="w-full rounded-xl p-3 bg-neutral-900" value={seed?.id??""} onChange={e=>choose(e.target.value)}>{choices.map(i=><option key={i.id} value={i.id}>{i.title}</option>)}</select>}
 {msg==="Loading…"?<div className="catalog-wait grid grid-cols-2 sm:grid-cols-4 gap-3" role="status" aria-label="Loading series">{[1,2,3,4].map(i=><div key={i} className="aspect-[2/3] rounded-xl bg-white/10"/>)}</div>:msg&&<button onClick={()=>refresh(v=>v+1)}>{msg}</button>}
 <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-4">{rows.map((c,index)=>{
 const match=matches.get(c.type+":"+c.id);
 return <div key={c.type+c.id} className="series-card text-sm space-y-2">{c.posterUrl&&<Image unoptimized width={342} height={513} loading={index<2?"eager":"lazy"} decoding="async" className="rounded-xl aspect-[2/3] object-cover w-full" alt="" src={c.posterUrl}/>}<div>{c.title}</div><div className="text-xs text-neutral-400">{c.date} · {c.type==="tv"?"TV":"Movie"}</div>{!upcoming&&type==="tv"?null:match?<span className="text-emerald-300">{match.status.replace("_"," ")}</span>:<button className="rounded-xl border border-white/15 p-2" onClick={()=>add(c)}>+ Planned</button>}</div>
 })}</div></section>
}