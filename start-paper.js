/* start-paper.js — the new hire forms on paper, for someone who signs by hand. api/start sends the
   official pages with what is already known filled in; here each empty box is marked yellow, every
   place to sign gets a numbered yellow tag, and the pages without an official form are drawn in the
   person's language with the English small underneath, for the office. The first page is the checklist.
   Used by start.js:  await paperForms(the official pages) → a PDF (Uint8Array) */
const KEPT=['first','last','street','apt','city','state','zip','cell','mail'];
let pdfLib=null;
const withPdf=()=>pdfLib??=new Promise((y,n)=>{const s=document.createElement('script');s.src='/media/pdf-lib.min.js';s.onload=()=>y(window.PDFLib);s.onerror=()=>{pdfLib=null;n(new Error('pdf-lib'));};document.head.append(s);});

async function paperForms(blanks){
  const {PDFDocument,StandardFonts,BlendMode,rgb,pushGraphicsState,popGraphicsState,concatTransformationMatrix,drawObject,setFillingRgbColor}=await withPdf();
  const lg=code(),from=await PDFDocument.load(blanks),pdf=await PDFDocument.create();pdf.setTitle('New Hire Forms');pdf.setAuthor('Pure Dental');
  const taken=await pdf.copyPages(from,from.getPageIndices()),bold=await pdf.embedFont(StandardFonts.HelveticaBold),plain=await pdf.embedFont(StandardFonts.Helvetica);
  const K=4,rtl=lg==='ar'||lg==='fa',en=lg==='en',es=lg==='es',nj=C.nj,W=x=>say(x,lg),YELLOW=rgb(1,.82,.2),PALE=rgb(1,.93,.55),black=rgb(0,0,0);
  const FN=lg==='ar'?"'IBM Plex Sans Arabic'":lg==='fa'?"'Vazirmatn'":"'IBM Plex Sans'",mine=R.forms({...Object.fromEntries(KEPT.map(k=>[k,V[k]||''])),lang:lg},C).map(f=>f[0]);
  await Promise.all([400,600].flatMap(w=>[document.fonts.load(w+" 12px 'IBM Plex Sans'",'AaЖї'),document.fonts.load(w+' 12px '+FN,'اAЖ')]));

  /* ---- pictures of text, one bit a dot: dark is ink, the rest lets the page show through ---- */
  const inked=c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data,row=Math.ceil(c.width/8),o=new Uint8Array(row*c.height);for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(p[(y*c.width+x)*4]>140)o[y*row+(x>>3)]|=128>>(x&7);return o;};
  const stamp=(p,c,x,y,w,h)=>{const ref=pdf.context.register(pdf.context.flateStream(inked(c),{Type:'XObject',Subtype:'Image',Width:c.width,Height:c.height,ImageMask:true,BitsPerComponent:1}));p.pushOperators(pushGraphicsState(),setFillingRgbColor(0,0,0),concatTransformationMatrix(w,0,0,h,x,y),drawObject(p.node.newXObject('Ink',ref)),popGraphicsState());};
  const canvas=(w,h)=>{const c=document.createElement('canvas');c.width=w*K;c.height=h*K;const d=c.getContext('2d',{willReadFrequently:true});d.fillStyle='#fff';d.fillRect(0,0,c.width,c.height);d.scale(K,K);d.fillStyle=d.strokeStyle='#000';return [c,d];};
  /* one short piece of text in any alphabet, for a page that is not ours */
  const ink=(t,size)=>{const f='600 '+size+'px '+FN+",'IBM Plex Sans',sans-serif",m=document.createElement('canvas').getContext('2d');m.font=f;const w=Math.ceil(m.measureText(t).width)+2,h=Math.ceil(size*1.6),[c,d]=canvas(w,h);d.font=f;d.direction=rtl?'rtl':'ltr';d.textAlign='left';d.fillText(t,1,size*1.15);return {w,at:(p,x,y)=>stamp(p,c,x,y-(h-size*1.15),w,h)};};
  const glow=(p,...l)=>l.forEach(([x,y,width,height])=>p.drawRectangle({x,y,width,height,color:PALE,blendMode:BlendMode.Multiply}));
  const rows=[],use=[];let nth=0;
  /* a tag points at the line: its right edge and middle, or its left edge when it has to sit on the other side */
  const tag=(p,name,x,y,h=14,only,flip)=>{const n=only?'':String(++nth),k=ink(only||W('Sign and Date'),h*.6),w=k.w+(n?26:16),l=flip?x:x-w,r=l+w,mid=y,s=flip?'M'+w+' '+0+'L'+(w-7)+' '+(-h/2)+'L0 '+(-h/2)+'L0 '+h/2+'L'+(w-7)+' '+h/2+'Z':'M0 0L7 '+(-h/2)+'L'+w+' '+(-h/2)+'L'+w+' '+h/2+'L7 '+h/2+'Z';
    if(n)rows.push([name,n,use.length+2]);p.drawSvgPath(s,{x:l,y:mid,color:YELLOW});k.at(p,l+(flip?5:n?20:10),y-h*.2);if(n)p.drawText(n,{x:flip?l+k.w+9:l+9,y:y-h*.23,size:h*.68,font:bold,color:black});};
  const official=(num,mark)=>{const p=pdf.addPage(taken[use.length-(use.ours||0)]);if(mark)mark(p);use.push([p,num]);};
  /* boxes for what is not known yet */
  const lack=(p,...l)=>glow(p,...l.filter(([k])=>!V[k]).map(([,...r])=>r));

  /* ---- a page of ours ---- */
  const page=(title,draw,first)=>{const p=first?pdf.insertPage(0,[612,792]):pdf.addPage([612,792]),[c,d]=canvas(612,792),X=x=>rtl?612-x:x,font=(z,b)=>{d.font=(b?600:400)+' '+z+'px '+FN+",'IBM Plex Sans',sans-serif";},boxed=(x,y,w,h)=>glow(p,[x,792-y-h,w,h]),later=[],T={
      text(t,x,y,z=11,b=0,ltr=0){font(z,b);d.direction=rtl&&!ltr?'rtl':'ltr';d.textAlign=rtl?'right':'left';d.fillText(t,X(x),y);},
      both(t,x,y,z=11,b=0){T.text(W(t),x,y,z,b);if(!en&&W(t)!==t)T.text(t,x,y+z*.95,7.5,0,1);},
      para(t,x,y,w,z=10.5,lh=15,b=0,ltr=0){let l='';const out=()=>{T.text(l,x,y,z,b,ltr);y+=lh;l='';};font(z,b);for(const q of t.split(' ')){if(l&&d.measureText(l+' '+q).width>w)out();l+=(l?' ':'')+q;}if(l)out();return y;},
      tick(x,y){const l=X(x)-(rtl?10:0);d.lineWidth=.9;d.strokeRect(l,y-9,10,10);boxed(l,y-9,10,10);},
      field(t,x,y,w,val,h=24){T.both(t,x,y,10,1);const t0=y+(en?6:13),l=rtl?X(x)-w:x;d.lineWidth=.8;d.strokeRect(l,t0,w,h);if(val)T.text(val,x+7,t0+h*.66,11,0,!/[؀-ۿ]/.test(val));else boxed(l,t0,w,h);return t0+h;},
      sign(name,y,only){d.lineWidth=.8;d.beginPath();for(const [a,b] of [[56,400],[430,556]]){d.moveTo(X(a),y);d.lineTo(X(b),y);if(!only)boxed(Math.min(X(a),X(b)),y-20,b-a,20);}d.stroke();T.both('Signature',56,y+13,9);T.both('Date',430,y+13,9);later.push(()=>tag(p,name,rtl?214:398,792-y+11,14,only,rtl));return y+30;}};
    T.text(W(title),56,74,22,1);if(!en&&W(title)!==title)T.text(title,56,90,9,0,1);const full=[V.first,V.last].filter(Boolean).join(' ');font(11);d.direction='ltr';d.textAlign=rtl?'left':'right';d.fillText(full,rtl?56:556,74);d.lineWidth=1.5;d.beginPath();d.moveTo(56,100);d.lineTo(556,100);d.stroke();
    draw(T,d);stamp(p,c,0,0,612,792);later.forEach(f=>f());if(first)use.unshift([p]);else{use.push([p]);use.ours=(use.ours||0)+1;}};

  /* the English forms explained, where there is no official version in the person's language */
  const line=(names,l)=>(l||[]).map((t,i)=>[names[i],t]);
  const notes=[...line(['W-4','W-4, Step 1(c)','W-4, Steps 2–4','W-4, Step 2','W-4, Step 3','W-4, Step 4','W-4, Exempt','W-4, Nonresident Alien'],W4H[lg]),...line(['I-9','I-9, Section 1','I-9, Section 2'],FH.i9[lg]),...(nj?[...line(['NJ-W4'],(NJH.njw4[lg]||[]).slice(0,1)),...line(['Gender Equity Notice','Gender Equity Notice'],FH.gen[lg])]:[...line(['IT-2104'],(NYH[lg]||[]).slice(0,1)),...(mine.includes('pay')?line(['Pay Notice','Pay Notice, 8'],FH.pay[lg]):[])])];
  if(notes.length)page('About These Forms',T=>{let y=126;notes.forEach(([a,t])=>{T.text(a,56,y,9.5,1,1);y=T.para(t,56,y+14,500,10.5,14.5)+7;});});

  /* ---- the official pages, in the order they come. [x, y] of the page number, then the yellow ---- */
  official([312,27],p=>{const y=es?84:90;
    if(es){glow(p,[447,677,128,11],[113,594,11,35],[101,85,345,17],[461,85,115,17]);lack(p,['first',95,677,172,13],['last',270,677,172,13],['street',95,654,345,13],['city',95,631,345,13]);}
    else{glow(p,[476,683,99,12],[113,600,11,35],[101,91,345,17],[461,91,115,17]);lack(p,['first',95,684,176,13],['last',275,684,196,13],['street',95,660,376,13],['city',95,636,376,13]);}
    tag(p,'Tax Forms',445,y+9,13);});
  if(nj)official([540,772],p=>{glow(p,[58,732,303,15],[395,724,8,8],[395,712,8,8],[395,700,8,8],[395,689,8,8],[395,677,8,8],[495,652.5,97,16],[495,634.5,97,16],[507,616.5,85,16],[495,593,97,21],[23,564,345,17],[374,564,216,17]);lack(p,['first',60,714,301,14],['street',68,694,293,14],['city',50,674,170,14],['state',244,674,30,14],['zip',294,674,66,14]);tag(p,'NJ-W4',366,572.5,12);});
  else official([312,27],p=>{glow(p,[517,673,8,9],[565,673,8,9],[565,660,8,9],[511,589,64,11],[511,577,64,11],[511,541,64,11],[511,529,64,11],[511,517,64,11],[434,684,140,12],[40,443,365,15],[415,443,160,15]);lack(p,['first',40,684,214,12],['last',258,684,170,12],['street',40,660,284,12],['city',40,637,226,12],['state',273,637,80,12],['zip',360,637,70,12],['zip',524,625,8,8],['zip',564,625,8,8],['zip',524,614,8,8],['zip',564,614,8,8]);tag(p,'IT-2104',404,450,12);});
  official([300,21],p=>{glow(p,[347,605,67,14],[419,605,157,14],[41,554,101,13],[149,553,107,14],[182,487,10,47],[391,499,184,10],[390,485,61,11],[181,444,82,11],[277,444,106,11],[397,444,178,11],[37,421,326,14],[367,421,208,14]);lack(p,['last',41,605,158,14],['first',202,605,140,14],['street',41,580,186,13],['city',304,580,150,13],['state',459,580,46,13],['zip',508,580,67,13],['mail',262,554,186,13],['cell',454,554,121,13]);tag(p,'I-9',363,427.5,11);});
  if(nj){official([548,27]);official([312,27],p=>{if(es){glow(p,[102,225,168,20],[213,182,168,18]);tag(p,'Gender Equity Notice',274,256,12,0,1);}else{glow(p,[107,195,154,20],[221,152,144,18]);tag(p,'Gender Equity Notice',265,226,12,0,1);}});
    if(C.pay&&C.payday)page('Pay Notice',T=>{let y=134;[['Name',R.fullName(V)],['Employer',C.company+' (Pure Dental)'],['Address',where(DAY)],['Phone',DAY.phone],['Pay Rate',C.pay.line],['Overtime Rate',C.pay.hour?'$'+C.pay.over+' an Hour':''],['Pay Schedule','Every Two Weeks'],['Payday',C.payday],['First Paycheck',C.firstPay?date(C.firstPay):'']].filter(x=>x[1]).forEach(([a,b])=>{T.both(a,56,y,11);T.text(W(b),250,y,12,1,!/[؀-ۿ]/.test(W(b)));y+=30;});});
    page('New Jersey Notices',T=>{let y=128;NJN.filter(x=>x[0]!=='Pay Notice').forEach(([a])=>{T.text(W(a),56,y,14,1);if(!en&&W(a)!==a)T.text(a,56,y+10,7.5,0,1);y+=en?20:28;SHORT[a].forEach(([b,t])=>{T.text(W(b),56,y,10.5,1);y=T.para(W(t),56,y+14,500,10.5,14.5)+4;});y+=10;});T.para(W('A full copy of each notice will be sent by email.'),56,y,500,10.5,15);});}
  else if(mine.includes('pay')){const h=C.pay.hour;official([722,26],p=>{glow(p,[520,h?262:268,236,20],[520,h?229:235,92,15]);tag(p,es?'Pay Notice (English)':'Pay Notice',757,(h?262:268)+9,13);});
    if(es)official([722,26],p=>{glow(p,[520,h?293:318,236,20],[520,h?260:285,92,15]);tag(p,'Pay Notice (Spanish)',755,(h?293:318)+9,13);});}

  /* ---- the rest are ours ---- */
  page('Direct Deposit',T=>{T.field('Name',56,122,500,[V.first,V.last].filter(Boolean).join(' '));T.both('Account Type',56,176,10,1);['Checking','Savings'].forEach((t,i)=>{T.tick(56+i*190,en?195:203);T.text(W(t),74+i*190,en?195:203,11);});T.field('Routing Number',56,226,240);T.field('Account Number',316,226,240);let y=en?282:290;TERMS.forEach(t=>{y=T.para(W(t),56,y,500,10.5,15)+3;});T.sign('Direct Deposit',y+38);
    if(!mine.includes('pol'))return;T.text(W('Policies Received'),56,482,18,1);if(!en)T.text('Policies Received',56,494,8,0,1);y=520;POLS.filter(p=>R.receipts(C).includes(p[0])).forEach(p=>{T.text(W(p[0]),56,y,11,1);y=T.para(W(p[1]),56,y+14,500,10,14)+6;});y=T.para(W('A full copy of each policy will be sent by email.'),56,y+4,500,10.5,15);T.sign('Policies Received',Math.min(y+36,744));});
  page('Background Check',T=>{const t='Pure Dental may obtain a background report about you from HireRight, a consumer reporting agency, for employment purposes.';let y=T.para(W(t),56,130,500,12,18);if(!en)y=T.para(t,56,y,500,9,13,0,1);y+=14;['I Agree','Decline'].forEach((t,i)=>{T.tick(56+i*190,y);T.both(t,74+i*190,y,11);});T.sign('Background Check',y+62);});
  page('Personal Information',T=>{let y=130;const head=t=>{T.text(W(t),56,y,14,1);if(!en&&W(t)!==t)T.text(t,56,y+11,8,0,1);y+=en?20:30;},gap=en?20:24;
    head('Emergency Contact');T.field('Name',56,y,236);T.field('Relationship',308,y,116);y=T.field('Phone',440,y,116)+gap+8;
    if(C.frontdesk){head('Uniform Size');[['Women','Women’s '],['Men','Men’s ']].forEach(w=>{T.text(W(w[0]),56,y,11,1);['XS','S','M','L','XL','2XL','3XL'].forEach((z,i)=>{T.tick(140+i*58,y);T.text(z,155+i*58,y,10.5,0,1);});y+=24;});}
    if(!C.clinical)return;
    T.field('CPR Card Expires',56,y,236);y=T.field('Cards to Upload with the Forms',308,y,248,W('CPR Card'))+gap+8;
    head('Hepatitis B Vaccine');['Vaccinated','Vaccine Requested','Vaccine Declined'].forEach((t,i)=>{T.tick(56+i*168,y);T.both(t,72+i*168,y,10.5);});y+=en?22:28;y=T.para(W(HEPB),56,y,500,9,12.5);T.sign('Hepatitis B Vaccine',Math.min(y+30,744),W('Only if the Vaccine Is Declined'));});

  /* the first page is the checklist, made last because it needs to know every place to sign */
  const last=use.length+1;
  page('New Hire Forms',(T,d)=>{let y=128;if(DAY.start){T.text(W('First Day')+':',56,y,12,1);T.text(date(DAY.start),rtl?170:140,y,12);y+=30;}y=T.para(W('There are '+nth+' places to sign, and each one has a yellow tag with a number.'),56,y,500,12,18);y=T.para(W('Answers go in the yellow boxes.'),56,y+2,500,12,18)+16;
    [['Form',84],['Page',360],['Sign and Date',450]].forEach(([t,x])=>T.both(t,x,y,9.5,1));y+=en?8:16;const rule=()=>{d.beginPath();d.moveTo(56,y);d.lineTo(556,y);d.lineWidth=.6;d.stroke();};rule();
    [...rows.map(([a,n,p])=>[p,a,n]),[last,'Personal Information',''],...(C.clinical?[['','CPR Card','']]:[])].forEach(([p,a,n])=>{y+=24;T.tick(58,y+1);T.text(W(a),84,y,12,1);if(!en&&W(a)!==a)T.text(a,84,y+9.5,7.5,0,1);if(p)T.text(String(p),360,y,12,0,1);if(n)T.text(n,450,y,12,1,1);y+=en?8:14;rule();});
    y+=34;y=T.para(W('Signed pages can be scanned or photographed, then uploaded at the same link.'),56,y,500,11,16);T.text(location.origin+'/start?t='+TOKEN,56,y+4,7.5,1,1);},1);
  use.forEach(([p,at],i)=>p.drawText((i+1)+' / '+use.length,{x:(at||[548])[0],y:(at||[0,22])[1],size:9,font:plain,color:black}));
  return pdf.save();
}
