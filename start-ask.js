/* start-ask.js — Ask a Question on the new hire forms (start.js). The button itself listens: they press it
   and ask out loud, Riley answers out loud, and both sets of words show beside the card, or between the two
   buttons where the screen is thinner. The call goes through Retell; the server starts it and passes the
   words along as they are said (api/_shared/askriley.js). */

const askTalk=(()=>{
const MIC='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>',BARS='<i class="rbar"><u></u><u></u><u></u><u></u></i>';
const rly=document.getElementById('rly'),cap=document.getElementById('rcap'),main=rly.closest('main');
/* the piece that carries the sound, loaded once the page is up */
const SOUND=[['eventemitter3@5.0.1/dist/eventemitter3.umd.min.js','EKPSn5YgH1WO3FSv595+ao25nCdyVqcObsCDGm5d/zWEEjX+5QTZPbDtUSZMTEgX'],['retell-client-js-sdk@3.0.5/dist/index.umd.js','40L2za7zJj6JuUi51OYhSGozmf+puNjEp/T+01GJOy4bRFsPWJ6ZiV5dOZrUnn1C']];
let sound=null;
function loadSound(){return sound||=SOUND.reduce((p,[u,sri])=>p.then(()=>new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://unpkg.com/'+u;s.integrity='sha384-'+sri;s.crossOrigin='anonymous';s.onload=()=>{if(window.EventEmitter3)window.eventemitter3=window.EventEmitter3;ok();};s.onerror=no;document.head.append(s);})),Promise.resolve()).catch(e=>{sound=null;throw e;});}

let on=null;   // the question being asked now
const face=(i,t)=>{rly.innerHTML=i+esc(say(t,code()));};
/* beside the card, or between the language button and this one */
function beside(){const thin=main.offsetWidth<981;cap.classList.toggle('mid',thin);cap.style.left=thin?lgw.offsetLeft+lgw.offsetWidth+8+'px':'';cap.style.right=thin?main.offsetWidth-rly.offsetLeft+8+'px':'';}
/* k: rq the question, ra the answer */
function put(k,t){let e=cap.querySelector('.'+k);if(!t){if(e)e.remove();}else{cap.hidden=false;if(!e){e=document.createElement('p');e.className=k;cap.append(e);}if(e.textContent!==t)e.textContent=t;}cap.classList.toggle('told',!!cap.querySelector('.ra'));beside();}
function idle(){rly.classList.remove('on');rly.style.width='';rly.removeAttribute('aria-pressed');face(MIC,'Ask a Question');rly.lang=code();rly.dir=box.dir;}
/* back to a button; the words stay until × unless they are not wanted */
function hush(keep){const c=on;on=null;if(c){clearInterval(c.watch);if(c.line)c.line.stopCall();}idle();if(!keep){cap.hidden=true;main.classList.remove('asking');}else if(!cap.hidden)beside();}
function sorry(t){hush(1);put('rq','');put('ra',say(t,code()));}

async function ask(){
  hush();const me=on={began:Date.now(),seen:'',answer:'',told:0,loud:0,line:null},live=()=>on===me;
  cap.innerHTML='<button type="button" class="ats-x" aria-label="'+esc(say('Remove',code()))+'">'+XX+'</button>';cap.classList.remove('told');cap.lang=code();cap.dir=box.dir;
  cap.querySelector('button').onclick=()=>{hush();rly.focus();};
  const wide=rly.getBoundingClientRect().width,small=innerWidth<=560;main.classList.add('asking');rly.classList.add('on');rly.setAttribute('aria-pressed',true);if(!small)rly.style.width=wide+'px';
  let c;try{[c]=await Promise.all([send({action:'ask',page:at,lang:code()}),loadSound()]);}catch(e){if(live())sorry('Questions can’t be answered here right now.');return;}
  if(!live())return;
  const line=me.line=new window.retellClientJsSdk.RetellWebClient();
  const start=()=>{if(!live()||me.live)return;me.live=Date.now();face(BARS,'Listening');if(small)put('rq',say('Listening',code()));words(me,c);};
  /* Listening shows once the sound really gets through, a moment after the call begins */
  line.on('call_started',()=>{const pc=line.transport&&line.transport.pc,go=()=>/connected|completed/.test(pc.iceConnectionState)&&start();if(!pc)return start();go();pc.addEventListener('iceconnectionstatechange',go);});
  /* how loud Riley is, so the button knows when the answer has been said */
  line.on('audio',a=>{let t=0;for(const x of a)t+=x*x;if(Math.sqrt(t/a.length)>.008){me.loud=Date.now();if(me.told)me.heard=1;}});
  line.on('call_ended',()=>{if(live()){me.line=null;me.answer?hush(1):me.seen?sorry('The question didn’t go through. Please try again.'):hush();}});
  line.on('error',async()=>{if(!live())return;me.line=null;const p=await navigator.permissions?.query({name:'microphone'}).catch(()=>null);if(live())sorry(!navigator.mediaDevices||p&&p.state!=='granted'?'The microphone is turned off for this page.':'The question didn’t go through. Please try again.');});
  me.watch=setInterval(()=>{const now=Date.now();if(!live())return;if(!me.live){if(now-me.began>25000)sorry('The question didn’t go through. Please try again.');return;}
    /* nothing was asked */
    if(!me.seen&&now-me.live>15000)return hush();
    if(!me.told||document.hidden)return;
    const said=me.heard?now-me.loud>1800:now-me.told>4000+me.answer.split(/\s+/).length*450;
    if(said)hush(1);},200);
  line.startCall({callId:c.call,accessToken:c.token,iceServers:c.ice,transport:c.transport,emitRawAudioSamples:true}).catch(()=>{});}

/* the words, as they are said. Each request waits on the server until there are more of them */
async function words(me,c){let bad=0;while(on===me){
  let w;try{w=await send({action:'words',call:c.call,pass:c.pass,seen:me.seen});bad=0;}catch(e){if(++bad>3)return;await new Promise(r=>setTimeout(r,500));continue;}
  if(on!==me)return;if(!w.asked&&!w.answer){if(w.over)return;continue;}me.seen=w.at;
  if(w.asked)put('rq',w.asked);
  if(w.answer!==me.answer){me.answer=w.answer;put('ra',w.answer);
    if(!w.answer){me.told=0;me.heard=0;face(BARS,'Listening');}else if(!me.told){me.told=Date.now();if(Date.now()-me.loud<1000)me.heard=1;face(BARS,'Answering');}}
  if(w.over)return;}}

rly.onclick=()=>{if(!V)return;on?hush(!!on.answer):ask();};
addEventListener('resize',()=>{if(!cap.hidden)beside();});
addEventListener('pagehide',()=>hush());
/* the language button is as wide as this one */
new ResizeObserver(()=>{if(rly.offsetWidth)lgb.style.width=innerWidth<=560&&main.classList.contains('asking')?'':rly.getBoundingClientRect().width+'px';}).observe(rly,{box:'border-box'});
/* called as each page is drawn (start.js): a new language starts over */
let tongue='';
return function askTalk(){if(!C||!C.ask){rly.hidden=true;return;}rly.hidden=false;if(tongue===code())return;tongue=code();hush();loadSound().catch(()=>{});}
})();
