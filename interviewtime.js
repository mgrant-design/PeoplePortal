/* interviewtime.js — the page a screening email opens, where an applicant chooses their interview
   time (api/interviewtime). Plain JS, like offersign.js: they have no account and no sign-in. */
(function(){
const q=new URLSearchParams(location.search),who={id:q.get('id')||'',token:q.get('token')||''};
const WEEKS=4,PAGES=2,NOON=720;
/* DAYS: the open times of each day; HALVES: every time offered on any day, before and after noon,
   so each day's planner has the same lines and a taken time shows as taken */
let DAYS={},HALVES=[],START='',COLS=5,MINUTES=30;
const at=k=>new Date(k+'T12:00:00Z'),say=(k,o)=>at(k).toLocaleDateString('en-US',{timeZone:'UTC',...o}),$=i=>document.getElementById(i);
const mins=t=>+t.slice(0,2)*60+ +t.slice(3),clock=n=>((Math.floor(n/60)+11)%12+1)+':'+String(n%60).padStart(2,'0')+(n<NOON?' AM':' PM');
const span=t=>{const a=clock(mins(t)),b=clock(mins(t)+MINUTES);return (a.slice(-2)===b.slice(-2)?a.slice(0,-3):a)+' – '+b;};
const st={page:0,open:'',time:'',x:0,y:0,booked:null,done:false,emailed:false,busy:false,error:''};
const days=p=>{const out=[];for(let i=0;i<WEEKS*7;i++){const d=at(START);d.setUTCDate(d.getUTCDate()+p*WEEKS*7+i);if(i%7<COLS)out.push(d.toISOString().slice(0,10));}return out;};
const nth=n=>n>10&&n<14?'th':['th','st','nd','rd'][n%10]||'th';
const full=k=>say(k,{weekday:'long',month:'long',day:'numeric'});
const title=l=>{const a=say(l[0],{month:'long'}),z=l[l.length-1],b=say(z,{month:'long'});return (a===b?a:a+' – '+b)+' '+say(z,{year:'numeric'});};
const svg=d=>'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="'+d+'"/></svg>';
const lines=k=>HALVES.map(h=>'<div class="half" style="--n:'+h.length+'">'+h.map(m=>{const t=String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0'),y=(DAYS[k]||[]).includes(t);return '<div class="ln'+(y?'':' no')+'">'+(y?'<button type="button" data-t="'+t+'" aria-label="'+span(t)+'" aria-pressed="'+(t===st.time)+'">'+clock(m)+'</button>':clock(m))+'</div>';}).join('')+'</div>').join('');
const foot=()=>st.error?'<p class="bad" role="alert">'+st.error+'</p>':st.time?'<b>'+span(st.time)+'</b><button type="button" class="go" id="go" aria-busy="'+st.busy+'">Confirm</button>':'<span>Choose a time</span>';
const planner=k=>'<div class="veil" id="veil" style="--x:'+st.x+'px;--y:'+st.y+'px"><div class="pop" role="dialog" aria-modal="true" aria-label="'+full(k)+'"><div class="pt"><span></span><b>'+full(k)+'</b><button type="button" class="ex" id="ex" aria-label="Back to the calendar">'+svg('M3.5 3.5l9 9M12.5 3.5l-9 9')+'</button></div><div class="pl" id="pl">'+lines(k)+'</div><div class="pf" id="pf">'+foot()+'</div></div></div>';
const top=()=>'<div class="card"><header><div class="logo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 2.2c-2.2 0-3.7 1.7-3.7 4 0 1.4.4 2.6.6 4 .3 1.9.2 4 .9 6.2.3 1 .8 1.9 1.6 1.9 1 0 1.1-1.2 1.3-2.4.2-1.1.4-2.3 1.3-2.3s1.1 1.2 1.3 2.3c.2 1.2.3 2.4 1.3 2.4.8 0 1.3-.9 1.6-1.9.7-2.2.6-4.3.9-6.2.2-1.4.6-2.6.6-4 0-2.3-1.5-4-3.7-4-1 0-1.8.4-2 .4s-1-.4-2-.4Z"/></svg>PURE DENTAL</div><h1>'+(st.done?'Your Interview Is Booked':'Your Interview with Pure Dental')+'</h1><p>'+MINUTES+' minutes on Google Meet · Eastern Time</p></header>';
const hold=(text)=>{$('pg').innerHTML=top()+'<div class="hold">'+text+'</div></div>';};
function draw(){
  const head=top();
  if(st.done){$('pg').innerHTML=head+'<div class="done"><svg viewBox="0 0 58 58" aria-hidden="true"><circle cx="29" cy="29" r="29" fill="#2e7bb0"/><path d="M18 30l8 8 15-17" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg><b>'+full(st.booked.k)+'</b><strong>'+span(st.booked.t)+' Eastern</strong>'+(st.emailed?'<p>A confirmation with your Google Meet link is on its way to your email.</p>':'<p></p>')+'<button type="button" class="go alt" id="change">Change Time</button></div></div>';return;}
  const l=days(st.page);let last='';
  $('pg').innerHTML=head+'<div class="mo"><button type="button" data-p="-1"'+(st.page?'':' disabled')+' aria-label="Earlier">'+svg('M10 3L5 8l5 5')+'</button><b>'+title(l)+'</b><button type="button" data-p="1"'+(st.page<PAGES-1?'':' disabled')+' aria-label="Later">'+svg('M6 3l5 5-5 5')+'</button></div><div class="say"><b id="say">Choose a day, then a time</b></div><div class="wk">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].slice(0,COLS).map(w=>'<span>'+w+'</span>').join('')+'</div><div class="g">'
    +l.map(k=>{const o=DAYS[k]||[],n=o.length,m=say(k,{month:'short'}),first=m!==last;last=m;const c='d'+(n?'':' no')+(st.booked&&st.booked.k===k?' on':''),num=(first?'<small>'+m+'</small>':'')+'<b>'+(+k.slice(8))+'<sup>'+nth(+k.slice(8))+'</sup></b>';
      return n?'<button type="button" class="'+c+'" data-d="'+k+'" aria-label="'+full(k)+', '+n+' open times">'+num+'<em>'+n+'<i> Available</i></em></button>':'<div class="'+c+'">'+num+'</div>';}).join('')
    +'</div></div>'+(st.open?planner(st.open):'');
}
const shut=()=>{const k=st.open;st.open='';st.time='';st.error='';draw();const b=document.querySelector('[data-d="'+k+'"]');if(b)b.focus({preventScroll:true,focusVisible:false});};
/* the underline draws itself once, when the page loads */
$('pg').addEventListener('click',()=>$('pg').classList.remove('first'),true);
$('pg').onclick=e=>{if(e.target.id==='veil')return shut();const b=e.target.closest('button');if(!b)return;const d=b.dataset;
  if(d.p)st.page=Math.max(0,Math.min(PAGES-1,st.page+ +d.p));
  else if(d.d){const r=b.getBoundingClientRect(),c=$('pg').getBoundingClientRect();st.x=Math.round(r.left+r.width/2-c.left-c.width/2);st.y=Math.round(r.top+r.height/2-c.top-c.height/2);st.open=d.d;st.time=st.booked&&st.booked.k===d.d?st.booked.t:'';}
  else if(d.t){if(st.busy)return;st.error='';st.time=st.time===d.t?'':d.t;for(const x of document.querySelectorAll('[data-t]'))x.setAttribute('aria-pressed',x.dataset.t===st.time);$('pf').innerHTML=foot();return;}
  else if(b.id==='ex')return shut();
  else if(b.id==='go')return book();
  else if(b.id==='change'){st.done=false;}else return;
  draw();};
addEventListener('keydown',e=>{if(e.key==='Escape'&&st.open)shut();});

function take(v){
  DAYS=v.days||{};MINUTES=v.minutes||30;
  if(v.booked){st.booked={k:v.booked.day,t:v.booked.time};const l=DAYS[st.booked.k]=DAYS[st.booked.k]||[];if(!l.includes(st.booked.t)){l.push(st.booked.t);l.sort();}}
  const all=[...new Set(Object.values(DAYS).flat().map(mins))].sort((a,b)=>a-b);
  HALVES=[all.filter(m=>m<NOON),all.filter(m=>m>=NOON)].filter(h=>h.length);
  const day=k=>(at(k).getUTCDay()+6)%7,from=at(v.today);
  COLS=Object.keys(DAYS).some(k=>day(k)>4)?7:5;$('pg').classList.toggle('wide',COLS===7);$('pg').style.setProperty('--c',COLS);
  from.setUTCDate(from.getUTCDate()+(day(v.today)<COLS?0:7)-day(v.today));START=from.toISOString().slice(0,10);
}
async function ask(method,body){
  const r=await fetch('/api/interviewtime'+(method==='GET'?'?'+new URLSearchParams(who):''),{method,headers:{'Content-Type':'application/json'},body:body&&JSON.stringify({...who,...body})});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw Object.assign(new Error(d.error||'Something went wrong. Please try again.'),{view:d.days?d:null});
  return d;
}
async function book(){
  if(st.busy)return;
  const k=st.open,t=st.time,show=()=>{st.open='';st.time='';st.done=true;draw();};
  if(st.booked&&st.booked.k===k&&st.booked.t===t)return show();
  st.busy=true;$('go').setAttribute('aria-busy','true');
  try{const d=await ask('POST',{day:k,time:t});st.busy=false;st.booked={k,t};MINUTES=d.minutes;st.emailed=d.emailed;show();}
  catch(e){st.busy=false;st.error=e.message;if(e.view){take(e.view);st.time='';}if(st.open){$('pl').innerHTML=lines(k);$('pf').innerHTML=foot();}}
}
hold('');
ask('GET').then(v=>{
  if(v.embed){$('pg').innerHTML=top()+'<iframe title="Choose a time"></iframe></div>';document.querySelector('iframe').src=v.embed;return;}
  take(v);
  if(!Object.keys(DAYS).length)return hold('There are no open times right now. Please reply to the email this link came in.');
  if(st.booked)st.done=true;
  draw();
}).catch(e=>hold(e.message));
})();
