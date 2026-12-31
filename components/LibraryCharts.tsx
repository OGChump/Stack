"use client";
import {minutesLabel} from "@/lib/seriesMinutes";
import React, {useState} from "react";

import {annualRecap, MONTHS as months, type RecapPoint as Point} from "../lib/annualRecap";

export function LibraryCharts({points,filtered,period,annual=false}:{annual?:boolean;points:Point[];filtered:Point[];period:string}) {
  const years=Array.from(new Set(points.map(i=>i.date.slice(0,4)).filter(y=>/^\d{4}$/.test(y)))).sort().reverse();
  const [selected,setSelected]=useState("");
  const [pick,setPick]=useState(-1);
  const [score,setScore]=useState(-1);
  const [mode,setMode]=useState<"year"|"rolling">("year");
  const fixed = !annual && period !== "all";
  const year=fixed ? period.slice(0,4) : years.includes(selected)?selected:years[0];
  const prior=String(Number(year)-1);
  const recap=annualRecap(points,year??"");
  const prev=annualRecap(points,prior);
  const now=new Date();
  const rollingKeys=months.map((_,i)=>{const d=new Date(now.getFullYear(),now.getMonth()-11+i,1);return {key:String(d.getFullYear())+"-"+String(d.getMonth()+1).padStart(2,"0"),label:months[d.getMonth()]};});
  const labels=mode==="year"?months:rollingKeys.map(d=>d.label);
  const scoped=(bins:Point[][])=>!fixed || period.length===4 ? bins :
    bins.map((bin,index)=>index===Number(period.slice(5))-1?bin:[]);
  const current=mode==="year"?scoped(recap.bins):rollingKeys.map(d=>points.filter(p=>p.date.startsWith(d.key)));
  const previous=mode==="year"?scoped(prev.bins):months.map(()=>[] as Point[]);
  const peak=Math.max(1,...[...current,...previous].map(a=>a.length));
  const total=(arr:Point[][])=>arr.reduce((sum,b)=>sum+b.length,0);
  const ratings=Array.from({length:10},()=>[] as Point[]);
  for(const p of filtered) if(typeof p.rating==="number" && p.rating>=0 && p.rating<=10) ratings[Math.max(0,Math.ceil(p.rating)-1)].push(p);
  const max=Math.max(1,...ratings.map(a=>a.length));
  const label=(idx:number)=>idx===0?"0 to 1":"Above "+idx+" through "+(idx+1);
  return <div className="ui-charts">
    {!annual&&<><section className="stack-surface rounded-3xl">
      <div className="ui-chart-heading flex-wrap"><h3>Completion history</h3>{fixed?<strong>{period}</strong>:<><select aria-label="Timeline range" value={mode} onChange={e=>{setMode(e.target.value as "year"|"rolling");setPick(-1)}}><option value="year">Year comparison</option><option value="rolling">Last 12 months</option></select>{mode==="year" && year && <select aria-label="Comparison year" value={year} onChange={e=>{setSelected(e.target.value);setPick(-1)}}>
        {years.map(y=><option key={y}>{y}</option>)}</select>}</>}</div>
      {!year?<p>No dated completions yet.</p>:<>
      <p><i/>{mode==="year"?year:"Last 12 months"} · {total(current)} {mode==="year"&&<> &nbsp; <i className="ui-prior"/>{prior} · {total(previous)}</>}</p>
      <div className="ui-bars">
        {labels.map((name,i)=>{
          const outside=fixed && period.length===7 && i!==Number(period.slice(5))-1;
          const desc=(mode==="year"?name+" "+year:rollingKeys[i].key)+", "+current[i].length+" completed"+(mode==="year"?". "+prior+", "+previous[i].length:"");
          return <button disabled={outside} className={outside?"opacity-40":""} key={name} type="button" aria-label={outside?name+" outside selected month":desc} title={outside?undefined:desc} aria-pressed={pick===i} onClick={()=>setPick(pick===i?-1:i)}>
            <span><b style={{height:100*current[i].length/peak+"%"}}/>{mode==="year"&&<b className="ui-prior" style={{height:100*previous[i].length/peak+"%"}}/>}</span>{name}
          </button>;
        })}
      </div>
      <div aria-live="polite">{pick<0?"Choose a month to view titles.":<>{mode==="year"?months[pick]+" "+year:rollingKeys[pick].key} · {current[pick].length} completed <Titles rows={current[pick]}/>{mode==="year"&&<><p>{months[pick]} {prior} · {previous[pick].length} completed</p><Titles rows={previous[pick]}/></>}</>}</div>
      </>}
    </section>
    <section className="stack-surface rounded-3xl">
      <div className="ui-chart-heading"><h3>Rating distribution</h3><strong>{total(ratings)} rated</strong></div>
      <p>{period==="all"?"All time":period} · Completed titles, out of 10</p>
      {total(ratings)?<>
        <div className="ui-bars">
          {ratings.map((bin,i)=><button type="button" key={i} aria-label={label(i)+", "+bin.length+" titles"} title={label(i)} aria-pressed={score===i} onClick={()=>setScore(score===i?-1:i)}>
            <span><b style={{height:85*bin.length/max+"%"}}><em>{bin.length||""}</em></b></span>{i+1}
          </button>)}
        </div>
        <div aria-live="polite">{score<0?"Choose a rating to see titles.":<>{label(score)} · {ratings[score].length} titles<Titles rows={ratings[score]}/></>}</div>
        
      </>:<p>No rated completions in this period.</p>}
    </section>
    </>}
    {annual&&<section className="stack-surface rounded-3xl col-span-full">
      <div className="ui-chart-heading"><h3>{year??"Annual"} recap</h3>{year&&<select aria-label="Recap year" value={year} onChange={e=>{setSelected(e.target.value);setPick(-1)}}>{years.map(y=><option key={y}>{y}</option>)}</select>}</div>
      {!recap.total?<p>No dated completions for this year.</p>:<>
        <p>{prev.total ? `${recap.total-prev.total>=0?"+":""}${recap.total-prev.total} completions vs ${prior}` : `No logged completions in ${prior} for comparison`}</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">{[[String(recap.total),"Completed"],[recap.average===null?"Not rated":recap.average.toFixed(2)+"/10","Average rating"],[minutesLabel(recap.minutes),"Logged time"],[recap.bestMonth<0?"None":months[recap.bestMonth],"Busiest month"]].map(([value,label])=><div key={label} className="rounded-xl border border-white/10 bg-white/5 p-3"><div className="text-xl font-semibold">{value}</div><div className="text-xs text-neutral-400">{label}</div></div>)}</div>
        <p className="text-xs text-neutral-400">Completed entries · {recap.rows.filter(p=>p.missing).length} missing or incomplete times · {recap.rows.filter(p=>p.estimated&&!p.missing).length} estimated</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><div><h4 className="font-medium">Media mix</h4>{recap.types.map(t=><div key={t.label} className="flex justify-between text-sm mt-2"><span>{t.label}</span><span>{t.count}</span></div>)}</div><div><h4 className="font-medium">Top tags</h4>{recap.tags.slice(0,5).map(t=><div key={t.label} className="flex justify-between text-sm mt-2"><span>{t.label}</span><span>{t.count}</span></div>)}{!recap.tags.length&&<p>No tags yet.</p>}</div></div>
        <details className="mt-4"><summary className="cursor-pointer">Top rated titles ({recap.rated} rated)</summary><Titles rows={recap.topRated}/></details>
        <details className="mt-3"><summary className="cursor-pointer">Favorites ({recap.favorites.length})</summary><Titles rows={recap.favorites}/></details>
        <button type="button" className="mt-4 px-3 py-2 rounded-xl border border-white/15 bg-white/5 text-sm hover:bg-white/10" onClick={()=>{const summary=[`${year} Stack recap`,`${recap.total} completed`,`${recap.rated} rated; average ${recap.average===null?"unrated":recap.average.toFixed(2)+"/10"}`,`${(recap.minutes/60).toFixed(1)} hours logged`,`Media: ${recap.types.map(t=>`${t.label}: ${t.count}`).join(", ")}`,`Top tags: ${recap.tags.slice(0,5).map(t=>`${t.label}: ${t.count}`).join(", ")}`,`Busiest month: ${months[recap.bestMonth]??"None"}`, "Top rated titles:",...recap.topRated.map(p=>`${p.title} (${p.type}): ${p.rating}/10`),"Favorites:",...recap.favorites.map(p=>`${p.title} (${p.type})`)].join("\n");const url=URL.createObjectURL(new Blob([summary],{type:"text/plain"}));const a=document.createElement("a");a.href=url;a.download=`stack-recap-${year}.txt`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}}>Download recap</button>
        
      </>}
    </section>}
  </div>
}

function Titles({rows}:{rows:Point[]}) {
  if(!rows.length) return null;
  return <ul className="ui-chart-list">{rows.map((p,i)=><li key={i}><span>{p.title}</span><span>{p.type} · {p.rating??"—"}</span></li>)}</ul>;
}
