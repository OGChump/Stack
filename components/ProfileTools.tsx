"use client";
import React,{useEffect,useRef,useState} from "react";
import {supabase} from "../lib/supabaseClient";

const accents={mint:"#6de6c2",rose:"#ffa4ba",gold:"#f5ce78",violet:"#c5acff",blue:"#89ceff"};
export function accentColor(key?:string){
  return key && Object.hasOwn(accents,key)?accents[key as keyof typeof accents]:"var(--tint)";
}
export function safeAvatar(src:unknown){
  return typeof src==="string"&&src.length<=24000&&/^data:image\/jpeg;base64,\/9j\/[a-z0-9+/]+=*$/i.test(src)?src:undefined;
}
type Look={avatar?:string;accent?:string};
export const Avatar=React.memo(function Avatar({look,name,size=36}:{look?:Look;name:string;size?:number}){
  const src=safeAvatar(look?.avatar);
  const [bad,fail]=useState("");
  return <span aria-hidden className="inline-grid shrink-0 place-items-center overflow-hidden rounded-full" style={{width:size,height:size,background:"#14212c",color:accentColor(look?.accent),border:"2px solid currentColor",fontSize:size*.37,fontWeight:650}}>
    {src&&src!==bad?
      // eslint-disable-next-line @next/next/no-img-element
      <img alt="" src={src} decoding="async" loading="lazy" onError={()=>fail(src)} className="w-full h-full object-cover"/>:
      (name.trim().split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]).join("").toUpperCase()||"S")}
  </span>
});

export function PortraitEditor({look,change,name}:{look:Look;change:(patch:Look)=>void;name:string}){
  const [picture,setPicture]=useState<HTMLImageElement>();
  const [message,setMessage]=useState("");
  const [crop,move]=useState([50,50,100]);
  const canvas=useRef<HTMLCanvasElement>(null);
  const ticket=useRef(0);
  useEffect(()=>{
    if(!picture)return;
    const c=canvas.current?.getContext("2d");
    const side=Math.min(picture.width,picture.height)*100/crop[2];
    c?.drawImage(picture,(picture.width-side)*crop[0]/100,(picture.height-side)*crop[1]/100,side,side,0,0,160,160);
  },[crop,picture]);
  async function pick(file:File){
    const seq=++ticket.current;
    setPicture(undefined);setMessage("Reading image…");
    let url="";
    try{
      if(!file.size||file.size>5242880)throw Error();
      const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
      const sig=String.fromCharCode(...bytes);
      if(!(file.type==="image/jpeg"&&sig.startsWith("\xff\xd8\xff")||file.type==="image/png"&&sig.startsWith("\x89PNG\r\n\x1a\n")||file.type==="image/webp"&&sig.startsWith("RIFF")&&sig.slice(8)==="WEBP"))throw Error();
      const image=new Image();
      image.src=url=URL.createObjectURL(file);
      await image.decode();
      if(image.width*image.height>25000000||!image.width||!image.height)throw Error();
      if(seq===ticket.current){move([50,50,100]);setPicture(image);setMessage("")}
    }catch{if(seq===ticket.current)setMessage("Choose a valid JPEG, PNG or WebP up to 5 MB and 25 megapixels.")}
    finally{if(url)URL.revokeObjectURL(url)}
  }
  function save(){
    for(const q of [.86,.72,.55,.36]){
      const avatar=safeAvatar(canvas.current?.toDataURL("image/jpeg",q));
      if(avatar){change({avatar});setPicture(undefined);setMessage("");return}
    }
    setMessage("Try a simpler image.");
  }
  return <div className="space-y-3 mb-4">
    <div className="flex gap-3 items-center flex-wrap">
      <Avatar look={look} name={name} size={64}/>
      <label className="cursor-pointer rounded-xl border border-white/20 px-3 py-3 focus-within:ring-2 text-sm">
        {look.avatar?"Change picture":"Upload picture"}
        <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void pick(file)}}/>
      </label>
      {look.avatar&&<button onClick={()=>{ticket.current++;change({avatar:""});setPicture(undefined);setMessage("")}}>Remove picture</button>}
    </div>
    <p className="text-xs text-neutral-400">JPEG, PNG or WebP · 5 MB max. Friends see your picture and accent.</p>
    <p role="status" className="text-sm">{message}</p>
    {picture&&<div className="space-y-2">
      <canvas className="mx-auto rounded-full" ref={canvas} width="160" height="160" aria-label="Profile picture preview"/>
      {["Horizontal","Vertical","Zoom"].map((label,i)=><label className="flex gap-2 text-sm" key={label}>{label}
        <input className="flex-1 min-w-0" type="range" min={i===2?100:0} max={i===2?300:100} value={crop[i]} onChange={e=>move(crop.map((v,j)=>j===i?Number(e.target.value):v))}/>
      </label>)}
      <button className="stack-good rounded-xl p-3" onClick={save}>Use picture</button>
      <button className="px-3 min-h-11" onClick={()=>setPicture(undefined)}>Cancel crop</button>
    </div>}
    <fieldset><legend className="text-sm">Profile accent</legend>
      <div className="flex flex-wrap">{["auto",...Object.keys(accents)].map(k=><button key={k} title={k} aria-label={k+" accent"} aria-pressed={(look.accent||"auto")===k} className="grid place-items-center w-11 h-11" onClick={()=>change({accent:k})}>
        <span className="rounded-full w-6 h-6 text-black font-bold" style={{background:accentColor(k)}}>{(look.accent||"auto")===k?"✓":""}</span>
      </button>)}</div>
    </fieldset>
  </div>
}

