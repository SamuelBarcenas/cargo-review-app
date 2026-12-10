export const invoiceHeaders=['Invoice number','Delivery no','Item number','Name M3','Total','UOM','Article No.','Description','CN Code','Country of Origin','Actual COO','Source page','Total value (NOK)','Review note'];
const comparable=text=>text.normalize('NFC').trim().replace(/\s+/g,' ');

// The tested layout prints the description just above its commodity code.
export async function invoiceLines(words,canvas,worker,source){
 const region=(left,right,top,bottom)=>words.filter(w=>w.x>=left&&w.x<right&&w.y>=top&&w.y<bottom).sort((a,b)=>a.x-b.x);
 async function read(left,right,top,bottom,alphabet=''){
  const crop=document.createElement('canvas');
  crop.width=Math.ceil((right-left)*canvas.width*2);crop.height=Math.ceil((bottom-top)*canvas.height*2);
  crop.getContext('2d').drawImage(canvas,left*canvas.width,top*canvas.height,(right-left)*canvas.width,(bottom-top)*canvas.height,0,0,crop.width,crop.height);
  await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:alphabet});
  return (await worker.recognize(crop)).data.text.trim();
 }
 try{
  const invoice=region(.71,.93,.078,.101).find(w=>/^\d{17}$/.test(w.t))?.t||await read(.715,.93,.079,.101,'0123456789');
  const amounts=region(.80,.92,.46,.86).filter(w=>/^\d[\d,]*\.\d{2}$/.test(w.t));
  const anchors=region(.16,.205,.45,.86).filter(w=>/^(PCE|EA|M|KG)$/i.test(w.t)).map(w=>w.y);
  for(const a of amounts)if(!anchors.some(y=>Math.abs(y-a.y)<.008)&&region(.125,.163,a.y-.008,a.y+.008).some(w=>/^\d/.test(w.t)))anchors.push(a.y);
  const lines=[];
  for(const y of anchors.sort((a,b)=>a-b)){
   const cell=(l,r,pattern)=>region(l,r,y-.007,y+.007).find(w=>pattern.test(w.t))?.t||'';
   const digits=async(l,r,re)=>cell(l,r,re)||await read(l,r,y-.007,y+.007,'0123456789');
   const qty=await digits(.125,.171,/^\d+$/),article=await digits(.222,.286,/^\d+$/);
   const code=await digits(.35,.46,/^\d{8}$/);
   const origin=cell(.625,.695,/^[A-Z]{2}$/)||await read(.625,.695,y-.007,y+.007,'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
   const unit=cell(.165,.21,/^(PCE|EA|M|KG)$/i);
   const descriptionWords=region(.35,.60,y-.016,y-.003).filter(w=>!/^\d+$/.test(w.t));
   let description=descriptionWords.map(w=>w.t).join(' ');
   const uncertain=descriptionWords.some(w=>w.confidence<90);
   let conflict='';
   if(uncertain||!description){
    const center=descriptionWords.length?descriptionWords.reduce((s,w)=>s+w.y,0)/descriptionWords.length:y-.009;
    const first=description;
    const second=await read(.35,.62,center-.005,center+.005);
    description=second||first;
    if(first&&second&&comparable(first)!==comparable(second)){
     const third=await read(.345,.63,center-.0055,center+.0055);
     if(comparable(third)===comparable(first))description=first;
     else if(comparable(third)!==comparable(second)){
      const readings=[...new Set([first,second,third].filter(Boolean).map(comparable))];
      conflict='Description readings differ: '+readings.map(t=>'“'+t+'”').join(' / ')+'. Check the printed wording.';
     }
    }
   }
   const value=cell(.8,.93,/^\d[\d,]*\.\d{2}$/);
   const validInvoice=/^\d{17}$/.test(invoice),validQty=/^\d+$/.test(qty),validArticle=/^\d+$/.test(article),validCode=/^\d{8}$/.test(code),validOrigin=/^[A-Z]{2}$/.test(origin);
   const notes=[];
   for(const [field,valid] of [['Invoice number',validInvoice],['Total (unit count)',validQty],['UOM',unit],['Article No.',validArticle],['Description',description],['CN Code',validCode],['Country of Origin',validOrigin],['Total value (NOK)',value]]){
    if(!valid)notes.push(field+' could not be read. Check the printed value.');
   }
   if(conflict)notes.push(conflict);
   lines.push([validInvoice?invoice:'','','','',validQty?Number(qty):'',unit,validArticle?article:'',description,validCode?code:'',validOrigin?origin:'','',source,value?Number(value.replaceAll(',','')):'',notes.join(' ')]);
  }
  return lines;
 }finally{await worker.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''})}
}
