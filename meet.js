/* meet.js — a new hire's photo and bio, opened from the end of their new hire forms or their welcome email
   (api/meet). Plain JS, like start.js: they have no account yet. The questions are in onboarding-rules.js and
   the languages in start-words.js.
   The background is taken out of the photo here in the browser (media/portrait: Google's MediaPipe, Apache
   2.0), so the photo goes nowhere but the portal, and only when they press Send. */
const TOKEN=new URLSearchParams(location.search).get('t')||'',BIO=window.PD_ONBOARDING.BIO,box=document.getElementById('box'),$=s=>box.querySelector(s);
const SIZE=720,SKY='#87ceeb',esc=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
/* head and shoulders, in a 100 by 100 frame */
const PERSON='<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 16c-11 0-18 8.500-18 20 0 8 3 15 8 19v6c0 3-2 4.500-5 6C22 72 12 78 9 100h82c-3-22-13-28-26-33-3-1.500-5-3-5-6v-6c5-4 8-11 8-19 0-11.500-7-20-18-20Z"/></svg>';
let D=null,A={},lang='en',busy=false,problem='';
/* the photo: img, the person cut out of it (cut), and where it sits in the frame */
let P=null;

/* ---- the background ---- */
let maker=null;
function segmenter(){return maker=maker||(async()=>{const v=await import('/media/portrait/vision_bundle.js');
  return v.ImageSegmenter.createFromOptions({wasmLoaderPath:'/media/portrait/vision_wasm_internal.js',wasmBinaryPath:'/media/portrait/vision_wasm_internal.wasm'},{baseOptions:{modelAssetPath:'/media/portrait/selfie_segmenter.tflite',delegate:'CPU'},runningMode:'IMAGE',outputConfidenceMasks:true,outputCategoryMask:false});})().catch(e=>{maker=null;throw e;});}
const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
/* → { cut, frame } : the person on a clear background, and the box they fill; null when nobody was found */
async function cutOut(img){
  const s=await segmenter(),r=s.segment(img),m=r.confidenceMasks[r.confidenceMasks.length-1],w=m.width,h=m.height,a=m.getAsFloat32Array().slice();r.close();
  let n=0,x0=w,x1=0,y0=h;const c=canvas(w,h),g=c.getContext('2d'),px=g.createImageData(w,h);
  for(let i=0;i<a.length;i++){const t=Math.min(1,Math.max(0,(a[i]-.35)/.4)),k=t*t*(3-2*t);px.data[i*4+3]=Math.round(k*255);if(a[i]>.6){n++;const x=i%w,y=i/w|0;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;}}
  if(n<w*h*.03)return null;
  g.putImageData(px,0,0);
  const o=canvas(img.width,img.height),q=o.getContext('2d');q.imageSmoothingQuality='high';q.filter='blur('+Math.max(1,Math.round(img.width/500))+'px)';q.drawImage(c,0,0,img.width,img.height);q.filter='none';q.globalCompositeOperation='source-in';q.drawImage(img,0,0);
  /* how wide the head is, a little under its top: that is what fits the outline */
  const row=Math.min(h-1,y0+Math.round((x1-x0)*.22));let l=w,e=0;for(let x=0;x<w;x++)if(a[row*w+x]>.6){if(x<l)l=x;if(x>e)e=x;}
  const k=img.width/w;return {cut:o,frame:{top:y0*img.height/h,mid:(l<e?(l+e)/2:(x0+x1)/2)*k,head:Math.max(1,(e-l)*k)}};}
