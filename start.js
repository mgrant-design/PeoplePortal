/* start.js — the new hire forms, opened from the link in the welcome email (api/start). Plain JS, like
   offersign.js: a new hire has no account and no sign-in yet.
   start-rules.js has the questions, start-words.js the languages, start-forms.js and start-tax.js what
   the Read buttons open, start-scan.js the license reader, start-paper.js the forms to print,
   start-ask.js Ask a Question. Every page of answers is saved as they leave it, so the same link opens where
   they left off. What is typed on the open page is in D until then; nothing is kept in the browser. */
const R=window.PD_START_RULES,TOKEN=new URLSearchParams(location.search).get('t')||'';
let C=null,V=null,DAY={},EMAILED=false,MET=false,LOC='en-US';
/* where they are: the page, whether it was opened from the last page to fix something, and what they typed on it */
let at='hello',ret='',review=false,fixing=false,D={},drawing=null,wide=null,problem='',shot=null,took=false;

/* ---- pictures ---- */
const ic=(d,w)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(w||1.7)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';
const TICK='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 10.5 3.6 3.6 7.4-8"/></svg>',XX='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg>';
const IDC=ic('<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.6" cy="10.6" r="1.9"/><path d="M5.8 15.6c.5-1.5 1.5-2.2 2.8-2.2s2.3.7 2.8 2.2M14.5 10h3.5M14.5 14h3.5"/>'),HEART=ic('<path d="M12 19.5S4 14.8 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3c0 5.5-8 10.2-8 10.2Z"/><path d="M7.5 11.8h2.3l1.4-2.3 1.8 4 1.2-1.7h2.3"/>'),CAL=ic('<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>'),PIN=ic('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.4"/>'),CAR=ic('<path d="M4 16.5v-4l2-5.5a1.5 1.5 0 0 1 1.4-1h9.2a1.5 1.5 0 0 1 1.4 1l2 5.5v4ZM4 12.5h16M6 16.5v2M18 16.5v2"/>'),WHO=ic('<circle cx="12" cy="8.5" r="3.6"/><path d="M5 19.5c.8-3.6 3.5-5.4 7-5.4s6.2 1.8 7 5.4"/>'),GLOBE=ic('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17"/>');
const BANK=ic('<path d="M3.5 9.5 12 4.5l8.5 5ZM6 12.5v4M10 12.5v4M14 12.5v4M18 12.5v4M4 19.5h16"/>');
/* the back of a license, with the barcode the reader looks for */
const CARD='<svg viewBox="0 0 96 60" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="1.5" y="1.5" width="93" height="57" rx="7"/><path d="M2 13h92" stroke-width="8" opacity=".3"/><path d="M12 27v18M15.500 27v18M20 27v18M23 27v18M28 27v18M31 27v18M36.500 27v18M40 27v18M43 27v18M48.500 27v18M52 27v18M56 27v18M61 27v18M64 27v18M69 27v18M72.500 27v18M77 27v18M80 27v18M84 27v18"/></svg>';
const EYE='<button type="button" class="eye" tabindex="-1" aria-label="Show">'+ic('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',1.8)+'</button>';

const box=document.getElementById('box'),lgw=document.getElementById('lgw'),lgb=lgw.querySelector('.glb'),$=s=>box.querySelector(s);
const code=()=>V.lang||'en',all=()=>({...V,...D}),qs=()=>R.questions(V,C),gaps=()=>R.missing(V,C),unsigned=()=>R.unsigned(V,C),okd=q=>R.answered(V,C,q);
const date=(s,o)=>new Date(s+'T12:00').toLocaleDateString(LOC,o||{weekday:'long',month:'long',day:'numeric'});
const paint=e=>{sayAll(e,code());return e;};

/* ---- saving ---- */
async function send(body){
  const r=await fetch('/api/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({t:TOKEN,...body}),keepalive:JSON.stringify(body).length<50000});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(j.error||'That didn’t save. Please try again.'),{status:r.status});return j;}
/* pages are saved in order, behind the scenes. One that can't be saved is opened again, with what went wrong */
let line=Promise.resolve(),waiting=0;
function save(body,back){waiting++;
  const job=line.then(()=>send(body)).then(j=>{waiting--;if(!waiting)take(j);return j;},e=>{waiting--;problem=e.message;if(back){const typed=body.values||{};D={...typed};delete V.ok[back];go(back,{keep:1});}else show();throw e;});
  line=job.catch(()=>{});return job;}
const take=j=>{C=j.c;V=j.v;DAY=j.day;EMAILED=!!j.emailed;MET=!!j.meet;V.ok??={};V.skip??={};V.signed??={};};

/* ---- a Social Security number shows as dots, and as itself only while the eye is held ---- */
const dash=d=>d.slice(0,3)+(d.length>3?'-'+d.slice(3,5):'')+(d.length>5?'-'+d.slice(5):''),dots=x=>String(x||'').replace(/\d/g,'•');
function ssn(t){const old=String(D.ssn||'').replace(/\D/g,''),count=x=>x.replace(/[^\d•]/g,'').length;let i=0;
  const pre=[...t.value.slice(0,t.selectionEnd)].map(x=>x==='•'?old[i++]||'':/\d/.test(x)?x:'').join(''),tail=count(t.value.slice(t.selectionEnd)),d=(pre+(tail&&old?old.slice(-tail):'')).slice(0,9),n=Math.min(pre.length,9),p=n+(n>3?1:0)+(n>5?1:0);
  D.ssn=dash(d);t.value=t.dataset.on?dash(d):dots(dash(d));t.setSelectionRange(p,p);}
/* a number saved earlier shows only its end; typing replaces it */
const ssnBox=()=>D.ssn!=null?dots(D.ssn):endOf(V);
function eyes(el){el.querySelectorAll('.eye').forEach(b=>{const t=b.previousElementSibling,on=y=>{if(D.ssn==null)return;if(y)t.dataset.on=1;else delete t.dataset.on;b.classList.toggle('on',!!y);t.value=y?D.ssn:dots(D.ssn);};
  b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);on(1);});['pointerup','pointercancel','lostpointercapture','blur','keyup'].forEach(k=>b.addEventListener(k,()=>on(0)));
  b.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();on(1);}});b.addEventListener('contextmenu',e=>e.preventDefault());});}

