import {checkUpload,recordUpload,loadHistory} from './history.mjs?v=reset1';
import {deliveryGroups,matchDelivery,itemReport,unmatchedRecords} from './links.mjs?v=source2';
import {openOgl,matchOgl,buildOgl} from './ogl.mjs?v=lineamount1';
import {evaluate} from './checks.mjs';
import {download} from './export.mjs?v=english-flags1';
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
function analyzeDeliveries(){
 const results=new Map();
 for(const [key,notes] of deliveryGroups(rows)){
  results.set(key,{...matchDelivery(notes,pages,ogl),notes});
 }
 return results;
}
function review(results=analyzeDeliveries(),match=ogl&&matchOgl(ogl,rows)){
 const report=evaluate(rows,pages);
 for(const [delivery,result] of results){
  if(result.conflict){
   report.findings.push({level:'Review',title:'Invoice numbers differ',reference:delivery,detail:result.display,source:result.notes.map(r=>r.source).join(' / ')});
   continue;
  }
  if(result.number)continue;
  report.findings.push({level:'Review',title:match?.matches.has(delivery)?'OGL matched · review invoice':'Invoice link needs review',
   reference:delivery,detail:result.reason,source:result.notes.map(r=>r.source).join(' / ')});
 }
 if(match)report.findings.push(...match.findings);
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
  const links=new Map();
  const addresses=invoiceAddresses();
  const results=analyzeDeliveries();
  for(const [key,result] of results){
   links.set(key,result.number);
  }
  const blob=await buildOgl(ogl,match,links,unmatchedRecords(rows,pages,links,match.matches,addresses),addresses,results,{files:activePdfs,pages,rows});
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
 return ['Delivery notes',[['Delivery number',...invoiceHeaders,'Invoice match','Match or review reason'],
  ...Array.from(analyzeDeliveries(),([delivery,r])=>[delivery,r.display,r.address||addresses.get(r.number)||'',r.agrees,r.reason])]];
}
function attachPreview(details,pg){
 const message=el('p');
 details.append(message);
 let request=0;
 details.ontoggle=async()=>{
  const current=++request;
  message.replaceChildren();
  if(!details.open)return;
  message.textContent='Loading source page…';
  try{
   const image=el('img');
   image.alt=pg.source;
   image.src=await pg.image();
   if(current===request)message.replaceChildren(image);
  }catch{
   if(current===request)message.textContent='Could not reopen this page. Check the original PDF.';
  }
 };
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
 $('ogl-status').textContent=oglMessage||(ogl?match.matches.size+' of '+match.total+' delivery numbers found in OGL column I · '+match.matchedRows+' OGL rows matched.'+(ogl.hasLineAmount?'':' Totals unavailable. Column M must be headed Line Amount. Delivery matching is still available.'):'');
 $('ogl-file').disabled=oglBusy;
 const hasRecords=rows.length||pages.some(p=>p.invoice);
 $('ogl-download').disabled=busy||oglBusy||!ogl||!hasRecords;
 if(!oglMessage&&!busy&&!oglBusy){
  if(ogl&&!hasRecords)$('ogl-status').textContent='Upload a shipment PDF with readable invoices or delivery notes to enable the download.';
  if(!ogl&&hasRecords)$('ogl-status').textContent='Upload an original or previously matched OGL workbook to enable the download.';
 }
 const results=analyzeDeliveries();
 const report=review(results,match);$('panel').replaceChildren();
 $('pairs').textContent=invoiceSheet(pages)[1].length-1;$('exact').textContent=results.size;$('review').textContent=report.findings.filter(f=>f.level==='Review').length;
 $('export').disabled=busy||(!rows.length&&!pages.length);
 $('combined-xlsx').disabled=busy||(!pages.length&&!rows.length);
 $('invoice-xlsx').disabled=busy||!pages.some(p=>p.kind==='invoice');
 $('notes-xlsx').disabled=busy||!results.size;
 document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 $('panel').hidden=tab==='history';
 $('history-view').hidden=tab!=='history';
 $('history-actions').disabled=busy||oglBusy;
 if(tab==='history')return;
 if(tab==='findings'){
  if(!report.findings.length){const p=el('p',pages.length||rows.length?'No findings to review.':'Upload a PDF or load the example to see findings.');p.className='empty';$('panel').append(p);return}
  const body=table(['Result','Document','Finding','Evidence','Source pages']);
  report.findings.sort((a,b)=>(a.level!=='Review')-(b.level!=='Review')).forEach(f=>{const r=body.insertRow(),badge=el('span',f.level);badge.className='tag '+(f.level==='Review'?'warn':'');r.insertCell().append(badge);[f.reference||'—',f.title,f.detail,f.source].forEach(v=>r.insertCell().textContent=v)});
 }else if(tab==='records'){
  $('panel').append(button('Add delivery note',()=>{invalidateWorkbook();rows.push({source:'Manual entry',delivery:''});render()}));
  const numbers=invoiceSheet(pages)[1].slice(1).map(([number])=>number).filter(Boolean);
  if(rows.some(r=>r.delivery&&!results.get(r.delivery)?.number))$('panel').append(el('p','Select an invoice for each unassigned delivery to include it in an invoice group.'));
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
   select.value=results.get(row.delivery)?.number||'';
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
  pages.forEach(pg=>{const d=el('details');d.append(el('summary',(({invoice:'Customs invoice',note:'Delivery note',packing:'Packing list'}[pg.kind]||'Unclassified')+' · ')+pg.source+(pg.issue?' · Review required':'')));if(pg.issue){d.append(el('p',pg.issue),button('Mark page reviewed',()=>{pg.issue='';render()}))}if(pg.image)attachPreview(d,pg);d.append(el('pre',pg.text||''));$('panel').append(d)});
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
 if(busy||!files.length)return;busy=true;$('files').disabled=$('folder').disabled=$('demo').disabled=true;
 render();
 const workers=[];
 const bar=$('page-progress'),box=$('analysis-progress'),count=$('page-count');
 let processed=0,errors=0,skipped=0;
 const overall=$('batch-progress');
 overall.max=files.length;
 overall.value=0;
 overall.hidden=files.length===1;
 box.hidden=false;bar.hidden=false;bar.style.display='block';bar.removeAttribute('value');count.textContent='Preparing PDF analysis…';$('status').textContent='Starting OCR…';
 try{
  const [{scan,scanner}]=await Promise.all([import('./scan.mjs?v=background1'),loadHistory()]);
  for(const [index,file] of files.entries()){
   $('batch-progress').value=index;
   const label='File '+(index+1)+' of '+files.length+' · '+file.name;
   $('status').textContent='Opening '+label;bar.removeAttribute('value');count.textContent='Counting pages…';
   if(!/\.pdf$/i.test(file.name)){errors++;pages.push({source:file.name,issue:'Unsupported file. Choose a PDF.'});continue}
   let entry;
   try{entry=await checkUpload(file,'Shipment PDF',activePdfs)}
   catch(error){
    errors++;
    pages.push({source:file.name,issue:'Could not read file. '+error.message});
    continue;
   }
   if(!entry){skipped++;continue}
   invalidateWorkbook();
   if(example){example=false;rows=[];pages=[]}
   const badge=el('div',file.name+' · '+entry.action+' · Processing');
   $('shipment-names').append(badge);
   const pendingPages=[],pendingRows=[];
   const before=processed,priorErrors=errors;
   const batch=Symbol();
   try{
    if(!workers.length){
     workers.push(await scanner());
     if(files.length>1&&navigator.hardwareConcurrency>=4&&(navigator.deviceMemory??4)>=4){
      try{workers.push(await scanner())}catch{ /* Continue with the first worker. */ }
     }
    }
    await scan(file,workers,(pg,lines)=>{
    if(pg.kind!=='packing')pendingPages.push({...pg,batch});pendingRows.push(...lines.map(row=>({...row,batch})));processed++;bar.value++;
    if(pg.issue?.startsWith('OCR failed.'))errors++;
    count.textContent=bar.value+' of '+bar.max+' pages in this PDF · '+processed+' pages in batch';
   },(page,total,last=page)=>{
    bar.max=total;bar.value=page-1;count.textContent=(page-1)+' of '+total+' pages in this PDF · '+processed+' pages in batch';
    $('status').textContent=label+' · Analyzing '+(last===page?'page '+page:'pages '+page+'–'+last)+' of '+total;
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
  overall.value=files.length;
  if(skipped===files.length){
   box.hidden=true;
   $('status').textContent='Duplicate upload skipped.';
   return;
  }
  if(tab!=='history')tab='findings';
  $('status').textContent=errors?'Analysis finished with errors. Check Source pages.':'Analysis complete. Results are ready.';
  if([...analyzeDeliveries().values()].some(result=>!result.number))$('status').textContent+=' Review invoice assignments under Extracted rows.';
  bar.hidden=Boolean(errors);bar.style.display=errors?'none':'block';
  count.textContent=files.length+(files.length===1?' file':' files')+' checked · '+processed+' '+(processed===1?'page':'pages')+' processed across this upload.'+(skipped?' Duplicates skipped: '+skipped:'');
 }catch(e){box.hidden=true;$('status').textContent='OCR could not start. '+e.message}finally{
  busy=false;
  $('files').disabled=$('folder').disabled=$('demo').disabled=false;
  $('files').value='';
  render();
  await Promise.allSettled(workers.map(async worker=>worker.terminate()));
 }
}
$('files').onchange=e=>ingest([...e.target.files]);
const folder=$('folder');
$('folder-label').hidden=!('webkitdirectory' in folder);
folder.onchange=()=>{
 const selected=[...folder.files];
 folder.value='';
 if(!selected.length)return;
 const pdfs=selected.filter(file=>/\.pdf$/i.test(file.name));
 if(!pdfs.length){
  $('status').textContent='No PDFs found in this folder or its subfolders. Choose another folder.';
  return;
 }
 // Keep relative paths in history and source references for repeated filenames.
 const order=new Intl.Collator(undefined,{numeric:true});
 pdfs.sort((a,b)=>order.compare(a.webkitRelativePath,b.webkitRelativePath));
 ingest(pdfs.map(file=>new File([file],file.webkitRelativePath||file.name,
  {type:'application/pdf',lastModified:file.lastModified})));
};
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
 const results=analyzeDeliveries();
 const {findings}=review(results);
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
  ['Delivery numbers',results.size],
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
