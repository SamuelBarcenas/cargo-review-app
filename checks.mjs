export function evaluate(rows,pages){
 const findings=[];
 for(const row of rows){
  if(!row.delivery)findings.push({level:'Review',title:'Missing delivery number',detail:'Check the Delivery number on the source page and enter it under Extracted rows.',source:row.source});
 }
 for(const pg of pages){
  if(pg.issue)findings.push({level:'Review',title:'Source page needs review',detail:pg.issue,source:pg.source});
 }
 const invoicePages=new Map();
 for(const pg of pages){
  const invoice=pg.invoice;
  if(!invoice?.number||!invoice.address)continue;
  const prior=invoicePages.get(invoice.number);
  if(!prior){invoicePages.set(invoice.number,pg);continue}
  if(prior.invoice.address.replace(/\s+/g,' ')!==invoice.address.replace(/\s+/g,' ')){
   findings.push({level:'Review',title:'Consignee readings differ',reference:'Invoice '+invoice.number,
    detail:'Compare the printed consignee on both pages. OCR read “'+prior.invoice.address+'” and “'+invoice.address+'”.',
    source:prior.source+' / '+pg.source});
  }
 }
 return {findings};
}