/* ---- the signature ----
   With a mouse or a keyboard, one press signs with their name. On a touchscreen they draw it. */
const reach=t=>{const c=document.createElement('canvas').getContext('2d');c.font='40px Signed';return c.measureText(t);};
const drawn=g=>{if(g.t){const w=Math.ceil(reach(g.t).width*1.1)+12;return '<svg class="ink sn" width="'+w+'" height="44" viewBox="0 0 '+w+' 44" role="img" aria-label="Signature"><text x="3" y="44" font-family="Signed" font-size="44" fill="currentColor">'+esc(g.t)+'</text></svg>';}
  return '<svg class="ink" preserveAspectRatio="xMinYMax" style="margin-bottom:-'+Math.round(Math.max(0,Math.min(g.b[3]*.4,g.b[1]+g.b[3]-157))*38/g.b[3])+'px" viewBox="'+g.b.join(' ')+'" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Signature"><path d="'+g.d+'"/></svg>';};
const sigbox=x=>'<div class="sg'+(x?' y':'')+'">'+(x?'<button type="button" class="ss" aria-label="Remove Signature" data-unsign>'+drawn(x)+'</button>':'<button type="button" class="btn ats-sm btn-primary" data-put>Sign</button>'+(drawing?'<button type="button" class="btn ats-sm btn-ghost" data-redraw>Redraw</button>':''))+'</div>';
function pad(el,done){el.innerHTML='<div class="rd"><h3 data-own>'+esc(R.fullName(V))+'</h3><div class="pad"><svg fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path/></svg><i></i></div><div><button type="button" class="btn ats-sm btn-ghost" data-b>Back</button><button type="button" class="btn ats-sm btn-ghost" data-c>Clear</button><button type="button" class="btn ats-sm btn-primary" data-s>Save</button></div></div>';paint(el);
  const p=el.querySelector('.pad'),path=p.querySelector('path');let lines=[],now=null;
  const spot=e=>{const q=p.getBoundingClientRect();return [Math.round((e.clientX-q.left)*10)/10,Math.round((e.clientY-q.top)*10)/10];};
  const d=()=>lines.map(l=>l.length<3?'M'+l[0]+'L'+(l[1]||[l[0][0]+.1,l[0][1]]):'M'+l[0]+l.slice(1,-1).map((q,i)=>'Q'+q+' '+[(q[0]+l[i+2][0])/2,(q[1]+l[i+2][1])/2].map(z=>Math.round(z*10)/10)).join('')+'L'+l[l.length-1]).join('');
  p.onpointerdown=e=>{e.preventDefault();p.setPointerCapture(e.pointerId);lines.push(now=[spot(e)]);path.setAttribute('d',d());};
  p.onpointermove=e=>{if(!now)return;for(const c of (e.getCoalescedEvents?.()||[]).concat(e)){const q=spot(c),l=now[now.length-1];if(Math.hypot(q[0]-l[0],q[1]-l[1])>1.5)now.push(q);}path.setAttribute('d',d());};
  p.onpointerup=p.onpointercancel=()=>{now=null;};
  el.querySelector('[data-b]').onclick=()=>done(null);el.querySelector('[data-c]').onclick=()=>{lines=[];path.setAttribute('d','');};
  el.querySelector('[data-s]').onclick=()=>{const l=lines.flat(),len=lines.reduce((t,l)=>t+l.slice(1).reduce((a,q,i)=>a+Math.hypot(q[0]-l[i][0],q[1]-l[i][1]),0),0);
    if(len<80){p.classList.remove('no');void p.offsetWidth;p.classList.add('no');return;}
    const xs=l.map(q=>q[0]),ys=l.map(q=>q[1]),x=Math.min(...xs)-4,y=Math.min(...ys)-4;done({d:d(),b:[x,y,Math.max(...xs)-x+4,Math.max(...ys)-y+4].map(z=>Math.round(z))});};}
async function sign(g){
  flush();await line;const u=unsigned().map(f=>f[0]);V.sign=g;u.forEach(k=>V.signed[k]=Date.now());show();
  try{const r=await save({action:'sign',sign:g});show();if(r&&r.payroll)send({action:'payroll'}).catch(()=>{});}catch(e){u.forEach(k=>delete V.signed[k]);show();}}