async function choose(file){
  if(!file)return;problem='';const me=P={wait:true,blue:true,zoom:1,x:0,y:0};show();
  try{
    const url=URL.createObjectURL(file),i=new Image();i.src=url;await i.decode();
    const k=Math.min(1,1400/Math.max(i.naturalWidth,i.naturalHeight)),c=canvas(Math.round(i.naturalWidth*k),Math.round(i.naturalHeight*k));c.getContext('2d').drawImage(i,0,0,c.width,c.height);URL.revokeObjectURL(url);
    me.img=c;
  }catch(e){if(P===me){P=null;problem='The photo couldn’t be opened. Please try another one.';show();}return;}
  let got=null;try{got=await cutOut(me.img);}catch(e){console.error(e);}
  if(P!==me)return;
  const cover=SIZE/Math.min(me.img.width,me.img.height);me.base=cover;
  if(got){me.cut=got.cut;const f=got.frame;
    /* the head as wide as the outline's, but never with an empty strip under the shoulders */
    me.base=Math.min(cover*4,Math.max(SIZE*.36/f.head,.3*cover));me.x=SIZE/2-f.mid*me.base;me.y=SIZE*.14-f.top*me.base;
  }else{me.blue=false;me.x=(SIZE-me.img.width*cover)/2;me.y=(SIZE-me.img.height*cover)/2;}
  me.wait=false;show();}
/* the photo can't leave the frame with a gap where the picture itself is needed */
function settle(){const s=P.base*P.zoom,w=P.img.width*s,h=P.img.height*s;
  if(P.blue&&P.cut){P.y=Math.max(P.y,SIZE-h);P.y=Math.min(P.y,Math.max(SIZE*.6,SIZE-h));P.x=Math.min(SIZE*.7,Math.max(SIZE*.3-w,P.x));return;}
  const min=SIZE/Math.min(P.img.width,P.img.height);if(s<min){P.zoom=min/P.base;return settle();}
  P.x=Math.min(0,Math.max(SIZE-w,P.x));P.y=Math.min(0,Math.max(SIZE-h,P.y));}
function draw(c){settle();const g=c.getContext('2d'),s=P.base*P.zoom;g.imageSmoothingQuality='high';g.fillStyle=SKY;g.fillRect(0,0,SIZE,SIZE);g.drawImage(P.blue&&P.cut?P.cut:P.img,P.x,P.y,P.img.width*s,P.img.height*s);}
function picture(){const c=canvas(SIZE,SIZE);draw(c);let u='';for(const q of [.9,.8,.7,.55]){u=c.toDataURL('image/jpeg',q);if(u.length*.75<380*1024)break;}return u;}

