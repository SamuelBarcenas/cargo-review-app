export function evaluate(rows,pages){
 const findings=[];
 const add=(level,title,delivery,item,detail,source)=>findings.push({level,title,delivery,item,detail,source});
 const groups=new Map();
 for(const r of rows){
  if(!r.delivery||!r.item||!r.line){add('Review','Incomplete match key',r.delivery,r.item,'Check the delivery number, line and item against the scan.',r.source);continue}
  const key=JSON.stringify([r.delivery,r.line,r.item]);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(r);
 }
 let exact=0;const pairs=new Set();
 const present=v=>v!==''&&v!=null&&Number.isFinite(Number(v))&&Number(v)>=0;
 for(const g of groups.values()){
  const n=g.filter(r=>r.type==='Note'),p=g.filter(r=>r.type==='Packing'),r=g[0];
  const emit=(l,t,d)=>add(l,t,r.delivery,r.item,d,[...new Set(g.map(x=>x.source))].join(' / '));
  if(n.length!==1||!p.length){emit('Review',n.length>1?'Duplicate delivery line':'Missing counterpart','Found '+n.length+' note rows and '+p.length+' packing rows.');continue}
  pairs.add(r.delivery);
  const a=n[0],q=Number(a.qty),total=p.reduce((s,x)=>s+Number(x.qty),0);
  const pk=p.map(x=>x.package);
  if(pk.some(v=>!v)||new Set(pk).size!==p.length)emit('Review','Package identity unclear','Check for a missing or repeated package number before summing.');
  else if(![a,...p].every(x=>present(x.qty)&&x.uom))emit('Review','Incomplete quantity','Verify quantities and units on both documents.');
  else if(p.every(x=>x.uom===a.uom)){
   if(Math.abs(total-q)<0.00001){exact++;emit('Match','Exact quantity match',q+' '+a.uom+' delivered and packed.')}
   else emit('Review','Quantity difference',q+' '+a.uom+' delivered versus '+total+' packed.');
  }else if(a.uom==='M' && p.every(x=>x.uom==='EA'&&Number(x.length)>0) && Math.abs(p.reduce((s,x)=>s+x.qty*x.length,0)-q)<0.005){
   emit('Review','Inferred length conversion',total+' EA gives '+q+' m using package length. Confirm the length per item.');
  }else emit('Review','Different units',q+' '+a.uom+' delivered versus '+p.map(x=>x.qty+' '+x.uom).join(' + ')+'. Confirm the conversion.');
  if([a.qty,a.ordered,a.remaining].every(present)&&Math.abs(a.ordered-q-a.remaining)>0.005)emit('Review','Order balance needs context',a.ordered+' ordered, '+q+' delivered here, '+a.remaining+' remaining. Check earlier deliveries or order adjustments.');
  if(![a.ordered,a.remaining].every(present))emit('Review','Order balance incomplete','Check the ordered and remaining quantities against the note.');
  if(rows.filter(x=>x.delivery===r.delivery&&x.type==='Note').length>1){emit('Review','Check shipment packaging','Multiple item lines share a delivery. Verify the document-level package count and weight.');continue}
  if(!present(a.count))emit('Review','Package count missing','Verify the declared package count.');
  else if(Number(a.count)!==p.length)emit('Review','Package count difference',a.count+' declared, '+p.length+' packing entries.');
  if([a,...p].every(x=>present(x.weight))){
   const w=p.reduce((s,x)=>s+Number(x.weight),0);
   if(Math.abs(w-a.weight)>0.005)emit('Review','Gross weight difference',a.weight+' kg declared versus '+w+' kg packed.');
  }else emit('Review','Weight check incomplete','Review the missing gross weight.');
 }
 for(const pg of pages){
  if(!pg.issue)continue;
  if(pg.warnings?.length){
   for(const w of pg.warnings)findings.push({level:'Review',title:'Check invoice extraction',delivery:'',item:'',reference:w.reference,detail:w.detail,source:pg.source});
  }else add('Review','Source page needs review','','',pg.issue,pg.source);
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
 return {findings,exact,pairs:pairs.size};
}
