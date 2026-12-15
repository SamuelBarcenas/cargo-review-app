import {checkUpload,recordUpload,loadHistory} from './history.mjs?v=653c01a';
import {deliveryGroups,matchDelivery,itemReport,deliveryLinks,unmatchedRecords} from './links.mjs?v=invoice-2';
import {openOgl,matchOgl,buildOgl} from './ogl.mjs?v=ogl-merge-4';
import {evaluate} from './checks.mjs';
import {download} from './export.mjs';
import {invoiceHeaders,invoiceSheet} from './invoice.mjs';
const $=id=>document.getElementById(id),el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text??''});
let activePdfs=[],rows=[],pages=[],tab='findings',busy=false,example=false;
let ogl=null,oglBusy=false,oglMessage='';
let revision=0;
function invalidateWorkbook(){
 revision++;
 const link=$('ogl-save');
 if(link.hasAttribute('href')){
  const previous=link.href;
  link.removeAttribute('href');
  setTimeout(()=>URL.revokeObjectURL(previous),30000);
 }
 $('ogl-ready').hidden=true;
}
function review(){
 const report=evaluate(rows,pages);
 for(const [delivery,number] of deliveryLinks(rows,pages,ogl)){
  if(!number)report.findings.push({level:'Review',title:ogl?.counts.has(delivery)?'OGL matched · review invoice':'Invoice link needs review',reference:delivery,detail:matchDelivery(rows.filter(r=>r.delivery===delivery),pages,ogl).reason,source:rows.filter(r=>r.delivery===delivery).map(r=>r.source).join(' / ')});
 }
 if(ogl)report.findings.push(...matchOgl(ogl,rows).findings);
 return report;
}
$('ogl-file').onchange=async e=>{
 const file=e.target.files[0];
 if(!file)return;
 oglBusy=true;render();
 let entry;
 try{
  entry=await checkUpload(file,'OGL Excel');
  if(!entry)return;
  oglMessage='Reading workbook…';render();
  const loaded=await openOgl(file);
  invalidateWorkbook();
  ogl=loaded;
  $('ogl-name').textContent=file.name;
  oglMessage='';
  await recordUpload(entry,'Completed');
 }catch(error){
  oglMessage='Could not load '+file.name+'. '+error.message+(ogl?' Still using '+ogl.file.name+'.':'');
  if(entry)await recordUpload(entry,'Failed');
 }
 finally{oglBusy=false;e.target.value='';render()}
};
$('ogl-download').onclick=async()=>{
 if(busy||oglBusy||!ogl)return;
 if(!$('ogl-ready').hidden){$('ogl-save').click();return}
 const started=revision;
 oglBusy=true;oglMessage='Preparing matched workbook…';render();
 try{
  const match=matchOgl(ogl,rows);
  const links=deliveryLinks(rows,pages,ogl);
  const addresses=invoiceAddresses();
  const reasons=new Map();
  for(const [key,notes] of deliveryGroups(rows))reasons.set(key,matchDelivery(notes,pages,ogl).reason);
  const blob=await buildOgl(ogl,match,links,unmatchedRecords(rows,pages,links,match.matches,addresses),addresses,reasons);
  if(started!==revision){
   oglMessage='The review changed. Select Download matched OGL to generate the updated file.';
   return;
  }
  const link=$('ogl-save');
  link.href=URL.createObjectURL(blob);
  link.download=ogl.file.name.replace(/(?: - matched)*\.xlsx$/i,'')+' - matched.xlsx';
  $('ogl-ready').hidden=false;
  oglMessage='';
  link.click();
 }
 catch(error){oglMessage='Download failed. '+error.message}
 finally{oglBusy=false;render()}
};
function invoiceAddresses(){
 return new Map(invoiceSheet(pages)[1].slice(1).filter(([number])=>number));
}
function noteSheet(){
 const addresses=invoiceAddresses();
 return ['Delivery notes',[['Delivery number',...invoiceHeaders],...Array.from(deliveryLinks(rows,pages,ogl),([delivery,number])=>[delivery,number,addresses.get(number)||''])]];
}
function invoiceFor(row){
 return matchDelivery(row.delivery?rows.filter(r=>r.delivery===row.delivery):[row],pages,ogl).number;
}
function combinedSheets(){
 const sheet=itemReport(rows,pages,invoiceAddresses(),ogl);
 if(ogl){
  const [header,...items]=sheet[1];
  header.push('OGL column I');
  for(const row of items){
   const delivery=row[2];
   row.push(delivery?(ogl.counts.has(delivery)?'Matched':'Missing from OGL'):'');
  }
 }
 return [sheet];
}
function table(headers){const t=el('table'),tr=t.createTHead().insertRow();headers.forEach(h=>tr.append(el('th',h)));$('panel').append(t);return t.createTBody()}
function button(label,fn){const b=el('button',label);b.onclick=fn;return b}
function render(){
 const match=ogl?matchOgl(ogl,rows):null;
 $('ogl-status').textContent=oglMessage||(ogl?match.matches.size+' of '+match.total+' delivery numbers found in OGL column I · '+match.matchedRows+' OGL rows matched.':'');
 $('ogl-file').disabled=oglBusy;
 const hasRecords=rows.length||pages.some(p=>p.invoice);
 $('ogl-download').disabled=busy||oglBusy||!ogl||!hasRecords;
 if(!oglMessage&&!busy&&!oglBusy){
  if(ogl&&!hasRecords)$('ogl-status').textContent='Upload a shipment PDF with readable invoices or delivery notes to enable the download.';
  if(!ogl&&hasRecords)$('ogl-status').textContent='Upload an original or previously matched OGL workbook to enable the download.';
 }
 const report=review();$('panel').replaceChildren();
 $('pairs').textContent=invoiceSheet(pages)[1].length-1;$('exact').textContent=noteSheet()[1].length-1;$('review').textContent=report.findings.filter(f=>f.level==='Review').length;
 $('export').disabled=busy||(!rows.length&&!pages.length);
 $('combined-xlsx').disabled=busy||(!pages.length&&!rows.length);
 $('invoice-xlsx').disabled=busy||!pages.some(p=>p.kind==='invoice');
 $('notes-xlsx').disabled=busy||noteSheet()[1].length===1;
 document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 $('panel').hidden=tab==='history';
 $('history-view').hidden=tab!=='history';
 if(tab==='history')return;
 if(tab==='findings'){
  if(!report.findings.length){const p=el('p',pages.length||rows.length?'No findings to review.':'Upload a PDF or load the example to see findings.');p.className='empty';$('panel').append(p);return}
  const body=table(['Result','Document','Finding','Evidence','Source pages']);
  report.findings.sort((a,b)=>(a.level!=='Review')-(b.level!=='Review')).forEach(f=>{const r=body.insertRow(),badge=el('span',f.level);badge.className='tag '+(f.level==='Review'?'warn':'');r.insertCell().append(badge);[f.reference||'—',f.title,f.detail,f.source].forEach(v=>r.insertCell().textContent=v)});
 }else if(tab==='records'){
  $('panel').append(button('Add delivery note',()=>{invalidateWorkbook();rows.push({source:'Manual entry',delivery:''});render()}));
  const numbers=invoiceSheet(pages)[1].slice(1).map(([number])=>number).filter(Boolean);
  if(rows.some(r=>r.delivery&&!invoiceFor(r)))$('panel').append(el('p','Select an invoice for each unassigned delivery to include it in an invoice group.'));
  const body=table(['Delivery number','Invoice No.','Order number','Customer order number','Source page','']);
  rows.forEach((row,index)=>{
   const tr=body.insertRow(),input=el('input');
   input.value=row.delivery;
   input.setAttribute('aria-label','Delivery number, row '+(index+1));
   input.onchange=()=>{invalidateWorkbook();row.delivery=input.value.trim();delete row.invoiceNumber;render()};
   tr.insertCell().append(input);
   const select=el('select');
   select.append(new Option('Unassigned',''));
   numbers.forEach(number=>select.append(new Option(number,number)));
   select.value=invoiceFor(row);
   select.setAttribute('aria-label','Invoice for delivery row '+(index+1));
   select.onchange=()=>{
    invalidateWorkbook();
    for(const other of rows)if(other===row||(row.delivery&&other.delivery===row.delivery))other.invoiceNumber=select.value;
    render();
   };
   tr.insertCell().append(select);
   tr.insertCell().textContent=row.order||'';
   tr.insertCell().textContent=row.customerOrder||'';
   tr.insertCell().textContent=row.source;
   tr.insertCell().append(button('Remove',()=>{invalidateWorkbook();rows.splice(index,1);render()}));
  });
 }else{
  if(!pages.length)$('panel').append(el('p',example?'The example uses illustrative rows. Import PDFs to inspect scans.':'Imported pages appear here.'));
  pages.forEach(pg=>{const d=el('details');d.append(el('summary',(({invoice:'Customs invoice',note:'Delivery note',packing:'Packing list'}[pg.kind]||'Unclassified')+' · ')+pg.source+(pg.issue?' · Review required':'')));if(pg.issue){d.append(el('p',pg.issue),button('Mark page reviewed',()=>{pg.issue='';render()}))}if(pg.image){const im=el('img');im.src=pg.image;im.alt=pg.source;d.append(im)}d.append(el('pre',pg.text||''));$('panel').append(d)});
 }
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render();if(tab==='history')loadHistory()});
$('pdf-history').onclick=()=>{
 $('history-kind').value='Shipment PDF';
 $('history-search').value='';
 $('history-kind').dispatchEvent(new Event('change'));
 document.querySelector('[data-tab="history"]').click();
 $('history-view').scrollIntoView({block:'start'});
};
$('demo').onclick=()=>{
 if((rows.length||pages.length)&&!example&&!confirm('Replace this review with example data?'))return;
 invalidateWorkbook();
 activePdfs=[];$('shipment-names').replaceChildren();rows=[];pages=[];example=true;$('analysis-progress').hidden=true;
 const batch=Symbol();
 pages.push({kind:'invoice',batch,source:'Example invoice',invoice:{order:'1381000',number:'000123456789012345',address:'Example Warehouse, 10 Harbor Road'}});
 for(const delivery of ['1000001','1000002','1000003']){
  rows.push({delivery,batch,order:'1381000',source:'Example note '+delivery});
 }
tab='findings';$('status').textContent='Illustrative example · 3 deliveries';render()
};
async function ingest(files){
 if(busy||!files.length)return;busy=true;$('files').disabled=$('demo').disabled=true;
 let worker;
 const bar=$('page-progress'),box=$('analysis-progress'),count=$('page-count');
 let processed=0,errors=0,skipped=0;
 box.hidden=false;bar.hidden=false;bar.style.display='block';bar.removeAttribute('value');count.textContent='Preparing PDF analysis…';$('status').textContent='Starting OCR…';
 try{
  const {scan,scanner}=await import('./scan.mjs');
  for(const [index,file] of files.entries()){
   const label='File '+(index+1)+' of '+files.length+' · '+file.name;
   $('status').textContent='Opening '+label;bar.removeAttribute('value');count.textContent='Counting pages…';
   if(!/\.pdf$/i.test(file.name)){errors++;pages.push({source:file.name,issue:'Unsupported file. Choose a PDF.'});continue}
   const entry=await checkUpload(file,'Shipment PDF',activePdfs);
   if(!entry){skipped++;continue}
   invalidateWorkbook();
   if(example){example=false;rows=[];pages=[]}
   const badge=el('div',file.name+' · '+entry.action+' · Processing');
   $('shipment-names').append(badge);
   const pendingPages=[],pendingRows=[];
   const before=processed,priorErrors=errors;
   const batch=Symbol();
   try{
    worker??=await scanner();
    await scan(file,worker,(pg,lines)=>{
    if(pg.kind!=='packing')pendingPages.push({...pg,batch});pendingRows.push(...lines.map(row=>({...row,batch})));processed++;bar.value++;
    if(pg.issue?.startsWith('OCR failed.'))errors++;
    count.textContent=bar.value+' of '+bar.max+' pages processed';render();
   },(page,total)=>{
    bar.max=total;bar.value=page-1;count.textContent=(page-1)+' of '+total+' pages processed';
    $('status').textContent=label+' · Analyzing page '+page+' of '+total;
   })}catch(e){errors++;pendingPages.push({batch,source:file.name,issue:'Could not finish reading this PDF. '+e.message})}
   const pageCount=processed-before;
   const outcome=errors===priorErrors?'Completed':pageCount?'Partial':'Failed';
   const old=entry.previousBatch;
   if(old&&outcome!=='Completed'){
    badge.textContent=file.name+' · Replacement failed. Previous results retained.';
   }else{
    if(old){
     pages=pages.filter(p=>p.batch!==old);
     rows=rows.filter(r=>r.batch!==old);
     activePdfs.find(e=>e.batch===old).badge.remove();
     activePdfs=activePdfs.filter(e=>e.batch!==old);
    }
    pages.push(...pendingPages);
    rows.push(...pendingRows);
    badge.textContent=file.name+' · '+entry.action+' · '+outcome;
    activePdfs.push({name:file.name,fingerprint:entry.fingerprint,batch,badge,time:Date.now(),status:outcome});
   }
   await recordUpload(entry,outcome,pageCount);
  }
  if(skipped===files.length){
   box.hidden=true;
   $('status').textContent='Duplicate upload skipped.';
   return;
  }
  if(tab!=='history')tab='findings';
  $('status').textContent=errors?'Analysis finished with errors. Check Source pages.':'Analysis complete. Results are ready.';
  if(rows.some(row=>row.delivery&&!invoiceFor(row)))$('status').textContent+=' Review invoice assignments under Extracted rows.';
  bar.hidden=Boolean(errors);bar.style.display=errors?'none':'block';
  count.textContent=processed+' '+(processed===1?'page':'pages')+' processed across this upload.'+(skipped?' Duplicates skipped: '+skipped:'');
 }catch(e){box.hidden=true;$('status').textContent='OCR could not start. '+e.message}finally{
  busy=false;
  $('files').disabled=$('demo').disabled=false;
  $('files').value='';
  render();
  try{await worker?.terminate()}catch(error){console.warn('OCR cleanup failed',error)}
 }
}
$('files').onchange=e=>ingest([...e.target.files]);
$('drop').ondragover=e=>e.preventDefault();
$('drop').ondrop=e=>{e.preventDefault();ingest([...e.dataTransfer.files])};
$('combined-xlsx').onclick=()=>download(combinedSheets(),'Invoices and deliveries.xlsx');
$('invoice-xlsx').onclick=()=>{
 download([invoiceSheet(pages)],'Customs invoices.xlsx');
};
$('notes-xlsx').onclick=()=>{
 download([noteSheet()],'Delivery notes.xlsx');
};
$('export').onclick=()=>{
 const {findings}=review();
 const ordered=[...findings].sort((a,b)=>(a.level!=='Review')-(b.level!=='Review')||a.title.localeCompare(b.title));
 const counts=new Map();
 for(const {level,title} of ordered){
  if(!counts.has(level))counts.set(level,new Map());
  const checks=counts.get(level);
  checks.set(title,(checks.get(title)||0)+1);
 }
 const summary=[
  ['Review summary','Count'],
  ['Customs invoices',invoiceSheet(pages)[1].length-1],
  ['Total findings',findings.length],
  ['Needs review',findings.filter(f=>f.level==='Review').length],
  ['Delivery numbers',noteSheet()[1].length-1],
  [],['Finding type','Count','Result']
 ];
 for(const [level,checks] of counts){
  for(const [title,count] of checks)summary.push([title,count,level]);
 }
 if(!findings.length)summary.push(['No findings in this review',0]);
 const tabs=[
  ['Summary',summary],
  ['Findings',[['Result','Finding','Document','Evidence','Source pages'],
   ...ordered.map(f=>[f.level,f.title,f.reference||'',f.detail,f.source])]],
  noteSheet()
 ];
 if(pages.some(pg=>pg.invoice))tabs.push(invoiceSheet(pages));
 download(tabs);
};
render();
