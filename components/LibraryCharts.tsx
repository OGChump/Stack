"use client";
import React, {useState} from "react";

type Point={title:string;date:string;rating?:number;type:string};
const months="Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

export function LibraryCharts({points,filtered,period}:{points:Point[];filtered:Point[];period:string}) {
  const years=Array.from(new Set(points.map(i=>i.date.slice(0,4)).filter(y=>/^\d{4}$/.test(y)))).sort().reverse();
  const [selected,setSelected]=useState("");
  const [pick,setPick]=useState(-1);
  const [score,setScore]=useState(-1);
  const year=years.includes(selected)?selected:years[0];
  const prior=String(Number(year)-1);
  function byMonth(y:string) {
    const bins=months.map(()=>[] as Point[]);
    for(const p of points) if(p.date.startsWith(y+"-")) bins[Number(p.date.slice(5,7))-1]?.push(p);
    return bins;
  }
  const current=byMonth(year), previous=byMonth(prior);
  const peak=Math.max(1,...[...current,...previous].map(a=>a.length));
  const total=(arr:Point[][])=>arr.reduce((sum,b)=>sum+b.length,0);
  const ratings=Array.from({length:10},()=>[] as Point[]);
  for(const p of filtered) if(typeof p.rating==="number" && p.rating>=0 && p.rating<=10) ratings[Math.max(0,Math.ceil(p.rating)-1)].push(p);
  const max=Math.max(1,...ratings.map(a=>a.length));
  const label=(idx:number)=>idx===0?"0 to 1":"Above "+idx+" through "+(idx+1);
  return <div className="ui-charts">
    <section className="stack-surface rounded-3xl">
      <div className="ui-chart-heading"><h3>Completion history</h3>{year && <select aria-label="Comparison year" value={year} onChange={e=>{setSelected(e.target.value);setPick(-1)}}>
        {years.map(y=><option key={y}>{y}</option>)}</select>}</div>
      {!year?<p>No dated completions yet.</p>:<>
      <p><i/>{year} · {total(current)} &nbsp; <i className="ui-prior"/>{prior} · {total(previous)}</p>
      <div className="ui-bars">
        {months.map((name,i)=>{
          const desc=name+" "+year+", "+current[i].length+" completed. "+prior+", "+previous[i].length;
          return <button key={name} type="button" aria-label={desc} title={desc} aria-pressed={pick===i} onClick={()=>setPick(pick===i?-1:i)}>
            <span><b style={{height:100*current[i].length/peak+"%"}}/><b className="ui-prior" style={{height:100*previous[i].length/peak+"%"}}/></span>{name}
          </button>;
        })}
      </div>
      <div aria-live="polite">{pick<0?"Choose a month to compare both years.":<>{months[pick]} {year} · {current[pick].length} completed &nbsp; / &nbsp; {prior} · {previous[pick].length} completed
        <Titles rows={current[pick]}/></>}</div>
      <small>Uses completion dates, then tracked month or entry date. Unknown dates are excluded.</small></>}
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
        <small>Each bar includes scores up to its label.</small>
      </>:<p>No rated completions in this period.</p>}
    </section>
  </div>
}

function Titles({rows}:{rows:Point[]}) {
  if(!rows.length) return null;
  return <ul className="ui-chart-list">{rows.map((p,i)=><li key={i}><span>{p.title}</span><span>{p.type} · {p.rating??"—"}</span></li>)}</ul>;
}
