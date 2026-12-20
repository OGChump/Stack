"use client";

import React, {useState} from "react";
import {DndContext} from "@dnd-kit/core";
import {MediaPosterGrid, BoardView, MALRow, DEFAULT_LIST_DISPLAY, TYPE_LABEL, STATUSES, type MediaItem} from "../../components/StackApp";
import {StackMark} from "../../components/StackNavigation";
import {LibraryCharts} from "../../components/LibraryCharts";

const names=["Solar Drift","The Archive","Daybreak","Night Train","Tidal Moon","Paper City","Orchard","Low Orbit","The Long Way","Afterglow","Quiet Signal","Frost Line","Red Dunes","Hourglass","Sixth Street","The Crossing","Echo Room","High Tide"];
const colors=[["#2a153d","#f96f51","#ffda8b"],["#081725","#17796e","#b5f3cf"],["#52242b","#f69047","#fff4ca"],["#151932","#536acc","#f2bdea"],["#132645","#2a889c","#eaebb5"],["#492330","#bd4e58","#ffd1a3"]];
function cover(i:number){
  const [dark,mid,light]=colors[i%6];
  const scenery=Array.from({length:18},(_,j)=>{
    const x=j*18, h=30+(j*47+i*90)%135;
    return i%2 ? '<rect x="'+x+'" y="'+(409-h)+'" width="19" height="'+h+'" fill="'+dark+'"/><rect x="'+(x+3)+'" y="'+(418-h)+'" width="3" height="8" fill="'+light+'"/>'
      : '<path d="M0 '+(270+j*8)+' Q'+(60+i*18)+' '+(230+j*13)+' 300 '+(280+j*8)+' V450H0Z" fill="'+dark+'" opacity=".23"/>';
  }).join("");
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="'+dark+'"/><stop offset=".7" stop-color="'+mid+'"/><stop offset="1" stop-color="'+dark+'"/></linearGradient></defs><rect width="300" height="450" fill="url(#a)"/><circle cx="'+(82+i*59%140)+'" cy="'+(155+i*19%93)+'" r="'+(44+i*11%46)+'" fill="'+light+'"/>'+scenery+'<text x="150" y="54" text-anchor="middle" font-family="serif" letter-spacing="2" font-size="23" fill="white">'+names[i].toUpperCase()+'</text></svg>';
  return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
}
function samples():MediaItem[]{
  return names.map((title,i)=>({
    title,id:"demo"+i,createdAt:(i%3?"2026":"2025")+"-"+String(i%12+1).padStart(2,"0")+"-10",
    type:(Object.keys(TYPE_LABEL) as MediaItem["type"][])[i%6],
    status:i<12?"completed":i<15?"in_progress":i<17?"planned":"dropped",
    tags:[["Sci-fi","Drama","Adventure","Mystery"][i%4]],posterUrl:cover(i),
    rating:i<12?[9,7,8,8,4,6,9,8,10,7,9,6][i]:undefined,favorite:i%5===0
  }));
}
export default function Sample(){
  const [items,setItems]=useState(samples);
  const [mode,setMode]=useState("Posters");
  const [filter,setFilter]=useState("all");
  const [query,setQuery]=useState("");
  const [square,setSquare]=useState(false);
  const [tone,setTone]=useState("#74b9dc");
  const list=items.filter(i=>(filter==="all"||i.status===filter)&&i.title.toLowerCase().includes(query.trim().toLowerCase()));
  const update=(id:string,p:Partial<MediaItem>)=>setItems(old=>old.map(i=>i.id===id?{...i,...p}:i));
  const remove=(id:string)=>setItems(old=>old.filter(i=>i.id!==id));
  const props={items:list,onUpdate:update,onDelete:remove,friendsById:new Map<string,string>(),ratingFormat:"ten" as const,displayPrefs:DEFAULT_LIST_DISPLAY};
  const points=items.filter(i=>i.status==="completed").map(i=>({...i,date:i.createdAt}));
  return <main className={"stack-bg min-h-screen "+(square?"stack-corners-square":"")} style={{"--stack-theme-focus":tone,background:"radial-gradient(ellipse at 0 0,#172138,transparent 60%),#070a12"} as React.CSSProperties}>
    <style>{`
      .ui-sample .stack-poster-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:16px}
      .ui-sample .stack-poster-card{overflow:hidden;border:1px solid var(--edge)}
      .ui-sample .stack-surface{background:#0e1421de}
      .stack-corners-square .ui-sample *{border-radius:0!important}
      @media(max-width:639px){.ui-sample .stack-poster-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}}
    `}</style>
    <div className="ui-stack ui-sample mx-auto max-w-6xl px-3 sm:px-6 py-6 space-y-5">
      <div className="ui-banner stack-surface relative overflow-hidden rounded-3xl border border-white/10">
        <div className="ui-mast relative">
          <div className="ui-brand"><StackMark/><h1>Stack</h1></div>
          <div className="ui-totals"><span><b>{items.length}</b> sample titles</span><span><b>{points.length}</b> completed</span></div>
          <div className="ui-account"><button type="button" onClick={()=>{setItems(samples());setQuery("");setFilter("all");setSquare(false);setTone("#74b9dc");setMode("Posters")}}>Reset preview</button></div>
        </div>
      </div>
      <div className="ui-options">{["Posters","List","Board","Stats"].map(m=><button key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{m}</button>)}</div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-300">
        <span>Sample library · Changes stay on this page.</span>
        <div className="flex gap-4 items-center">
          <select aria-label="Accent color" className="bg-neutral-950 p-2 rounded-lg" value={tone} onChange={e=>setTone(e.target.value)}>
            <option value="#74b9dc">Sky</option><option value="#10b981">Emerald</option><option value="#a78bfa">Violet</option><option value="#fb7185">Rose</option><option value="#f59e0b">Amber</option>
          </select>
          <label className="flex items-center gap-2"><input type="checkbox" checked={square} onChange={e=>setSquare(e.target.checked)}/>Square</label>
        </div>
      </div>
      {mode==="Stats"?<LibraryCharts points={points} filtered={points} period="all"/>:<>
        <div className="ui-filter stack-surface p-4 rounded-3xl border border-white/10">
          <div className="ui-library-title"><h2>Library</h2><span>{list.length} titles</span></div>
          <div className="ui-options">{[{id:"all",label:"All"},...STATUSES].map(s=><button key={s.id} onClick={()=>setFilter(s.id)} aria-pressed={filter===s.id}>{s.label}</button>)}</div>
          <input aria-label="Search titles" placeholder="Search titles" value={query} onChange={e=>setQuery(e.target.value)} className="w-full rounded-xl p-3 text-sm bg-black/30 border border-white/10"/>
        </div>
        {!list.length?<p>No matching titles.</p>:<DndContext onDragEnd={({active,over})=>{
          const status=STATUSES.find(s=>s.id===over?.id)?.id;
          if(status)update(String(active.id),{status});
        }}>
          {mode==="Posters"?<MediaPosterGrid {...props}/>:mode==="Board"?<BoardView {...props}/>:<div className="space-y-3">{list.map(item=><MALRow key={item.id} item={item} onDelete={()=>remove(item.id)} onUpdate={patch=>update(item.id,patch)}/>)}</div>}
        </DndContext>}
      </>}
    </div>
  </main>
}