export function AccountMenu({look,name,go,logout}:{look:Look;name:string;go:(where:string)=>void;logout:()=>void}){
  const popup=useRef<HTMLDialogElement>(null);
  return <>
    <button className="inline-flex items-center gap-2" aria-label="Profile menu" aria-haspopup="dialog" onClick={()=>popup.current?.showModal()}><Avatar look={look} name={name}/><span className="hidden sm:inline">Profile</span>⌄</button>
    <dialog ref={popup} aria-label="Account menu" className="fixed ml-auto mr-4 mt-16 w-56 rounded-2xl bg-[#101b23] text-white border border-white/15 shadow-xl backdrop:bg-black/30" onClick={e=>{if(e.target===popup.current)popup.current.close()}}>
      <div className="p-2 grid text-sm">
        <div className="px-3 py-2 truncate font-semibold" style={{color:accentColor(look.accent)}}>{name}</div>
        {["My profile","Edit profile","Friends","Account","Settings","Log out","Close"].map(k=><button className="min-h-11 text-left px-3 rounded-lg hover:bg-white/10" key={k} onClick={()=>{popup.current?.close();if(k==="Log out")logout();else if(k!=="Close")go(k)}}>{k}</button>)}
      </div>
    </dialog>
  </>;
}

export function AccountIdentity({uid,email}:{uid:string;email:string}){
  const [notice,status]=useState("");
  const [username,setName]=useState<string|null>(null);
  const [busy,wait]=useState(false);
  useEffect(()=>{
    let live=true;
    void supabase.from("profiles").select("username").eq("id",uid).maybeSingle().then(({data})=>{if(live&&data)setName(data.username??"")});
    return ()=>{live=false};
  },[uid]);
  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const values=new FormData(event.currentTarget);
    wait(true);
    try{
      const {data:{user}}=await supabase.auth.getUser();
      if(!user||user.id!==uid)throw Error();
      if(values.has("email")){
        const {error}=await supabase.auth.updateUser({email:String(values.get("email")).trim()});
        status(error?"Unable to update email. Sign in again and retry.":"Check your email to confirm the change.");
      }else{
        const name=String(values.get("username")).trim().toLowerCase();
        if(!/^[a-z0-9_]{3,24}$/.test(name))throw Error();
        const {data,error}=await supabase.from("profiles").update({username:name}).eq("id",uid).or("username.is.null,username.eq.").select("username").single();
        if(error||!data)status("Username unavailable. Choose another or reload.");
        else{setName(data.username);status("Username saved. Sign in with your email.")}
      }
    }catch{status("Check your session and try again.")}
    finally{wait(false)}
  }
  return <div className="text-sm space-y-3">
    <div className="break-all">{email||"No email set"}</div>
    {!email&&<form onSubmit={submit}><input className="p-3 w-full rounded-xl bg-black" required name="email" type="email" aria-label="Email address"/><button disabled={busy} className="min-h-11">Verify email</button></form>}
    {username===""&&<details><summary className="cursor-pointer py-2">Choose a social username</summary><form onSubmit={submit}>
      <input required pattern="[a-zA-Z0-9_]{3,24}" name="username" aria-label="Username" placeholder="3–24 letters, numbers or _" className="p-3 w-full rounded-xl bg-black"/>
      <button className="min-h-11" disabled={busy}>Create username</button>
    </form></details>}
    <p role="status">{notice}</p>
  </div>
}
