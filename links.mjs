export function orderFields(words,kind){
 const invoice=kind==='invoice';
 // Header cells on the customs invoice and Delivery Note - Package forms.
 const cells=invoice?[[.57,.71,.099,.129],[.71,.97,.126,.151]]:[[.52,.655,.207,.25],[.655,.80,.252,.291]];
 const values=cells.map(([left,right,top,bottom])=>{
  const candidates=words.filter(w=>w.x>=left&&w.x<right&&w.y>=top&&w.y<bottom&&/^\d{7,12}$/.test(w.t));
  return candidates.length===1?candidates[0].t:'';
 });
 return {order:values[0].replace(/^0+(?=\d)/,''),customerOrder:values[1]};
}
function orderInvoice(row,pages){
 if(row.invoiceNumber!==undefined)return row.invoiceNumber;
 const candidates=new Set();
 for(const {invoice} of pages){
  if(!invoice?.number)continue;
  let same=false,conflict=false;
  for(const key of ['order','customerOrder']){
   if(!row[key]||!invoice[key])continue;
   if(row[key]===invoice[key])same=true;
   else conflict=true;
  }
  if(same&&!conflict)candidates.add(invoice.number);
 }
 return candidates.size===1?[...candidates][0]:'';
}
export function itemLines(words,kind){
 const inBox=(left,right,top,bottom)=>words.filter(w=>w.x>=left&&w.x<right&&w.y>=top&&w.y<bottom);
 const closest=(list,y)=>list.sort((a,b)=>Math.abs(a.y-y)-Math.abs(b.y-y))[0]?.t||'';
 const id=/^(?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]*$/i;
 if(kind==='invoice'){
  const anchors=inBox(.32,.47,.46,.89).filter(w=>/^\d{8}$/.test(w.t));
  const articles=inBox(.19,.30,.46,.89).filter(w=>id.test(w.t));
  const lines=anchors.map(w=>({
   y:w.y,id:closest(articles.filter(a=>Math.abs(a.y-w.y)<.012),w.y),
   code:w.t,origin:closest(inBox(.60,.73,w.y-.012,w.y+.012).filter(a=>/^[A-Z]{2}$/.test(a.t)),w.y)
  }));
  for(const a of articles)if(!anchors.some(w=>Math.abs(a.y-w.y)<.012))lines.push({id:a.t,code:'',origin:''});
  return lines;
 }
 const anchors=inBox(.14,.25,.57,.92).filter(w=>id.test(w.t)&&inBox(.04,.98,w.y-.007,w.y+.007).some(v=>(v.x<.10&&/^\d+$/.test(v.t))||(v.x>.75&&/^\d[\d,.]*$/.test(v.t)))).sort((a,b)=>a.y-b.y);
 const codes=inBox(.49,.61,.57,.95).filter(w=>/^\d{8}$/.test(w.t));
 const details=(a,b)=>inBox(.49,.61,a,b);
 const lines=anchors.map((w,i)=>{
  const values=details(w.y,anchors[i+1]?.y??.95);
  return {id:w.t,originY:inBox(.24,.36,w.y,anchors[i+1]?.y??.95).find(a=>/^country$/i.test(a.t))?.y,code:values.find(a=>/^\d{8}$/.test(a.t))?.t||'',origin:values.find(a=>/^[A-Z]{2}$/.test(a.t))?.t||''};
 });
 for(const c of codes)if(!lines.some(l=>l.code===c.t))lines.push({id:'',code:c.t,origin:closest(details(c.y-.035,c.y+.008).filter(a=>/^[A-Z]{2}$/.test(a.t)),c.y)});
 return lines;
}
function sameItem(a,b){
 const exact=a.id&&b.id&&a.id.toUpperCase()===b.id.toUpperCase();
 if(exact&&(!a.code||!b.code||a.code===b.code)&&(!a.origin||!b.origin||a.origin===b.origin))return 'Item number';
 if(a.code&&a.code===b.code&&a.origin&&a.origin===b.origin)return 'CN/HS code and origin';
 return '';
}
export function matchDelivery(notes,pages,book){
 const result=resolveDelivery(notes,pages,book);
 const numbers=new Set(book?.previous?.get(notes[0]?.delivery));
 for(const n of result.conflictingNumbers||[])if(n)numbers.add(n);
 if(result.number)numbers.add(result.number);
 // Suggestions belong to the source PDFs only. Never promote them to confirmed links.
 if(!result.number&&numbers.size<2&&!result.conflictingNumbers?.length){
  const batches=new Set(notes.map(n=>n.batch).filter(b=>b!==undefined));
  const local=pages.filter(p=>p.invoice?.number&&batches.has(p.batch));
  const eligible=new Set(result.eligible);
  const preferred=local.filter(p=>eligible.has(p.invoice.number));
  const source=preferred.length?preferred:local;
  const ids=[...new Set(source.map(p=>p.invoice.number))];
  const prior=[...numbers].join(' / ');
  const display=[...new Set([...numbers,...ids])].join(' / ')||'Invoice unavailable';
  const reason=(ids.length?'Source PDF candidates: '+ids.join(' / '):'No readable invoice in source PDF')+(prior?' | Existing OGL: '+prior:'')+'. '+result.reason;
  const addresses=new Set(source.map(p=>p.invoice.address).filter(Boolean));
  const address=(!prior||ids.includes(prior))&&addresses.size===1&&source.every(p=>p.invoice.address)?[...addresses][0]:'';
  return {...result,display,reason,address,source,provisional:true,conflict:false,agrees:false};
 }
 const conflict=numbers.size>1;
 return {...result,display:[...numbers].join(' / '),conflict,agrees:Boolean(result.number)&&!conflict};
}
function resolveDelivery(notes,pages,book){
 const pdf=matchEvidence(notes,pages);
 if(pdf.conflictingNumbers)return pdf;
 if(!notes.some(n=>n.invoiceNumber!==undefined)&&new Set(notes.map(n=>n.batch)).size>1){
  const groups=new Map();
  for(const note of notes){
   if(!groups.has(note.batch))groups.set(note.batch,[]);
   groups.get(note.batch).push(note);
  }
  const found=new Set();
  for(const [batch,group] of groups){
   const local=matchEvidence(group,pages.filter(p=>p.batch===batch));
   if(local.number)found.add(local.number);
   for(const id of local.conflictingNumbers||[])found.add(id);
  }
  if(found.size>1)return {number:'',conflictingNumbers:[...found],reason:'Different PDFs indicate different invoices'};
 }
 const lines=book?.details?.get(notes[0]?.delivery);
 if(!lines?.length||notes.some(r=>r.invoiceNumber!==undefined))return pdf;
 const orders=new Set(lines.map(line=>line.order).filter(Boolean));
 const order=orders.size===1?[...orders][0]:'';
 const conflict=notes.some(n=>n.order&&order&&n.order!==order);
 const evidence=matchEvidence([{batch:notes[0].batch,items:lines,order:conflict?'':order}],pages);
 if(pdf.number&&evidence.number&&pdf.number!==evidence.number){
  return {number:'',conflictingNumbers:[pdf.number,evidence.number],reason:'PDF and OGL indicate different invoices. Review under Extracted rows.'};
 }
 if(pdf.number||!evidence.number)return pdf;
 if(pdf.reason.includes('different invoices')||conflict||orders.size>1){
  return {number:'',reason:'Conflicting order or invoice references. Review under Extracted rows.'};
 }
 return {number:evidence.number,reason:'OGL - '+evidence.reason};
}
function matchEvidence(notes,pages){
 const items=notes.flatMap(r=>r.items||[]);
 const manual=new Set(notes.filter(r=>r.invoiceNumber!==undefined).map(r=>r.invoiceNumber));
 if(manual.size)return manual.size===1&&[...manual][0]?{number:[...manual][0],reason:'Invoice selected in review'}:{number:'',conflictingNumbers:[...manual].filter(Boolean),reason:'Invoice selection is blank or inconsistent across delivery pages'};
 const orders=new Set(notes.map(r=>orderInvoice(r,pages)).filter(Boolean));
 const batches=new Set(notes.map(r=>r.batch));
 const local=pages.filter(p=>p.invoice&&batches.has(p.batch));
 const pool=local.length?local:pages.filter(p=>p.invoice);
 const candidates=new Map();
 for(const p of pool){
  if(!p.invoice.number)continue;
  if(!candidates.has(p.invoice.number))candidates.set(p.invoice.number,[]);
  candidates.get(p.invoice.number).push(...(p.invoice.items||[]));
 }
 const exact=[],classified=[];
 for(const [number,lines] of candidates){
  if(!items.length)continue;
  if(items.every(i=>lines.some(l=>sameItem(i,l)==='Item number')))exact.push(number);
  if(items.every(i=>lines.some(l=>sameItem(i,l))))classified.push(number);
 }
 const eligible=exact.length?exact:classified;
 const order=orders.size===1?[...orders][0]:'';
 if(orders.size>1||(order&&eligible.length&&!eligible.includes(order)))return {number:'',conflictingNumbers:[...orders,...eligible],reason:'Item and order evidence points to different invoices'};
 if(order)return {number:order,reason:eligible.includes(order)?'Order reference and item evidence':'Order reference'};
 if(eligible.length===1&&notes.every(n=>n.items?.length))return {number:eligible[0],reason:exact.length?'Matching item numbers':'Inferred from CN/HS code and origin on every extracted item'};
 let reason;
 if(!pool.length)reason='No customs invoice available';
 else if(!candidates.size)reason='Invoice number unreadable';
 else if(eligible.length>1)reason='Items occur on multiple invoices: '+eligible.join(', ');
 else if(!items.length)reason='No readable delivery item and no matching order reference';
 else if(eligible.length===1)reason='At least one delivery page has no readable items';
 else{
  const lines=[...candidates.values()].flat();
  const missing=items.filter(item=>!lines.some(line=>sameItem(item,line)));
  reason=missing.length?'No matching invoice item for '+missing.map(i=>[i.id&&'item '+i.id,i.code?'HS '+i.code:'HS unreadable',i.origin||'origin unreadable'].filter(Boolean).join(' / ')).join(', '):'Delivery items are split across different invoices';
 }
 return {number:'',reason,eligible};
}
export function deliveryGroups(rows){
 const groups=new Map();
 for(const r of rows){
  if(!r.delivery)continue;
  if(!groups.has(r.delivery))groups.set(r.delivery,[]);
  groups.get(r.delivery).push(r);
 }
 return groups;
}
export function deliveryLinks(rows,pages,book){
 return new Map([...deliveryGroups(rows)].map(([key,notes])=>[key,matchDelivery(notes,pages,book).number]));
}
export function itemReport(rows,pages,addresses,book){
 const data=[['Invoice No.','Consignee (Name and Postal Address)','Delivery number','Match or review reason','Delivery item','HS code','Origin','Invoice article','Delivery source page','Invoice source page']];
 const covered=new Set(),linked=new Set();
 for(const notes of [...deliveryGroups(rows).values(),...rows.filter(r=>!r.delivery).map(r=>[r])]){
  const {number,reason,display,conflict,agrees,source,address}=notes[0].delivery?matchDelivery(notes,pages,book):{number:'',reason:'Delivery number unreadable'};
  const invoices=pages.filter(p=>number&&p.invoice?.number===number);
  if(number)linked.add(number);
  for(const note of notes)for(const item of note.items?.length?note.items:[{}]){
   const hits=invoices.flatMap(p=>(p.invoice.items||[]).filter(line=>sameItem(item,line)).map(line=>({line,p})));
   for(const h of hits)covered.add(h.line);
   const refs=hits.length?hits.map(h=>h.p):(source||invoices);
   const detail=number&&!hits.length?reason+'; item correspondence unverified':reason;
   data.push([display,address||addresses.get(number),note.delivery,conflict?'Invoice numbers differ. '+detail:detail,item.id,item.code,item.origin,[...new Set(hits.map(h=>h.line.id).filter(Boolean))].join(', '),note.source,[...new Set(refs.map(p=>p.source))].join(' / '),Boolean(agrees)]);
  }
 }
 for(const p of pages){
  if(!p.invoice){if(p.issue&&p.kind!=='note')data.push(['','','',p.issue,'','','','',p.source,'']);continue}
  const inv=p.invoice;
  for(const line of inv.items?.length?inv.items:[{}]){
   if(covered.has(line)||(!inv.items?.length&&linked.has(inv.number)))continue;
   data.push([inv.number,addresses.get(inv.number)||inv.address,'',inv.number?'No corresponding delivery item identified':'Invoice number unreadable','',line.code,line.origin,line.id,'',p.source]);
  }
 }
 data[0].push('Invoice match');
 for(const row of data)if(row.length<11)row.push(false);
 return ['Invoices and deliveries',data];
}
export function unmatchedRecords(rows,pages,links,matches,addresses){
 const records=[],linkedInvoices=new Set([...links.values()].filter(Boolean));
 const invoicePages=pages.filter(p=>p.invoice);
 for(const page of invoicePages){
  const invoice=page.invoice;
  if(!linkedInvoices.has(invoice.number)){
   records.push([invoice.number,invoice.address,'',invoice.order,invoice.customerOrder,page.source,
    invoice.number?'No linked delivery note':'Invoice number unreadable']);
  }
 }
 for(const row of rows){
  const number=links.get(row.delivery);
  if(matches.has(row.delivery))continue;
  records.push([number,addresses.get(number),row.delivery,row.order,row.customerOrder,row.source,
   !row.delivery?'Delivery number unreadable':'Delivery missing from OGL column I']);
 }
 return records;
}

