import {orderFields,itemLines} from './links.mjs';
import * as pdfjs from './lib/pdf.min.mjs';
import {readInvoice} from './invoice.mjs?v=totals1';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./lib/pdf.worker.min.mjs',import.meta.url).href;
const asset=f=>new URL('./lib/'+f,import.meta.url).href;
export async function scanner(){const worker=await Tesseract.createWorker('eng',1,{workerPath:asset('worker.min.js'),corePath:asset('tesseract-core-lstm.wasm.js'),langPath:asset('')});await worker.setParameters({tessedit_pageseg_mode:'11'});return worker}
// OCR must not wait for animation frames, which pause in hidden tabs.
async function renderPage(doc,index,intent='print'){
 const page=await doc.getPage(index);
 const viewport=page.getViewport({scale:2.6});
 const canvas=document.createElement('canvas');
 canvas.width=viewport.width;
 canvas.height=viewport.height;
 try{
  await page.render({canvasContext:canvas.getContext('2d'),viewport,intent}).promise;
  return canvas;
 }finally{page.cleanup()}
}
async function openPdf(file){
 return pdfjs.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,wasmUrl:asset("wasm/")}).promise;
}
async function preview(file,index){
 const doc=await openPdf(file);
 try{
  const canvas=await renderPage(doc,index,'display');
  return canvas.toDataURL('image/jpeg',.8);
 }finally{await doc.destroy()}
}
export async function scan(file,workers,receive,progress){
 const doc=await openPdf(file);
 const pool=Array.isArray(workers)?workers:[workers];
 // Bound memory to one active canvas per worker. Commit pages in source order.
 try{
  for(let first=1;first<=doc.numPages;first+=pool.length){
   const last=Math.min(doc.numPages,first+pool.length-1);
   progress(first,doc.numPages,last);
   const results=await Promise.all(pool.slice(0,last-first+1).map(async(worker,offset)=>{
    let result;
    await scanPage(file,doc,first+offset,worker,(page,lines)=>{result=[page,lines]});
    return result;
   }));
   for(const [page,lines] of results)receive(page,lines);
  }
 }finally{await doc.destroy()}
}
async function scanPage(file,doc,i,worker,receive){
  const source=file.name+' · p. '+i;
  let c;
  const image=()=>preview(file,i);
  try{
   c=await renderPage(doc,i);
   const {data}=await worker.recognize(c,{}, {blocks:true,text:true});
   const words=(data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words))).map(w=>({t:w.text,confidence:w.confidence,x:w.bbox.x0/c.width,y:(w.bbox.y0+w.bbox.y1)/2/c.height}));
   const kind=pageKind(data.text);
   if(kind==='invoice'){
    const invoice={...await readInvoice(words,c,worker),...orderFields(words,kind),items:await readItems(words,kind,c,worker)};
    const missing=[!invoice.number&&'Invoice No.',!invoice.address&&'Consignee (Name and Postal Address)'].filter(Boolean);
    const issue=missing.length?'Check the scan for '+missing.join(' and ')+'.':'';
    receive({source,image,kind,invoice,issue,text:[invoice.number,invoice.address].filter(Boolean).join('\n')},[]);
    return;
   }
   if(kind==='packing'){
    receive({source,kind},[]);
   }else if(kind==='note'){
    const delivery=readDeliveryNumber(words);
    receive({source,image,kind,text:delivery},[{source,delivery,...orderFields(words,kind),items:await readItems(words,kind,c,worker)}]);
   }else{
    receive({source,image,kind,issue:'Could not identify the document heading. Check this page.'},[]);
   }
  }catch(e){receive({source,image,issue:'OCR failed. Review the scan and enter the rows. '+e.message},[])}
  finally{if(c)c.width=c.height=0}

}
function pageKind(text){
 const headings=[['invoice',/\bcustoms\s+invoice\b/i],['note',/\bdelivery\s+note\b/i],['packing',/\bpacking\s+list\b/i]];
 const matches=headings.filter(([,heading])=>heading.test(text));
 if(!matches.length&&/\bcustoms\b/i.test(text)&&/invoice\s+no\b/i.test(text)&&/consignee/i.test(text))return 'invoice';
 return matches.length===1?matches[0][0]:'unknown';
}
function readDeliveryNumber(words){
 const inHeader=words.filter(w=>w.y<.4);
 for(const label of inHeader.filter(w=>/^delivery$/i.test(w.t))){
  const number=inHeader.find(w=>/^number[:.]?$/i.test(w.t)&&Math.abs(w.x-label.x)<.04&&w.y>=label.y-.002&&w.y<label.y+.035);
  if(!number)continue;
  const value=inHeader.filter(w=>/^\d+$/.test(w.t)&&Math.abs(w.x-label.x)<.035&&w.y>number.y&&w.y<number.y+.055).sort((a,b)=>a.y-b.y)[0];
  if(value)return value.t;
 }
 return inHeader.find(w=>w.x>=.655&&w.x<.809&&w.y>=.205&&w.y<.26&&/^\d{7}$/.test(w.t))?.t||'';
}

async function readItems(words,kind,canvas,worker){
 const items=itemLines(words,kind);
 async function field(left,right,y,alphabet,pattern){
  const region={left:Math.floor(canvas.width*left),top:Math.floor(canvas.height*(y-.009)),width:Math.ceil(canvas.width*(right-left)),height:Math.ceil(canvas.height*.018)};
  await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:alphabet});
  const value=(await worker.recognize(canvas,{rectangle:region})).data.text.trim();
  return pattern.test(value)?value:'';
 }
 try{
  for(const item of items){
   if(kind==='invoice'&&item.y&&!item.id)item.id=await field(.215,.30,item.y,'0123456789',/^\d+$/);
   if(!item.origin&&(item.y||item.originY)){
    const invoice=kind==='invoice';
    item.origin=await field(invoice ? .63 : .50,invoice ? .69 : .565,item.y||item.originY,'ABCDEFGHIJKLMNOPQRSTUVWXYZ',/^[A-Z]{2}$/);
   }
  }
  return items;
 }finally{await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''})}
}