/* ---- the boxes ---- */
/* what the browser may fill in for them; the emergency contact is someone else, so not those */
const FILL={first:'given-name',middle:'additional-name',last:'family-name',dob:'bday',street:'address-line1',apt:'address-line2',city:'address-level2',state:'address-level1',zip:'postal-code',cell:'tel',mail:'email'};
const sizes=v=>'<div class="uzp" hidden><table class="usz">'+[['Women','Women’s '],['Men','Men’s ']].map(w=>'<tr><th>'+w[0]+'</th>'+['XS','S','M','L','XL','2XL','3XL'].map(z=>'<td><button type="button" data-us="'+w[1]+z+'" aria-pressed="'+(v.size===w[1]+z)+'">'+z+'</button></td>').join('')+'</tr>').join('')+'</table></div>';
function field(f){const v=all(),x=v[f[0]]||'',w=' class="ats-fld" name="'+f[0]+'"',span=' style="grid-column:span '+f[2]*2+'"',fill=' autocomplete="'+(FILL[f[0]]||'off')+'"';
  if(f[3]==='file')return '<label'+span+'><span>'+f[1]+'</span><span class="ats-fld up"'+(x?' data-own':'')+'>'+(x?esc(x):'Add File')+'</span><input type="file" name="'+f[0]+'" accept="image/*,.pdf"></label>';
  if(f[3]==='usz')return '<div class="uzw"'+span+'><label><span>'+f[1]+'</span><button type="button" class="ats-fld uzb" name="size" data-uz aria-expanded="false"><span>'+x+'</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button></label>'+sizes(v)+'</div>';
  if(f[3]==='ssn')return '<div class="ssn"'+span+'><label><span>'+f[1]+'</span><input'+w+' data-k="ssn" type="text" inputmode="numeric" dir="ltr" autocomplete="off" spellcheck="false" value="'+ssnBox()+'">'+EYE+'</label></div>';
  if(f[0]==='acct')return '<label'+span+'><span>'+f[1]+'</span><input'+w+' data-k="dig" type="text" inputmode="numeric" dir="ltr" autocomplete="off" value="'+esc(D.acct!=null?D.acct:V.acctEnd?'•••••'+V.acctEnd:'')+'"></label>';
  if(f[3]==='usd')return '<label'+span+'><span>'+f[1]+'</span><span class="usd" dir="ltr"><i>$</i><input'+w+' data-k="usd" type="text" inputmode="numeric" autocomplete="off" value="'+esc(x)+'"></span></label>';
  if(f[3]==='sel')return '<label'+span+'><span>'+f[1]+'</span><select'+w+fill+'>'+f[5].map(o=>'<option value="'+esc(o)+'"'+(o===x?' selected':'')+'>'+o+'</option>').join('')+'</select></label>';
  return '<label'+span+'><span>'+f[1]+'</span><input'+w+' data-k="'+f[3]+'" type="'+(f[0]==='mail'?'email':/date|tel/.test(f[3])?f[3]:'text')+'"'+(f[0]==='zip'||/dig|num/.test(f[3])?' inputmode="numeric"':'')+' dir="auto" maxlength="120"'+fill+' value="'+esc(x)+'"></label>';}
