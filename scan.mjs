import * as pdfjs from './lib/pdf.min.mjs';
import {readInvoice} from './invoice.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./lib/pdf.worker.min.mjs',import.meta.url).href;
const asset=f=>new URL('./lib/'+f,import.meta.url).href;
export async function scanner(){const worker=await Tesseract.createWorker('eng',1,{workerPath:asset('worker.min.js'),corePath:asset('tesseract-core-lstm.wasm.js'),langPath:asset('')});await worker.setParameters({tessedit_pageseg_mode:'11'});return worker}
export async function scan(file,worker,receive,progress){
 const doc=await pdfjs.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,wasmUrl:asset("wasm/")}).promise;
 try{for(let i=1;i<=doc.numPages;i++){
  const source=file.name+' · p. '+i;
  progress(i,doc.numPages);
  const page=await doc.getPage(i),view=page.getViewport({scale:2.6}),c=document.createElement('canvas');
  c.width=view.width;c.height=view.height;
  await page.render({canvasContext:c.getContext('2d'),viewport:view}).promise;
  const image=c.toDataURL('image/jpeg',0.65);
  try{
   const {data}=await worker.recognize(c,{}, {blocks:true,text:true});
   const words=(data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words))).map(w=>({t:w.text,confidence:w.confidence,x:w.bbox.x0/c.width,y:(w.bbox.y0+w.bbox.y1)/2/c.height}));
   const kind=pageKind(data.text);
   if(kind==='invoice'){
    const invoice=await readInvoice(words,c,worker);
    const missing=[!invoice.number&&'Invoice No.',!invoice.address&&'Consignee (Name and Postal Address)'].filter(Boolean);
    const issue=missing.length?'Check the scan for '+missing.join(' and ')+'.':'';
    receive({source,image,kind,invoice,issue,text:[invoice.number,invoice.address].filter(Boolean).join('\n')},[]);
    c.width=c.height=0;page.cleanup();continue;
   }
   const parsed=parse(words,kind,source);
   await worker.setParameters({tessedit_pageseg_mode:'7'});
   for(const r of parsed.rows){
    const note=r.type==='Note';
    const cell=async(x1,x2,y,alphabet,pattern)=>{
     const crop=document.createElement('canvas'),h=.022;
     crop.width=Math.ceil(c.width*(x2-x1)*2);crop.height=Math.ceil(c.height*h*2);
     crop.getContext('2d').drawImage(c,c.width*x1,c.height*(y-h/2),c.width*(x2-x1),c.height*h,0,0,crop.width,crop.height);
     await worker.setParameters({tessedit_char_whitelist:alphabet});
     const result=(await worker.recognize(crop)).data.text.trim();
     return pattern.test(result)?result:'';
    };
    if(!r.line)r.line=await cell(note?.05:.15,note?.09:.19,r.y,'0123456789',/^\d+$/);
    if(!r.uom)r.uom=await cell(note?.46:.825,note?.51:.89,r.y,'ABCDEFGHIJKLMNOPQRSTUVWXYZ',/^(M|EA|PCE|KG|SET)$/);
    if(note&&r.count===''&&r.summaryY)r.count=await cell(.25,.296,r.summaryY,'0123456789',/^\d+$/);
    if(note&&r.ordered!==''&&Number(r.ordered)<Number(r.qty)+Number(r.remaining)){
     const value=await cell(.535,.64,r.y,'0123456789.,',/^\d[\d,]*\.\d{2}$/);if(value)r.ordered=Number(value.replaceAll(',',''));
    }
   }
   await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''});
   receive({source,image,kind,text:data.text,issue:parsed.issue},parsed.rows);
  }catch(e){receive({source,image,issue:'OCR failed. Review the scan and enter the rows. '+e.message},[])}
  c.width=c.height=0;page.cleanup();
 }}finally{await doc.destroy()}
}
function pageKind(text){
 const headings=[['invoice',/\bcustoms\s+invoice\b/i],['note',/\bdelivery\s+note\b/i],['packing',/\bpacking\s+list\b/i]];
 const matches=headings.filter(([,heading])=>heading.test(text));
 if(!matches.length&&/\bcustoms\b/i.test(text)&&/invoice\s+no\b/i.test(text)&&/consignee/i.test(text))return 'invoice';
 return matches.length===1?matches[0][0]:'unknown';
}
export function parse(words,kind,source){
 const note=kind==='note';
 if(!note&&kind!=='packing')return {rows:[],issue:'Could not identify a single document heading. Check this source page.'};
 const at=(x1,x2,y1,y2)=>words.filter(w=>w.x>=x1&&w.x<x2&&w.y>=y1&&w.y<y2);
 const delivery=at(.655,.809,.205,.26).find(w=>/^\d{7}$/.test(w.t))?.t||'';
 const anchors=at(note?.145:.245,note?.25:.385,.60,.91).filter(w=>/^\d{5,8}$/.test(w.t));
 const field=(x1,x2,y,rx)=>at(x1,x2,y-.008,y+.008).sort((a,b)=>Math.abs(a.y-y)-Math.abs(b.y-y)).find(w=>rx.test(w.t))?.t||'';
 const num=/^\d[\d,]*(\.\d+)?$/,number=(s)=>s===''?'':Number(s.replaceAll(',',''));
 const rows=anchors.map(w=>{
  const y=w.y,u=field(note?.455:.81,note?.54:.95,y,/^(EA|M|PCE|KG|SET)$/i).toUpperCase();
  const base={source,delivery,item:w.t,y,line:field(note?.043:.15,note?.098:.192,y,/^\d+$/),type:note?'Note':'Packing',uom:u};
  if(note){
   base.name=at(.245,.46,y-.006,y+.006).sort((a,b)=>a.x-b.x).map(a=>a.t).join(' ');
   const next=anchors.find(a=>a.y>y+.01);
   const details=at(.49,.60,y+.012,Math.min(next?.y||1,y+.15));
   base.hs=details.find(a=>/^\d{8}$/.test(a.t))?.t||'';
   base.alias=details.find(a=>/^\d{7}$/.test(a.t))?.t||'';
   base.origin=details.find(a=>/^[A-Z]{2}$/.test(a.t))?.t||'';
   const summary=at(.69,.77,.55,y-.008).filter(a=>num.test(a.t)).sort((a,b)=>b.y-a.y)[0];
   base.summaryY=summary?.y;
   return {...base,qty:number(field(.77,.87,y,num)),ordered:number(field(.53,.65,y,num)),remaining:number(field(.87,.97,y,num)),weight:summary?number(summary.t):'',count:summary?number(field(.24,.294,summary.y,num)):'',package:'',length:''};
  }
  const prev=at(.245,.39,.56,y-.005).filter(a=>/^\d{18}$/.test(a.t)).sort((a,b)=>b.y-a.y)[0];
  return {...base,qty:number(field(.70,.805,y,num)),package:prev?.t||'',weight:prev?number(field(.70,.805,prev.y,num)):'',length:prev?number(field(.44,.51,prev.y,num)):'',count:'',ordered:'',remaining:''};
 });
 return {rows,issue:!rows.length?'No item rows recognized. Check the source page.':!delivery?'Delivery number needs verification.':''};
}



