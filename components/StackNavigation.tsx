"use client";
import Link from "next/link";
import React from "react";

const paths:Record<string,string> = {
  all:"M3 5h4v14H3z M10 5h4v14h-4z M17 6l3-1 3 13-3 1z",
  add:"M12 5v14M5 12h14",
  stats:"M4 20V11h3v9z M11 20V4h3v16z M18 20v-7h3v7z",
  discover:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M16 8l-2.5 5.5L8 16l2.5-5.5z",
  friends:"M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M2 20a7 6 0 0 1 14 0 M17 5a3 3 0 0 1 0 6 M18 14q4 1 4 6",
  feed:"M2 12h5l3-9 4 18 3-9h5",
  feedback:"M3 4h18v13H9l-6 4z M7 9h10M7 12h6",
  settings:"M3 6h5m4 0h9M3 18h10m4 0h4M3 12h12m4 0h2M8 4h4v4H8zM15 10h4v4h-4zM13 16h4v4h-4z"
};
type Entry={key:string;label:string;href:string};
function Icon({name}:{name:string}) {
  return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>
}
export function StackNavigation({view,main,actions,counts,mobile=false}:{view:string;main:Entry[];actions:Entry[];counts:Record<string,number>;mobile?:boolean}) {
  const library=main.some(n=>n.key===view);
  const social=["friends","feed","settings","feedback"].includes(view);
  const pages=[{key:"all",label:"Library",href:"/"},...actions];
  const draw=(n:Entry)=><Link key={n.key} href={n.href} data-page={n.key} aria-current={(n.key==="all"?library:n.label==="Profile"&&mobile?social:view===n.key)?"page":undefined}>
    <Icon name={n.key}/><span>{n.label}</span>
  </Link>;
  const primary=["all","discover","add","stats","friends"].map(k=>{
    const n=pages.find(p=>p.key===k)!;
    return draw(k==="friends"?{...n,label:"Profile"}:n);
  });
  if(mobile) return <nav className="ui-dock" aria-label="Mobile Stack navigation">
    {primary}
  </nav>;
  return <>
    <nav className="ui-nav" aria-label="Stack navigation">
      {["all","discover","stats","friends","feed","feedback","settings","add"].map(k=>{const n=pages.find(p=>p.key===k)!;return draw(k==="friends"?{...n,label:"Profile"}:n)})}
    </nav>
    {social && <nav className="ui-status profile-links" aria-label="Profile pages">
      {["friends","feed","settings","feedback"].map(k=>draw(pages.find(n=>n.key===k)!))}
    </nav>}
    {library && <nav className="ui-status" aria-label="Library status">
      {main.map(n=><Link key={n.key} href={n.href} aria-current={view===n.key?"page":undefined}>{n.label} <span>{counts[n.key]??0}</span></Link>)}
    </nav>}
  </>;
}

export function StackMark(){
  return <svg className="ui-mark" aria-hidden="true" viewBox="0 0 40 40" width="38" height="38" fill="currentColor">
    <path d="M2 12 20 3l18 9-18 9z"/><path opacity=".72" d="m2 19 4-2 14 7 14-7 4 2-18 9z"/><path opacity=".45" d="m2 26 4-2 14 7 14-7 4 2-18 9z"/>
  </svg>
}