const paid=()=>[...(C.pay?[['Pay Rate',C.pay.line,1]]:[]),...(C.firstPay?[['First Paycheck',date(C.firstPay),1]]:[])];
const facts=r=>'<dl class="gfx">'+r.map(x=>'<div><dt>'+x[0]+'</dt><dd dir="auto"'+(x[2]?'':' data-own')+'>'+esc(x[1]||'')+'</dd></div>').join('')+'</dl>',li=x=>'<li>'+x[0]+'<span dir="auto">'+x[1]+'</span></li>';
/* a CPR card photo is made smaller before it is sent; a PDF goes as it is */
async function shrink(f){
  const read=b=>new Promise((y,n)=>{const r=new FileReader();r.onload=()=>y(r.result);r.onerror=n;r.readAsDataURL(b);});
  if(!/^image\//.test(f.type))return read(f);
  const url=URL.createObjectURL(f);
  try{const i=new Image();i.src=url;await i.decode();const k=Math.min(1,1800/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement('canvas');c.width=Math.round(i.naturalWidth*k);c.height=Math.round(i.naturalHeight*k);c.getContext('2d').drawImage(i,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.85);}
  catch(e){return read(f);}finally{URL.revokeObjectURL(url);}}

/* ---- signing by hand ---- */
async function download(x){if(download.on)return;download.on=1;problem='';x.setAttribute('aria-busy','true');
  try{const r=await fetch('/api/start?file=paper&lang='+code()+'&t='+TOKEN,{cache:'no-store'});if(!r.ok)throw new Error('forms '+r.status);
    const u=URL.createObjectURL(new Blob([await paperForms(await r.arrayBuffer())],{type:'application/pdf'})),a=document.createElement('a');a.href=u;a.download='New Hire Forms.pdf';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);took=true;}
  catch(e){console.error(e);problem='The forms couldn’t be downloaded. Please try again.';}download.on=0;if(at==='paper')show();}
/* each file shows in the list at once and is saved behind it; one that can't be saved leaves the list */
function pages(files){if(!files.length)return;problem='';V.signed={};delete V.sign;
  for(const f of files){const mine={name:f.name};V.pages=[...(V.pages||[]),mine];
    shrink(f).then(data=>save({action:'page',data,name:f.name})).then(()=>at==='paper'&&show(),()=>{V.pages=(V.pages||[]).filter(p=>p!==mine);problem=problem||'The file couldn’t be opened. Please try another one.';if(at==='paper')show();});}
  show();}
async function finish(){if(finish.on)return;finish.on=1;try{do await line;while(waiting);if((V.pages||[]).some(p=>!p.id))return;await save({action:'finish'});go('end');}catch(e){}finally{finish.on=0;}}

/* ---- moving between pages ---- */
const place=()=>({at,ret,review,fixing}),same=(a,b)=>['at','ret','review','fixing'].every(k=>(a[k]||'')===(b[k]||''));let returning=false;
function track(){const z=place(),o=history.state;if(!o||!o.at||returning)history.replaceState(z,'');else if(!same(o,z))history.pushState(z,'');returning=false;}
/* the back button on the phone or in the browser goes back one page, or closes what is open on top */
addEventListener('popstate',e=>{if(!V)return;const o=$('.gov');if(o)return o.off();shutLangs();const z=e.state;if(!z)return;
  if(same(z,place())||!qs().some(x=>x.id===z.at))return history.back();
  returning=true;ret=z.ret||'';review=!!z.review;go(z.at,{fix:z.fixing});});
function go(id,{fix=false,keep=false}={}){flush();if(shot&&id!=='photo'){URL.revokeObjectURL(shot.url);shot=null;}at=id;fixing=fix;if(!keep){D={};problem='';}show();scrollTo(0,0);}
const home=()=>{ret='';if(V.paper)return go(V.signed.paper?'end':'paper');go(gaps().length||unsigned().length||!V.sign?'sign':'end');};
function onward(q){const l=qs(),i=l.findIndex(x=>x.id===q.id);
  if(ret==='one'){const t=/^tax/.test(q.id)&&l.slice(i+1).find(x=>x.part===q.part&&!okd(x));if(t)return go(t.id);
    const more=q.id==='us'&&l[i+1].id==='num'&&!okd(l[i+1]);return more?go('num'):home();}
  if(ret==='part'){const m=l.slice(i+1).find(x=>x.part===q.part);return m?go(m.id):home();}
  go((l[i+1]||l[i]).id);}
/* one page of answers: kept here at once, saved behind it */
function leave(q,skip){const values={};for(const k of R.FIELDS[q.id]||[])if(k in D)values[k]=D[k];
  const was=JSON.stringify(V[q.id]);let changed=false;
  for(const [k,x] of Object.entries(values)){if(k==='acct'){V.acctEnd=R.digits(x).slice(-4);changed=true;continue;}if(k==='ssn'){if(R.digits(x).length===9){V.ssnEnd=R.digits(x).slice(-4);changed=true;}continue;}if((V[k]||'')!==x.trim())changed=true;V[k]=x.trim();}
  if(q.id==='us'&&JSON.stringify(V.us)!==was||q.id==='us'&&changed){delete V.wu;delete V.cn;delete V.ok.num;delete V.skip.num;}
  if(q.id==='tax'&&changed)for(const k of ['tax2','tax3']){const x=qs().find(y=>y.id===k);if(!x||R.lacks(V,x).length){delete V.ok[k];delete V.skip[k];}}
  if(changed){R.unsign(V,q.id);if(!Object.keys(V.signed).some(f=>f!=='i9'||!V.i9))delete V.sign;}
  if(!q.part);else if(R.lacks(V,q).length){delete V.ok[q.id];V.skip[q.id]=1;}else{V.ok[q.id]=1;delete V.skip[q.id];}
  problem='';save({action:'answer',id:q.id,values,skip:!!skip},q.id).catch(()=>{});}

/* ---- what is on each page ---- */
/* with everything but the last boxes known, the page shows it as it stands, and asks only for those */
const REST=['ssn','size'],known=q=>!q.boxes.some(f=>!REST.includes(f[0])&&R.lacks(V,{boxes:[f]}).length),edits=q=>q.k==='facts'&&(fixing||!known(q));
function body(q){const v=all();
  if(q.k==='hello')return '<p class="plan">Before then, we will have you answer a few questions to fill out the <a href="#" role="button" class="inl" data-full="New Hire Paperwork">new hire paperwork</a>. It will take about 5 minutes, and you can sign electronically at the end.</p><div class="ghi one"><section><h3>Have These Nearby</h3><ul>'+[[IDC,'Driver’s License'],[BANK,'Bank Info'],...(C.clinical?[[HEART,'CPR Card']]:[])].map(li).join('')+'</ul></section></div><div class="gst"><button type="button" class="btn btn-primary" data-agree>I Agree</button><button type="button" class="quiet" data-paper>Use Paper Forms</button></div>';
  if(q.k==='paper'){const p=V.pages||[],big=(on,k,t)=>'<button type="button" class="btn '+(on?'btn-primary':'btn-ghost')+'" data-'+k+'>'+t+'</button>';return (p.length?'<ul class="gpf">'+p.map((x,i)=>'<li>'+TICK+'<span dir="auto" data-own>'+esc(x.name)+'</span><button type="button" class="ats-x" aria-label="Remove" data-drop="'+i+'">'+XX+'</button></li>').join('')+'</ul>':'')+'<div class="gpp">'+(p.length?big(0,'up','Add More')+big(1,'finish','Finish'):big(!took,'forms','Download Forms')+big(took,'up','Upload Signed Copy'))+'</div><input type="file" accept="image/*,.pdf" multiple hidden><button type="button" class="quiet" data-online>Fill Out Online</button>';}
  if(q.k==='facts')return edits(q)?'<div class="ats-fm tight">'+q.boxes.map(field).join('')+'</div>':'<button type="button" class="glink ged" data-fix>Edit</button>'+facts([['Name',R.fullName(V)],['Other Last Names',V.other||'None',!V.other],['Birthday',date(V.dob,{month:'long',day:'numeric',year:'numeric'})],['Address',V.street+(V.apt?', '+V.apt:'')+', '+V.city+', '+V.state+' '+V.zip],['Phone',V.cell],['Email',V.mail]])+'<div class="ats-fm">'+q.boxes.filter(f=>REST.includes(f[0])).map((f,i,l)=>field([f[0],f[1],6/l.length,...f.slice(3)])).join('')+'</div>';
  if(q.k==='photo')return shot?'<div class="gshot'+(shot.v?' ok':'')+'"><img alt="" src="'+shot.url+'"><u></u></div>':'<button type="button" class="gcam" data-snap>'+CARD+'<b>Take Photo</b><small>Back of the Card</small></button>';
  if(q.k==='group')return '<div class="gsc gdt">'+q.groups.map(w=>'<div>'+w.map(g=>'<div data-r="'+g[0]+'"><b>'+g[1]+'</b>'+(g[3]?'<small>'+g[3]+'</small>':'')+'<div class="gsz'+(g[2]===R.NUM?' num':'')+'">'+g[2].map(o=>'<button type="button" data-y="'+g[0]+'" data-w="'+o+'" aria-pressed="'+(v[g[0]]===o)+'">'+o+'</button>').join('')+'</div></div>').join('')+'</div>').join('')+'</div>';
  if(q.k==='pol')return '<div class="gfo gpl">'+(q.nj?NJN.filter(x=>x[0]!=='Pay Notice'||C.pay&&C.payday):POLS).map(x=>'<button type="button" data-full="'+x[0]+'"><b>'+x[0]+'</b><small>'+x[1]+'</small><i>Read</i></button>').join('')+'</div>';
  if(q.k==='boxes')return (q.pay&&paid().length?facts(paid()):'')+'<div class="ats-fm">'+q.boxes.map(field).join('')+'</div>';
  if(q.id==='bg')return '<div class="gst con"><button type="button" class="btn btn-primary" data-o="'+q.opts[1]+'">I Agree</button><button type="button" class="quiet" data-o="'+q.opts[0]+'">'+q.opts[0]+'</button></div>';
  if(q.k==='pick')return '<div data-r="'+q.id+'" class="gopt">'+q.opts.map(o=>'<button type="button" data-o="'+o+'" aria-pressed="'+(v[q.id]===o)+'">'+o+'</button>').join('')+'</div>';
  if(q.k==='sign'){const g=gaps();if(g.length)return '<div class="gfo gle'+(g.length<5?' one':'')+'">'+g.map(x=>'<div><b>'+x.t+'</b><button type="button" class="btn ats-sm btn-primary" data-one="'+x.id+'">Add</button></div>').join('')+'</div>';
    const rest=R.forms(V,C).filter(f=>f[0]!=='tax');
    return '<div class="gfo gfs'+(rest.length>4?' more':'')+'"><section>'+rest.map(f=>'<button type="button" data-full="'+f[1]+'"><b>'+f[1]+'</b>'+(f[3]&&f[0]!=='pol'&&rest.length<5?'<small>'+f[3]+'</small>':'')+'<i>Read</i></button>').join('')+'</section>'+w4(V,code())+'</div><p class="swear">I agree to sign the forms above, and my answers are true to the best of my knowledge.</p><p class="sm">Under penalties of perjury, I declare that this certificate, to the best of my knowledge and belief, is true, correct, and complete.</p>'+sigbox(unsigned().length?null:V.sign);}
  if(review)return '<div class="gpol">'+[...new Set(R.asked(V,C).map(x=>x.part))].filter(p=>p!=='Read and Sign').map(p=>'<div><div><b>'+p+'</b></div><button type="button" class="btn ats-sm btn-ghost" data-part="'+p+'">Change</button></div>').join('')+'</div>';
  const t=/^(\d+):(\d+)\s*([AP])M$/i.exec(DAY.arrival||''),time=t?new Date(2000,0,1,(+t[1]%12)+(/p/i.test(t[3])?12:0),+t[2]).toLocaleTimeString(LOC,{hour:'numeric',minute:'2-digit'}):'';
  const day=[...(DAY.start?[[CAL,date(DAY.start,{weekday:'short',month:'short',day:'numeric'})+(time?(/^(ar|fa)/.test(LOC)?'، ':', ')+time:'')]]:[]),...(DAY.address?[[PIN,esc([DAY.address,DAY.city].filter(Boolean).join(', '))]]:[]),...(DAY.parking?[[CAR,esc(DAY.parking)]]:[]),...(DAY.manager?[[WHO,esc(DAY.manager)+', Manager']]:[]),[IDC,'Bring ID'],...(C.firstPay?[[BANK,'First Paycheck '+date(C.firstPay,{weekday:'short',month:'short',day:'numeric'})]]:[])];
  return '<div class="ghi"><section><h3>Completed</h3><ul class="y">'+R.forms(V,C).map(f=>li([TICK,f[1]])).join('')+(EMAILED?li([TICK,'Signed Copy Emailed']):'')+'</ul></section><section><h3>First Day</h3><ul>'+day.map(li).join('')+'</ul></section></div><div class="gmt"><a class="btn '+(MET?'btn-ghost':'btn-primary')+'" href="/meet?t='+TOKEN+'">'+(MET?'Photo and Bio':'Add Your Photo and Bio')+'</a></div>';}

function talk(){const g=LANGS.find(x=>x[1]===code())||LANGS[0];LOC=g[3];document.documentElement.lang=box.lang=lgb.lang=g[1];box.dir=g[2]?'rtl':'ltr';lgb.lastElementChild.textContent=g[0];document.getElementById('who').textContent=say('New Hire',g[1]);askTalk();}
function show(){if(at==='emer'&&V.married==='Yes'&&V.rel==null&&D.rel==null)D.rel='Spouse';talk();
  if(at==='end'&&(gaps().length||unsigned().length)&&!review)at=V.paper?'paper':'sign';
  const l=qs(),q=l.find(x=>x.id===at)||l[0],i=l.indexOf(q);at=q.id;
  const end=q.k==='end',hi=q.k==='hello',fin=end&&!review,g=q.k==='sign'?gaps().length:0,u=unsigned(),asked=R.asked(V,C),left=asked.filter(x=>!okd(x)).length;
  const own=q.k==='paper',times=Object.values(V.signed),mins=Math.max(1,Math.round((Math.max(0,...times)-V.agreedAt)/60000));
  const t=end?(review?'Change Something':'All Done, '+C.first+'.'):g?g+(g===1?' Item Left':' Items Left'):q.t;
  const p=end?(fin&&!V.paper&&mins<=5?'Finished in '+mins+(mins===1?' minute.':' minutes.'):''):own?(DAY.start?'The forms can be signed by hand, then scanned or photographed and uploaded here before '+date(DAY.start)+'.':''):hi?(DAY.start?'Your first day is '+date(DAY.start)+'.':''):edits(q)?'':q.p||'';
  const next=end||hi||own||q.id==='bg'||q.k==='photo'&&!(shot&&shot.v)||q.k==='sign'&&(g||u.length||!V.sign)?'':q.k==='sign'?'Finish':'Next';
  /* the bar is where they are in the questions, and it is full at the end */
  const bar=own?50:fin||!left?100:ret||g?Math.round((asked.length-left)/asked.length*1000)/10:Math.round(i/(l.length-1)*1000)/10,was=wide??bar;
  box.innerHTML='<div class="card ats-box ats-one'+(hi||fin?' hi':'')+(fin?' fin':'')+(own?' own':'')+'"><div class="ats-stripe"></div>'+(hi?'':'<div class="gbar"><span>Progress:</span><div role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+Math.round(bar)+'"><i style="width:'+was+'%"></i></div><span>'+(bar===100?'Done':Math.round(bar)+'% Complete')+'</span></div>')
    +'<div class="inb gq"><div><h2 tabindex="-1">'+esc(t)+'</h2>'+(p?'<p>'+esc(p)+'</p>':'')+(q.k==='photo'?'<p class="sm">(We don’t save this picture.)</p>':'')+body(q)+'</div></div>'
    +(hi?'':'<div class="gft"><div>'+(fin?'<a class="quiet" href="/api/start?t='+TOKEN+'&file=forms" target="_blank" rel="noopener">Download</a>':q.k==='photo'&&shot&&shot.v?'<button type="button" class="btn btn-ghost" data-snap>Take It Again</button>':q.skip&&!V.ok[q.id]&&!fixing?'<button type="button" class="btn btn-ghost" data-skip>'+q.skip+'</button>':'')+'</div><p class="bad" role="alert">'+esc(problem)+'</p><div>'+(fin?'<button type="button" class="btn btn-ghost" data-review>Change Something</button>':end?'<button type="button" class="btn btn-primary" data-done>Done</button>':next?'<button type="button" class="btn btn-primary" data-next>'+next+'</button>':'')+'</div></div>')+'</div>';
  if(hi&&problem)$('.gst').insertAdjacentHTML('beforeend','<p class="bad" role="alert">'+esc(problem)+'</p>');
  paint(box);track();
  /* the button under a still pointer doesn't light up as the page changes beneath it */
  const c=box.firstElementChild,b=c.querySelector('.gq'),fill=c.querySelector('.gbar i');c.classList.add('still');let px=null;c.addEventListener('pointermove',function mv(e){const s=e.clientX+','+e.clientY;px??=s;if(px===s)return;c.classList.remove('still');c.removeEventListener('pointermove',mv);});
  eyes(b);if(q.id==='bank')routing(b);if(fill){void fill.offsetWidth;fill.style.width=bar+'%';}wide=hi?0:bar;
  const f=b.querySelector('.ats-fm input,.ats-fm select');(f&&!matchMedia('(any-pointer:coarse)').matches?f:c.querySelector('h2')).focus({preventScroll:true});
  c.oninput=e=>typed(e);c.onkeydown=e=>{if(e.key==='Enter'&&e.target.matches('input:not([type=file]),select')){e.preventDefault();c.querySelector('[data-next]')?.click();}};c.onclick=e=>press(e,q,b);}

/* nine digits with a wrong check digit can't be a bank */
const routing=b=>{const t=b.querySelector('[name=rout]'),s=t.parentElement;s.querySelector('.rt')?.remove();if(t.value.length===9){const y=R.goodRouting(t.value);s.insertAdjacentHTML('beforeend','<em class="rt'+(y?' y':'')+'">'+(y?'Valid Format':'Not a Valid Routing Number')+'</em>');paint(s.lastElementChild);}};
const dollars=t=>{const left=t.value.slice(t.selectionStart).replace(/\D/g,'').length;t.value=R.money(t.value);let i=t.value.length,c=0;while(i>0&&c<left)if(/\d/.test(t.value[--i]))c++;t.setSelectionRange(i,i);return t.value;};
/* a line changed on a tax form itself. It is saved a moment after they stop typing, and always before they sign */
let edited={},pause=0;
function flush(){clearTimeout(pause);const l=edited;edited={};for(const form in l)save({action:'line',form,lines:l[form]}).catch(()=>{});}
function lineOf(t){const d=t.dataset,form=d.w4?'w4':d.nj?'nj':'ny',k=d[form],pop=t.closest('.gov'),had=JSON.stringify(V.signed),tick=/radio|checkbox/.test(t.type);
  const x=tick?(t.checked?t.value:''):form==='w4'||/^[xyz]$/.test(k)?dollars(t):t.value;R.setLine(V,form,k,x);
  if(!tick)t.value=V[form][k];if(form==='w4'&&/^[ab]$/.test(k))t.closest('.w4').querySelector('[data-w4=t]').value=R.w4of(V).t;
  (edited[form]??={})[k]=x;clearTimeout(pause);pause=setTimeout(flush,700);if(!Object.keys(V.signed).length)delete V.sign;
  if(pop){pop.redo=1;return;}if(had===JSON.stringify(V.signed))return;
  /* the signature came off, so Sign is back, with the form where it was */
  const y=$('.w4').scrollTop,p=scrollY,c=t.selectionStart;show();const f=$('.w4');f.scrollTop=y;scrollTo(0,p);const z=[...f.querySelectorAll('[data-w4="'+k+'"]')].find(o=>!tick||o.value===t.value);z?.focus({preventScroll:true});if(!tick)z?.setSelectionRange(c,c);}
/* the photo of a license: read here, and gone when they leave the page */
async function snap(f){if(shot)URL.revokeObjectURL(shot.url);const me=shot={url:URL.createObjectURL(f)};problem='';show();let v=null;try{v=await readLicense(f);}catch(e){}
  if(shot!==me)return;if(at!=='photo'){shot=null;return;}if(v){me.v=v;D={...v};}else{URL.revokeObjectURL(me.url);shot=null;problem='The barcode couldn’t be read. Please try another photo.';}show();}

function typed(e){const t=e.target,k=t.dataset.k;if(t.dataset.w4||t.dataset.nj||t.dataset.ny)return lineOf(t);if(!t.name)return;
  if(k==='ssn')return ssn(t);
  if(t.type==='file'){const f=t.files[0],face=t.previousElementSibling;if(!f)return;face.textContent=f.name;face.dataset.own='';V.cp=f.name;
    shrink(f).then(data=>save({action:'photo',data,name:f.name})).catch(()=>{delete V.cp;if(at==='cpr'){problem=problem||'The photo couldn’t be saved. Please try another one.';show();}});return;}
  const d=t.value.replace(/\D/g,''),end=t.selectionEnd===t.value.length&&e.inputType!=='deleteContentBackward';
  if(k==='tel'&&end){const n=d.length===11&&d[0]==='1'?d.slice(1):d;t.value=n.length>6?'('+n.slice(0,3)+') '+n.slice(3,6)+'-'+n.slice(6,10):n.length>3?'('+n.slice(0,3)+') '+n.slice(3):n;}
  if(k==='usd')dollars(t);if(k==='num')t.value=d.slice(0,2);
  if(k==='dig')t.value=d.slice(0,t.name==='rout'?9:17);
  D[t.name]=t.value;if(t.name==='rout')routing(t.closest('.gq'));}

function press(e,q,b){const h=s=>e.target.closest(s),x=h('button,.inl');if(h('.inl'))e.preventDefault();if(!x)return;
  if(h('[data-paper]')){if(!V.paper){V.paper=1;V.signed={};delete V.sign;save({action:'paper'}).catch(()=>{delete V.paper;go('hello',{keep:1});});}return home();}
  if(h('[data-online]')){delete V.paper;delete V.pages;V.signed={};delete V.sign;took=false;save({action:'paper',on:false}).catch(()=>{});return go('hello');}
  if(h('[data-forms]'))return download(x);
  if(h('[data-up]')){const f=b.querySelector('input[type=file]');f.onchange=()=>pages([...f.files]);return f.click();}
  if(h('[data-drop]')){const mine=V.pages[+x.dataset.drop];V.pages=V.pages.filter(p=>p!==mine);problem='';V.signed={};delete V.sign;show();return void line.then(()=>{const id=mine.id||(V.pages||[]).find(p=>p.name===mine.name)?.id;if(id)save({action:'unpage',id}).then(()=>at==='paper'&&show()).catch(()=>{});});}
  if(h('[data-finish]'))return finish();
  if(h('[data-agree]')){if(V.paper){delete V.paper;delete V.pages;V.signed={};delete V.sign;took=false;}V.agreedAt||=Date.now();save({action:'agree',lang:code()}).catch(()=>go('hello',{keep:1}));return onward(q);}
  if(h('[data-full]'))return paper(x.dataset.full);
  if(h('[data-big]'))return paper('W-4');
  if(h('[data-snap]')){const f=document.createElement('input');f.type='file';f.accept='image/*';if(matchMedia('(any-pointer:coarse)').matches)f.capture='environment';f.onchange=()=>f.files[0]&&snap(f.files[0]);return f.click();}
  if(h('[data-y]')){D[x.dataset.y]=x.dataset.w;const g=x.closest('[data-r]');g.classList.remove('nd');return g.querySelectorAll('[data-y]').forEach(o=>o.setAttribute('aria-pressed',o===x));}
  if(h('[data-done]')){review=false;return show();}
  if(h('[data-fix]')){fixing=true;return show();}
  if(h('[data-review]')){if(V.paper)return go('paper');review=true;return show();}
  if(h('[data-part]')){review=false;ret='part';return go(qs().find(z=>z.part===x.dataset.part).id);}
  if(h('[data-one]')){ret='one';return go(x.dataset.one);}
  if(h('[data-skip]')){leave(q,1);return onward(q);}
  if(h('[data-o]')){D[q.id]=x.dataset.o;if(q.id==='bg'){leave(q);return onward(q);}b.querySelectorAll('[data-o]').forEach(o=>o.setAttribute('aria-pressed',o===x));return;}
  if(h('[data-uz]')){const p=b.querySelector('.uzp');p.hidden=!p.hidden;x.setAttribute('aria-expanded',!p.hidden);if(!p.hidden){const out=z=>{if(z.key==='Escape'||z.type==='pointerdown'&&!z.target.closest('.uzp,[data-uz]')){p.hidden=true;x.setAttribute('aria-expanded',false);removeEventListener('keydown',out);removeEventListener('pointerdown',out);}};addEventListener('keydown',out);addEventListener('pointerdown',out);(p.querySelector('[aria-pressed=true]')||p.querySelector('button')).focus({preventScroll:true});}return;}
  if(h('[data-us]')){D.size=x.dataset.us;const p=b.querySelector('.uzp'),o=b.querySelector('[data-uz]');p.querySelectorAll('button').forEach(c=>c.setAttribute('aria-pressed',c===x));o.querySelector('span').textContent=say(D.size,code());p.hidden=true;o.setAttribute('aria-expanded',false);o.classList.remove('nd');return o.focus({preventScroll:true});}
  if(h('[data-unsign]')){V.signed=V.i9?{i9:V.signed.i9}:{};delete V.sign;save({action:'unsign'}).catch(()=>{});return show();}
  const draw=()=>pad(b,g=>{if(g){drawing=g;sign(g);}else show();});
  if(h('[data-redraw]'))return draw();
  if(h('[data-put]'))return /touch|pen/.test(e.pointerType||'')&&!drawing?draw():sign(drawing||{t:R.fullName(V)});
  if(h('[data-next]')){if(q.k==='sign'){ret='';return go('end');}
    if(q.k==='facts'&&!edits(q)&&V.ok[q.id]&&!Object.keys(D).length)return onward(q);
    const need=R.lacks({...all(),ssn:D.ssn!=null?D.ssn:'',ssnEnd:D.ssn!=null?'':V.ssnEnd,acct:D.acct!=null?D.acct:'',acctEnd:D.acct!=null?'':V.acctEnd},q);
    if(need.length){need.forEach(k=>{const t=b.querySelector('[name="'+k+'"]'),z=t?.type==='file'?t.previousElementSibling:t||b.querySelector('[data-r="'+k+'"]');if(z){z.classList.remove('nd');void z.offsetWidth;z.classList.add('nd');}});return b.querySelector('[name="'+need[0]+'"]')?.focus();}
    leave(q);if(fixing&&!ret){D={};fixing=false;return show();}return onward(q);}}

/* ---- what a Read button opens ---- */
/* a card over the page; the ×, a press outside it, Escape and the back button all shut it */
function over(h){const from=document.activeElement,o=document.createElement('div'),key=e=>{if(e.key==='Escape')o.off();};
  o.className='gov';o.off=()=>{o.remove();document.removeEventListener('keydown',key);if(o.redo)return show();if(from?.isConnected)from.focus({preventScroll:true});};
  history.pushState({...place(),pop:1},'');o.innerHTML='<div class="gpo" role="dialog" aria-modal="true"><button type="button" class="ats-x" aria-label="Close">'+XX+'</button>'+h+'</div>';box.firstElementChild.append(paint(o));document.addEventListener('keydown',key);o.querySelector('.ats-x').focus({preventScroll:true});o.onclick=e=>{e.stopPropagation();if(e.target===o||e.target.closest('.ats-x'))o.off();};}
const list=(l,plain)=>'<ul'+(plain?'':' class="pl"')+'>'+l.map(x=>'<li><b>'+x[0]+'</b><span>'+x[1]+'</span></li>').join('')+'</ul>';
function paper(t){const lh=code(),c={...C,preparer:[DAY.manager,DAY.managerTitle].filter(Boolean).join(', ')},big=['I-9','W-4','IT-2104','NJ-W4'].includes(t)||t==='Gender Equity Notice'||t==='Pay Notice'&&!C.nj;
  const html=t==='I-9'?i9page(V,lh):t==='W-4'?w4(V,lh,1):t==='IT-2104'?ny2104(V,lh):t==='NJ-W4'?njw4(V,lh):t==='Direct Deposit'?ddpage(V):t==='Gender Equity Notice'?genpage(lh):t==='Pay Notice'?(C.nj?facts([['Name',R.fullName(V)],['Employer',C.company+' (Pure Dental)'],['Address',where(DAY)],['Phone',DAY.phone],['Pay Rate',C.pay.line,1],...(C.pay.hour?[['Overtime Rate','$'+C.pay.over+' an Hour',1]]:[]),['Pay Schedule','Every Two Weeks',1],['Payday',C.payday,1],...(C.firstPay?[['First Paycheck',date(C.firstPay),1]]:[])]):paypage(V,c,DAY,lh))
    :t==='Hepatitis B Vaccine'?'<p>'+HEPB+'</p>':t==='Policies Received'?list(POLS.filter(x=>R.receipts(C).includes(x[0])))
    :t==='New Hire Paperwork'?list([['Tax Forms','Federal and State'],['I-9','Work Eligibility'],['Direct Deposit','Bank Account for Pay'],...(C.pay&&C.payday?[['Pay Notice','Pay Rate and Payday']]:[]),['Policies','Handbook and Workplace Policies']],1)+'<p>Tax and bank information is sent to Paychex for payroll. An electronic signature has the same legal effect as a signature on paper.</p>':list(SHORT[t]||[]);
  over('<div class="gpg'+(big?' gdoc':'')+'"><h2>'+t+'</h2>'+html+'</div>');}

/* ---- the language button; changing it keeps the page and everything on it ---- */
function shutLangs(){const m=lgw.querySelector('.glm');if(m)m.off();}
lgw.onclick=e=>{if(!V)return;const g=e.target.closest('[data-l]'),m=lgw.querySelector('.glm');
  if(g){V.lang=g.dataset.l;save({action:'lang',lang:V.lang}).catch(()=>{});m.off();show();return lgb.focus({preventScroll:true});}
  if(m)return m.off();if(!e.target.closest('.glb'))return;
  const d=document.createElement('div');d.className='glm';d.innerHTML=['en','es','fil','uk','ar','fa'].map(c=>LANGS.find(x=>x[1]===c)).map(x=>'<button type="button" data-l="'+x[1]+'" lang="'+x[1]+'" aria-pressed="'+(x[1]===code())+'">'+x[0]+'</button>').join('');
  const out=z=>{if(z.key==='Escape'||z.type==='pointerdown'&&!lgw.contains(z.target)){d.off();if(z.key)lgb.focus();}};d.off=()=>{d.remove();lgb.setAttribute('aria-expanded',false);removeEventListener('keydown',out);removeEventListener('pointerdown',out);};addEventListener('keydown',out);addEventListener('pointerdown',out);lgw.append(d);lgb.setAttribute('aria-expanded',true);};

/* ---- opening the link ---- */
(async()=>{
  let j;try{const r=await fetch('/api/start?t='+encodeURIComponent(TOKEN),{cache:'no-store'});j=await r.json();if(!r.ok)throw new Error(j.error);}
  catch(e){box.innerHTML='<div class="card ats-box ats-one hi"><div class="ats-stripe"></div><div class="inb gq"><div><p>'+esc(e.message&&!/fetch|JSON/i.test(e.message)?e.message:'The page couldn’t be loaded. Please try again.')+'</p></div></div></div>';return;}
  take(j);if(V.sign&&V.sign.d)drawing=V.sign;
  const name=R.fullName(V)||C.first;document.getElementById('name').textContent=[V.first,V.last].filter(Boolean).join(' ')||name;document.getElementById('av').textContent=[V.first,V.last].filter(Boolean).map(x=>x[0]).join('');document.getElementById('chip').hidden=lgw.hidden=false;
  document.fonts.load('44px Signed',R.fullName(V)).then(()=>{if($('.sn'))show();});
  /* after a refresh, the page they were on; from the email, where they left off */
  const z=history.state,l=qs();
  if(z&&l.some(x=>x.id===z.at)&&(V.agreedAt||V.paper||z.at==='hello')){at=z.at;ret=z.ret||'';review=!!z.review;fixing=!!z.fixing;}
  else if(V.agreedAt||V.paper){const next=l.find(x=>x.part&&!okd(x)&&!V.skip[x.id]);at=V.paper?(V.signed.paper?'end':'paper'):!gaps().length&&!unsigned().length&&V.sign?'end':next?next.id:'sign';}
  show();
})();
