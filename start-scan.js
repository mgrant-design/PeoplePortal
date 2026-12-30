/* start-scan.js — reads the barcode on the back of a U.S. driver's license or ID, for the new hire forms
   (start.js). It is read on the person's own phone or computer: the picture is never sent or kept.
   The reader is ZXing (media/scan), loaded the first time it is needed.

   readLicense(file) → { first, middle, last, dob, street, apt, city, state, zip }, or null when there is
   no barcode it can read.
   licenseOf(text) → the same, from the barcode's own text (the AAMVA standard every state follows) */
let scanner=null;
const loadScanner=()=>scanner||=new Promise((y,n)=>{const s=document.createElement('script');s.src='/media/scan/reader.js';s.onload=y;s.onerror=()=>{scanner=null;n(new Error('reader'));};document.head.append(s);}).then(()=>{ZXingWASM.prepareZXingModule({overrides:{locateFile:f=>'/media/scan/'+f}});});

/* "BIRCH LANE" → "Birch Lane". The barcode is all capitals */
const calm=t=>t.toLowerCase().replace(/(^|[\s'’.\-\/])(\p{L})/gu,(m,a,b)=>a+b.toUpperCase()).replace(/\bMc(\p{L})/gu,(m,a)=>'Mc'+a.toUpperCase()).replace(/\b(\d+)(St|Nd|Rd|Th)\b/g,(m,a,b)=>a+b.toLowerCase()).replace(/\b(Ne|Nw|Se|Sw|Po|Ii|Iii|Iv)\b/g,m=>m.toUpperCase());
function licenseOf(text){
  const at={};for(const l of String(text||'').split(/[\n\r\x1e]+/)){const m=/^(?:(?:ANSI |AAMVA).*?(?:DL|ID)|DL|ID)?(D[A-Z]{2})(.*)$/.exec(l.trim());if(m&&at[m[1]]==null)at[m[1]]=m[2].trim();}
  const get=(...k)=>{for(const x of k){const t=at[x];if(t&&!/^(none|unavl|unavailable)$/i.test(t))return t;}return '';};
  let last=get('DCS'),first=get('DAC'),middle=get('DAD');
  if(!first&&get('DCT')){const p=get('DCT').split(/[,\s]+/);first=p.shift();middle||=p.join(' ');}
  if(!last&&get('DAA')){const p=get('DAA').split(',').map(x=>x.trim());last=p[0];first||=p[1]||'';middle||=p[2]||'';}
  const b=get('DBB').replace(/\D/g,''),y=/^(19|20)/.test(b)&&+b.slice(4,6)<=12?[b.slice(0,4),b.slice(4,6),b.slice(6,8)]:[b.slice(4,8),b.slice(0,2),b.slice(2,4)];
  let street=calm(get('DAG')),apt=get('DAH');const s=/^(.*?)[,\s]+(?:apt\.?|apartment|unit|suite|ste|#)\s*#?\s*([\w-]+)$/i.exec(street);if(s){street=s[1];apt||=s[2];}
  const zip=get('DAK').replace(/\D/g,''),out={first:calm(first),middle:calm(middle.replace(/,/g,' ')),last:calm(last),dob:b.length===8&&!isNaN(Date.parse(y.join('-')))?y.join('-'):'',
    street,apt:apt.replace(/^(?:apt\.?|apartment|unit|suite|ste|#)\s*#?\s*/i,'').toUpperCase(),city:calm(get('DAI')),state:get('DAJ').toUpperCase().slice(0,2),zip:zip.length===9&&zip.slice(5)!=='0000'?zip.slice(0,5)+'-'+zip.slice(5):zip.slice(0,5)};
  for(const k in out)if(!out[k])delete out[k];
  return out.last&&out.first&&out.dob?out:null;}

async function readLicense(file){
  await loadScanner();
  const url=URL.createObjectURL(file);
  try{const i=new Image();i.src=url;await i.decode();
    /* a large photo reads best a little smaller; a small one at its own size */
    for(const side of [2400,1600,4000]){const k=Math.min(1,side/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement('canvas');c.width=Math.round(i.naturalWidth*k);c.height=Math.round(i.naturalHeight*k);const d=c.getContext('2d',{willReadFrequently:true});d.drawImage(i,0,0,c.width,c.height);
      const got=await ZXingWASM.readBarcodes(d.getImageData(0,0,c.width,c.height),{formats:['PDF417'],tryHarder:true,tryRotate:true,maxNumberOfSymbols:1,textMode:'Plain'});
      const l=got[0]&&got[0].isValid!==false&&licenseOf(got[0].text);if(l)return l;}
    return null;
  }finally{URL.revokeObjectURL(url);}}
if(typeof module!=='undefined'&&module.exports)module.exports={licenseOf};
