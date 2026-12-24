export type RecapPoint = {title:string;date:string;type:string;rating?:number;tags?:string[];minutes?:number;missing?:boolean;estimated?:boolean;favorite?:boolean};
export const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
export function annualRecap(points:RecapPoint[],year:string) {
  const bins=MONTHS.map(()=>[] as RecapPoint[]);
  for(const p of points) {
    if (!/^\d{4}-(0[1-9]|1[0-2])(?:-|$)/.test(p.date) || !p.date.startsWith(year+"-")) continue;
    bins[Number(p.date.slice(5,7))-1].push(p);
  }
  const rows=bins.flat();
  const rated=rows.filter(p=>typeof p.rating==="number" && Number.isFinite(p.rating) && p.rating>=0 && p.rating<=10);
  const types=new Map<string,number>(), tags=new Map<string,number>();
  for(const p of rows) {
    types.set(p.type,(types.get(p.type)??0)+1);
    for(const tag of new Set((p.tags??[]).map(t=>t.trim()).filter(Boolean))) tags.set(tag,(tags.get(tag)??0)+1);
  }
  const ranked=(m:Map<string,number>)=>Array.from(m,([label,count])=>({label,count})).sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label));
  return {bins,rows,total:rows.length,rated:rated.length,average:rated.length?rated.reduce((a,p)=>a+(p.rating??0),0)/rated.length:null,
    minutes:rows.reduce((a,p)=>a+(Number.isFinite(p.minutes)&&p.minutes!>0?p.minutes!:0),0),
    types:ranked(types),tags:ranked(tags),favorites:rows.filter(p=>p.favorite),
    topRated:rated.slice().sort((a,b)=>(b.rating??0)-(a.rating??0)||a.title.localeCompare(b.title)).slice(0,10),
    bestMonth:bins.reduce((best,bin,i)=>bin.length>(bins[best]?.length??0)?i:best,-1)};
}
