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
export function resolveInvoice(row,pages){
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
export function deliveryLinks(rows,pages){
 const candidates=new Map();
 for(const row of rows){
  if(!row.delivery)continue;
  if(!candidates.has(row.delivery))candidates.set(row.delivery,new Set());
  candidates.get(row.delivery).add(resolveInvoice(row,pages));
 }
 return new Map([...candidates].map(([delivery,values])=>[delivery,values.size===1?[...values][0]:'']));
}
export function unmatchedRecords(rows,pages,links,book){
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
  if(number&&book.counts.has(row.delivery))continue;
  const invoice=number?invoicePages.find(p=>p.invoice.number===number)?.invoice:null;
  records.push([number,invoice?.address,row.delivery,row.order,row.customerOrder,row.source,
   !row.delivery?'Delivery number unreadable':number?'Delivery missing from OGL':'No confirmed invoice for delivery']);
 }
 return records;
}
