import {evaluate} from './checks.mjs';
import {download} from './export.mjs';
import {invoiceHeaders} from './invoice.mjs';
const $=id=>document.getElementById(id),el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text??''});
let rows=[],pages=[],tab='findings',busy=false,example=false;
const fields={type:'Document',delivery:'Delivery no',line:'Line',item:'Item number',qty:'Quantity',uom:'UOM',ordered:'Ordered',remaining:'Remaining',package:'Package ID / SSCC',count:'Package count',weight:'Gross kg',length:'Package length (m)',source:'Source page'};
function table(headers){const t=el('table'),tr=t.createTHead().insertRow();headers.forEach(h=>tr.append(el('th',h)));$('panel').append(t);return t.createTBody()}
function button(label,fn){const b=el('button',label);b.onclick=fn;return b}
function render(){
 const report=evaluate(rows,pages);$('panel').replaceChildren();
 $('pairs').textContent=report.pairs;$('exact').textContent=report.exact;$('review').textContent=report.findings.filter(f=>f.level==='Review').length;
 $('export').disabled=busy||(!rows.length&&!pages.length);
 $('invoice-xlsx').disabled=busy||!pages.some(p=>p.kind==='invoice');
 $('notes-xlsx').disabled=busy||!rows.some(r=>r.type==='Note');
 document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 if(tab==='findings'){
  if(!report.findings.length){const p=el('p','Import PDFs or load the example to see delivery and packing checks.');p.className='empty';$('panel').append(p);return}
  const body=table(['Result','Document / item','Finding','Evidence','Source pages']);
  report.findings.sort((a,b)=>(a.level!=='Review')-(b.level!=='Review')).forEach(f=>{const r=body.insertRow(),badge=el('span',f.level);badge.className='tag '+(f.level==='Review'?'warn':'');r.insertCell().append(badge);[f.reference||[f.delivery,f.item].filter(Boolean).join(' / ')||'—',f.title,f.detail,f.source].forEach(v=>r.insertCell().textContent=v)});
 }else if(tab==='records'){
  $('panel').append(button('Add extracted row',()=>{rows.push({type:'Note',source:pages[0]?.source||'Manual entry'});render()}));
  const b=table([...Object.values(fields),'']);rows.forEach((r,i)=>{const tr=b.insertRow();Object.keys(fields).forEach(k=>{const input=el(k==='type'?'select':'input');if(k==='type')for(const t of ['Note','Packing'])input.append(el('option',t));input.value=r[k]??'';input.setAttribute('aria-label',fields[k]+' row '+(i+1));input.onchange=()=>{r[k]=input.value.trim();render()};tr.insertCell().append(input)});tr.insertCell().append(button('Remove',()=>{rows.splice(i,1);render()}))});
 }else{
  if(!pages.length)$('panel').append(el('p',example?'The example uses illustrative rows. Import PDFs to inspect scans.':'Imported pages appear here.'));
  pages.forEach(pg=>{const d=el('details');d.append(el('summary',(pg.kind==='invoice'?'Customs invoice · ':'')+pg.source+(pg.issue?' · Review required':'')));if(pg.issue){d.append(el('p',pg.issue),button('Mark page reviewed',()=>{pg.issue='';render()}))}if(pg.image){const im=el('img');im.src=pg.image;im.alt=pg.source;d.append(im)}d.append(el('pre',pg.text||''));$('panel').append(d)});
 }
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render()});
$('demo').onclick=()=>{
 if((rows.length||pages.length)&&!example&&!confirm('Replace this review with example data?'))return;
 rows=[];pages=[];example=true;$('analysis-progress').hidden=true;
 for(const [delivery,item,qty,ordered,remaining,unit,parts,len] of [['EX-101','A100',24,24,0,'EA',[24],0],['EX-102','B200',867.3,873.2,5.9,'M',[40,40,40,27],5.9],['EX-103','C300',736,3000,0,'EA',[736],0]]){
 const key={delivery,item,line:'1'};rows.push({...key,type:'Note',qty,ordered,remaining,uom:unit,count:parts.length,weight:parts.length*10,source:'Example note '+delivery});
 parts.forEach((q,i)=>rows.push({...key,type:'Packing',qty:q,uom:'EA',weight:10,length:len,package:String(i+1),source:'Example packing list '+delivery}));
 }tab='findings';$('status').textContent='Illustrative example · 3 deliveries';render()
};
async function ingest(files,kind){
 if(busy||!files.length)return;busy=true;$('invoice-files').disabled=$('files').disabled=$('demo').disabled=true;
 if(example){example=false;rows=[];pages=[]}render();let worker;
 const bar=$('page-progress'),box=$('analysis-progress'),count=$('page-count');
 let processed=0,errors=0;
 box.hidden=false;bar.hidden=false;bar.style.display='block';bar.removeAttribute('value');count.textContent='Preparing PDF analysis…';$('status').textContent='Starting OCR…';
 try{
  const {scan,scanner}=await import('./scan.mjs');$('status').textContent='Starting OCR…';worker=await scanner();
  for(const [index,file] of files.entries()){
   const label='File '+(index+1)+' of '+files.length+' · '+file.name;
   $('status').textContent='Opening '+label;bar.removeAttribute('value');count.textContent='Counting pages…';
   if(!/\.pdf$/i.test(file.name)){errors++;pages.push({source:file.name,kind,issue:'Unsupported file. Choose a PDF.'});continue}
   try{await scan(file,worker,(pg,lines)=>{
    pages.push({...pg,kind});rows.push(...lines);processed++;bar.value++;
    if(pg.issue?.startsWith('OCR failed.'))errors++;
    count.textContent=bar.value+' of '+bar.max+' pages processed';render();
   },(page,total)=>{
    bar.max=total;bar.value=page-1;count.textContent=(page-1)+' of '+total+' pages processed';
    $('status').textContent=label+' · Analyzing page '+page+' of '+total;
   },kind)}catch(e){errors++;pages.push({source:file.name,kind,issue:'Could not finish reading this PDF. '+e.message})}
  }
  tab=kind==='invoice'?'pages':'findings';
  $('status').textContent=errors?'Analysis finished with errors. Check Source pages.':'Analysis complete. Results are ready.';
  bar.hidden=Boolean(errors);bar.style.display=errors?'none':'block';
  count.textContent=processed+' '+(processed===1?'page':'pages')+' processed across this upload.';
 }catch(e){box.hidden=true;$('status').textContent='OCR could not start. '+e.message}finally{if(worker)await worker.terminate();busy=false;$('invoice-files').disabled=$('files').disabled=$('demo').disabled=false;$('files').value=$('invoice-files').value='';render()}
}
for(const [input,zone,kind] of [['files','drop','delivery'],['invoice-files','invoice-drop','invoice']]){
 $(input).onchange=e=>ingest([...e.target.files],kind);
 $(zone).ondragover=e=>e.preventDefault();
 $(zone).ondrop=e=>{e.preventDefault();ingest([...e.dataTransfer.files],kind)};
}
$('invoice-xlsx').onclick=()=>{
 const invoices=pages.filter(p=>p.kind==='invoice');
 download([['Invoice lines',[invoiceHeaders,...invoices.flatMap(p=>p.invoiceLines||[])]],
 ['Source pages',[['Page','Extracted lines','Review note','OCR text'],...invoices.map(p=>[p.source,p.invoiceLines?.length||0,p.issue||'',p.text||''])]]],'Customs invoice lines.xlsx');
};
$('notes-xlsx').onclick=()=>{
 const keys=['delivery','line','item','name','qty','uom','ordered','remaining','count','weight','origin','hs','alias','source'];
 const labels={...fields,name:'Item name',origin:'Country of origin',hs:'HS code',alias:'Alias number'};
 const notes=rows.filter(r=>r.type==='Note');
 download([['Delivery notes',[keys.map(k=>labels[k]),...notes.map(r=>keys.map(k=>r[k]??''))]]],'Delivery notes.xlsx');
};
$('export').onclick=()=>{
 const {findings,pairs,exact}=evaluate(rows,pages);
 const ordered=[...findings].sort((a,b)=>(a.level!=='Review')-(b.level!=='Review')||a.title.localeCompare(b.title));
 const counts=new Map();
 for(const {level,title} of ordered){
  if(!counts.has(level))counts.set(level,new Map());
  const checks=counts.get(level);
  checks.set(title,(checks.get(title)||0)+1);
 }
 const summary=[
  ['Review summary','Count'],
  ['Document pairs',pairs],
  ['Total findings',findings.length],
  ['Needs review',findings.filter(f=>f.level==='Review').length],
  ['Exact quantity matches',exact],
  [],['Finding type','Count','Result']
 ];
 for(const [level,checks] of counts){
  for(const [title,count] of checks)summary.push([title,count,level]);
 }
 if(!findings.length)summary.push(['No findings in this review',0]);
 const tabs=[
  ['Summary',summary],
  ['Findings',[['Result','Check','Delivery no','Item number','Invoice / article','Evidence','Sources'],
   ...ordered.map(f=>[f.level,f.title,f.delivery,f.item,f.reference||'',f.detail,f.source])]],
  ['Extracted rows',[Object.values(fields),...rows.map(r=>Object.keys(fields).map(k=>r[k]??''))]]
 ];
 const invoices=pages.filter(pg=>pg.kind==='invoice');
 if(invoices.length)tabs.push(['Customs invoice pages',[['Source page','OCR text','Review note'],...invoices.map(pg=>[pg.source,pg.text||'',pg.issue||''])]]);
 download(tabs);
};
render();
