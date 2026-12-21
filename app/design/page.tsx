import {notFound} from "next/navigation";
import Sample from "./Sample";
export default function Page(){
  if(process.env.VERCEL_ENV !== "preview") notFound();
  return <Sample/>;
}
