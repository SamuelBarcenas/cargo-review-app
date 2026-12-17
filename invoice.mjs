export const invoiceHeaders=['Invoice No.','Consignee (Name and Postal Address)'];

export async function readInvoice(words,canvas,worker){
 const region=(left,right,top,bottom)=>words.filter(w=>w.x>=left&&w.x<right&&w.y>top&&w.y<bottom);
 async function read(left,right,top,bottom,mode,alphabet=''){
  const crop=document.createElement('canvas');
  crop.width=Math.ceil((right-left)*canvas.width*2);crop.height=Math.ceil((bottom-top)*canvas.height*2);
  crop.getContext('2d').drawImage(canvas,left*canvas.width,top*canvas.height,(right-left)*canvas.width,(bottom-top)*canvas.height,0,0,crop.width,crop.height);
  await worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:alphabet});
  return (await worker.recognize(crop)).data;
 }
 try{
  const invoiceLabel=region(.55,.95,.025,.16).find(w=>/^invoice$/i.test(w.t)&&words.some(n=>/^no[.]?$/i.test(n.t)&&n.x>w.x&&n.x<w.x+.12&&Math.abs(n.y-w.y)<.006));
  const x=invoiceLabel?.x??.72,y=invoiceLabel?.y??.076;
  let number=region(x-.012,.98,y+.003,y+.028).find(w=>/^\d{17}$/.test(w.t))?.t;
  if(!number){
   const value=(await read(x-.01,.96,y+.006,y+.024,'7','0123456789')).text.trim();
   number=/^\d{17}$/.test(value)?value:'';
  }
  const label=words.find(w=>/^consignee$/i.test(w.t));
  let address='',confidence=0;
  if(label){
   const left=Math.max(0,label.x-.005);
   const end=region(left,left+.14,label.y+.02,label.y+.2).find(w=>/^VAT$/i.test(w.t));
   const block=await read(left,.92,label.y+.006,end?end.y-.008:Math.min(label.y+.07,1),'6');
   address=block.text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).join('\n');
   confidence=block.confidence;
  }
  // The final NET amount repeats on continuation pages, alongside the item values.
  const amountLabel=region(.22,.72,.43,.90).find(w=>/^amount[:.]?$/i.test(w.t)&&
   words.some(n=>/^net[.]?$/i.test(n.t)&&n.x<w.x&&Math.abs(n.y-w.y)<.009));
  const currency=region(.72,.98,.39,.54).find(w=>/^[A-Z]{3}$/.test(w.t)&&
   words.some(v=>/^value$/i.test(v.t)&&Math.abs(v.y-w.y)<.009))?.t||'';
  const parse=text=>{
   const token=text.replace(/\s/g,'');
   if(!/^-?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}$/.test(token)&&
      !/^-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/.test(token))return null;
   const cents=Number(token.replace(/[.,]/g,''));
   return Number.isSafeInteger(cents)?cents:null;
  };
  let cents=null;
  if(amountLabel){
   const y=amountLabel.y;
   const value=region(.70,.98,y-.011,y+.011).sort((a,b)=>a.x-b.x).map(w=>w.t).join('');
   cents=parse(value);
   if(cents===null)cents=parse((await read(.72,.94,y-.013,y+.012,'7','0123456789.,-')).text);
  }
  return {number,address,confidence,cents,currency};
 }finally{await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''})}
}

export function invoiceSheet(pages){
 const records=new Map();
 for(const page of pages.filter(p=>p.invoice)){
  const {number,address}=page.invoice;
  const key=number||page;
  const prior=records.get(key);
  if(!prior||address&&(!prior.address||page.invoice.confidence>prior.confidence))records.set(key,page.invoice);
 }
 return ['Customs invoices',[invoiceHeaders,...Array.from(records.values(),r=>[r.number,r.address])]];
}