/* ---- the page ---- */
const button=(id,t,main)=>'<button type="button" class="btn '+(main?'btn-primary':'btn-ghost')+'" id="'+id+'">'+t+'</button>';
function show(){
  const g=LANGS.find(l=>l[1]===lang)||LANGS[0];document.documentElement.lang=box.lang=lang;box.dir=g[2]?'rtl':'ltr';
  const has=P&&!P.wait,old=!P&&D.photo;
  box.innerHTML='<div class="card ats-box ats-one'+(D.ok?' mt-ok':'')+'"><div class="ats-stripe"></div><div class="mt-in">'+(D.ok
    ?'<h2>'+esc('All Done, '+D.first+'.')+'</h2><p>Your photo and bio are on the team’s Home page.</p><div class="mt-fr done"><img alt="" width="260" height="260" src="'+D.photo+'"></div><div class="mt-ft">'+button('again','Change Something')+'</div>'
    :'<h2>'+esc('Introduce Yourself, '+D.first+'.')+'</h2><p>Your photo and answers introduce you to everyone at Pure Dental.</p>'
    +'<div class="mt-ph"><div class="mt-fr'+(has?' on':'')+(old?' done':'')+'" id="fr">'+(has?'<canvas width="'+SIZE+'" height="'+SIZE+'" role="img" aria-label="Your Photo"></canvas>':old?'<img alt="" width="260" height="260" src="'+D.photo+'">':'')+(P&&P.wait?'<i class="spin"></i>':PERSON)+'</div>'
    +'<div class="mt-side"><b>Your Photo</b><p>'+(has?'Drag the photo to line up your head and shoulders.':'Upload a favorite photo of yourself: a headshot, a casual snapshot, or you doing something you love.')+'</p>'+button('pick',has||old?'Choose Another':'Add Photo',!(has||old))+'<input type="file" id="file" accept="image/*" hidden>'
    +(has?'<label><span>Size</span><input type="range" id="zoom" min=".6" max="2.5" step=".01" value="'+P.zoom+'"></label>'+(P.cut?'<label><input type="checkbox" id="blue"'+(P.blue?' checked':'')+'><span>Sky Blue Background</span></label>':''):'')+'</div></div>'
    +BIO.map(q=>'<label class="mt-q"><b>'+q[1]+'</b><span>'+q[2]+'</span><textarea class="ats-fld" maxlength="1500" dir="auto" name="'+q[0]+'"></textarea></label>').join('')
    +'<div class="mt-ft"><p class="bad" role="alert">'+esc(problem)+'</p>'+button('send',busy?'Sending':'Send',true)+'</div><small>Any question can be left blank.</small>')+'</div></div>';
  sayAll(box,lang);BIO.forEach(q=>{const t=$('[name='+q[0]+']');if(t){t.value=A[q[0]]||'';t.oninput=()=>{A[q[0]]=t.value;};}});
  const on=(s,ev,f)=>{const e=$(s);if(e)e[ev]=f;};
  on('#again','onclick',()=>{D.ok=false;show();});on('#pick','onclick',()=>$('#file').click());on('#file','onchange',e=>choose(e.target.files[0]));on('#send','onclick',send);
  if(has){const c=$('canvas'),f=$('#fr');draw(c);$('#zoom').oninput=e=>{const z=+e.target.value,k=z/P.zoom;P.x=SIZE/2-(SIZE/2-P.x)*k;P.y=SIZE/2-(SIZE/2-P.y)*k;P.zoom=z;draw(c);};
    on('#blue','onchange',e=>{P.blue=e.target.checked;draw(c);$('#zoom').value=P.zoom;});
    let at=null;f.onpointerdown=e=>{f.setPointerCapture(e.pointerId);at=[e.clientX-0,e.clientY-0];};f.onpointermove=e=>{if(!at)return;const k=SIZE/f.clientWidth;P.x+=(e.clientX-at[0])*k;P.y+=(e.clientY-at[1])*k;at=[e.clientX,e.clientY];draw(c);};f.onpointerup=f.onpointercancel=()=>{at=null;};}
}
async function send(){
  if(busy||(P&&P.wait))return;
  problem=!P&&!D.photo?'Please add a photo.':!Object.values(A).some(x=>String(x||'').trim())?'Please answer at least one question.':'';
  if(problem)return show();
  busy=true;show();
  try{const photo=P?picture():'',r=await fetch('/api/meet',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({t:TOKEN,answers:A,photo,lang})}),j=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(j.error||'');if(photo)D.photo=photo;D.ok=true;P=null;scrollTo(0,0);}
  catch(e){problem=e.message&&!/fetch/i.test(e.message)?e.message:'That didn’t save. Please try again.';}
  busy=false;show();}

(async()=>{
  try{const r=await fetch('/api/meet?t='+encodeURIComponent(TOKEN),{cache:'no-store'}),j=await r.json();if(!r.ok)throw new Error(j.error);D=j;}
  catch(e){box.innerHTML='<div class="card ats-box ats-one"><div class="ats-stripe"></div><div class="mt-in"><p>'+esc(e.message&&!/fetch|JSON/i.test(e.message)?e.message:'The page couldn’t be loaded. Please try again.')+'</p></div></div>';return;}
  A={...D.answers};lang=D.lang||'en';D.ok=!!D.sent&&!!D.photo;
  const l=document.getElementById('lang');l.hidden=false;l.innerHTML='<select class="ats-fld" aria-label="Language">'+LANGS.map(x=>'<option value="'+x[1]+'"'+(x[1]===lang?' selected':'')+'>'+x[0]+'</option>').join('')+'</select>';l.firstChild.onchange=e=>{lang=e.target.value;show();};
  show();
})();
