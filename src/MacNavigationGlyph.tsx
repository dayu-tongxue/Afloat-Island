import type {ReactNode} from "react";

const icons:Record<string,[string,ReactNode]>={
 todo:["#007477",<path fill="currentColor" stroke="none" fillRule="evenodd"
   d="M7.4 2.5h9.2a4.9 4.9 0 0 1 4.9 4.9v9.2a4.9 4.9 0 0 1-4.9 4.9H7.4a4.9 4.9 0 0 1-4.9-4.9V7.4a4.9 4.9 0 0 1 4.9-4.9Zm1.38 8.84a1.08 1.08 0 0 0-1.56 1.49l2.56 2.67a1.08 1.08 0 0 0 1.57-.01l5.38-5.72a1.08 1.08 0 0 0-1.57-1.48l-4.6 4.89z"/>],
 music:["#7043aa",<><path d="M8.4 17V6.7L20 4v10.3" strokeWidth="1.9"/><path fill="currentColor" stroke="none" d="M7.5 5.8 21 2.8v3.8L7.5 9.5z"/><ellipse fill="currentColor" stroke="none" cx="5.6" cy="17.7" rx="3.8" ry="2.9"/><ellipse fill="currentColor" stroke="none" cx="17.1" cy="15" rx="3.9" ry="2.9"/></>],
 timer:["#a33c68",<><circle cx="12" cy="14" r="7.7" strokeWidth="1.9"/><rect x="9.2" y="1.7" width="5.6" height="2.2" rx="1.1" fill="currentColor" stroke="none"/><path d="M12 4v2.2m5.7 1.7 1.5-1.6M12 10v4l2.4-1.4" strokeWidth="1.65"/></>],
 translation:["#a45127",<><rect x="9" y="9" width="13" height="13" rx="3"/><rect x="2" y="2" width="13" height="13" rx="3" fill="currentColor"/><path stroke="var(--nav-cutout)" d="M5 6h7M8.5 4.5V6M6 7c1 2 3 4 5 5m0-5c-1 2-2.5 4-5 5"/><path d="m14 19 2-5 2 5m-3.3-1.5h2.6"/></>],
 agent:["#007466",<path fill="currentColor" stroke="none" fillRule="evenodd"
   d="M8.6 2.8h6.8a7.6 7.6 0 0 1 0 15.2H8.3l-3.9 2.6a.85.85 0 0 1-1.29-.87l.67-3.12A7.6 7.6 0 0 1 8.6 2.8Zm3.89 3.78a.52.52 0 0 0-.98 0c-.8 2.23-1.1 2.53-3.33 3.33a.52.52 0 0 0 0 .98c2.23.8 2.53 1.1 3.33 3.33a.52.52 0 0 0 .98 0c.8-2.23 1.1-2.53 3.33-3.33a.52.52 0 0 0 0-.98c-2.23-.8-2.53-1.1-3.33-3.33Z"/>],
 shelf:["#007466",<>
   <path fill="currentColor" stroke="none" opacity=".55"
     d="M7.5 2h6.4v3.6a1.8 1.8 0 0 0 1.8 1.8h3v5.5H6V3.5A1.5 1.5 0 0 1 7.5 2Zm7.6 0 3.6 4.2h-3a.6.6 0 0 1-.6-.6Z"/>
   <path fill="currentColor" stroke="none" fillRule="evenodd"
     d="M4.7 9.7v4.4H20V9.7l2.6 3.6c.3.4.4.8.4 1.3v3.9a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3v-3.9c0-.5.1-.9.4-1.3Zm3.4 7.4a.9.9 0 0 0 0 1.8h7.8a.9.9 0 0 0 0-1.8Z"/>
 </>],
 clipboard:["#2e724d",<><path d="M8 6H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-2"/><path d="M8 8V5h2a2 2 0 1 1 4 0h2v3zM8 12h8m-8 4h6"/></>],
 "plugin:island.pomodoro":["#ad4037",<><path fill="currentColor" stroke="none" opacity=".7" d="M3 10c2.1-3.3 5.7-3.3 9-1.8 3.3-1.5 6.9-1.5 9 1.8 3.8 6-1.1 11.8-9 11.8S-.8 16 3 10z"/><path fill="currentColor" stroke="none" d="M11 6.7C10.5 4.6 11.7 2.2 13 2c1.3-.2 1.1 1.4.4 2.3-.4.6-.6 1.2-.6 2 1.5-1.1 4.6-1.5 5.6-.4 1.1 1.2-1.5 2.3-3.4 2.3.9.7 1.5 1.6.6 2.1-1 .5-2.8-.8-3.6-1.6-.8.8-2.6 2.1-3.6 1.6-.9-.5-.3-1.4.6-2.1-2.1 0-4.6-1.1-3.5-2.3.9-1 3.8-.5 5.5.8z"/></>],
 "plugin:island.messages":["#8b58bf",<><path fill="currentColor" d="M12 2a2 2 0 0 1 2 2c4 1 5 4 5 8v2l2 3H3l2-3v-2c0-4 1-7 5-8a2 2 0 0 1 2-2Z"/><path d="M10 20a2 2 0 0 0 4 0" opacity=".7"/></>],
 "plugin:island.mail":["#22659b",<><rect x="2" y="5" width="20" height="14" rx="3" fill="currentColor"/><path stroke="var(--nav-cutout)" d="m4 8 8 5 8-5"/></>],
 "plugin:island.phone-transfer":["#16636b",<path d="M15 6V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-1m-5-6h11m-3-3 3 3-3 3"/>],
 "plugin:afloat-tools.link-collector":["#16636b",<path d="m10 14 4-4m-6 6-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2 6a3 3 0 0 0 4 0l4-4a3 3 0 0 0-4-4l-1 1"/>],
 "plugin:island.quick-notes":["#16636b",<><rect x="2" y="2" width="20" height="20" rx="5" fill="currentColor" opacity=".32"/><path d="M6 7h11M6 11h7m-7 4h4"/><path fill="currentColor" d="m13 19 1-4 5-5 3 3-5 5z"/></>],
};
export function macNavigationGlyph(id:string){
 const entry=Object.hasOwn(icons,id)?icons[id]:undefined;
 if(!entry)return null;
 return <svg className="macNavGlyph" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{"--nav-module-ink":entry[0]} as React.CSSProperties}>{entry[1]}</svg>;
}
