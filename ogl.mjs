const rowPattern=/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
const deliveryCell=/<c\b(?=[^>]*\br="I\d+")([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/;
function xml(text){return new DOMParser().parseFromString(text,'application/xml')}
function readKey(row,strings){
 const cell=row.match(deliveryCell);
 if(!cell)return '';
 const [,attributes,body='']=cell;
 const value=body.match(/<v>([^<]*)<\/v>/)?.[1]||'';
 if(/\bt="s"/.test(attributes))return (strings[Number(value)]||'').trim();
 if(/\bt="inlineStr"/.test(attributes))return xml('<cell>'+body+'</cell>').documentElement.textContent.trim();
 return value.trim();
}
export async function openOgl(file){
 const zip=await JSZip.loadAsync(await file.arrayBuffer());
 const shared=zip.file('xl/sharedStrings.xml');
 const strings=shared?Array.from(xml(await shared.async('string')).getElementsByTagName('si'),si=>si.textContent):[];
 for(const entry of zip.file(/^xl\/worksheets\/[^/]+\.xml$/)){
  const sheet=await entry.async('string');
  const first=sheet.match(/<row\b[^>]*>[\s\S]*?<\/row>/)?.[0];
  if(!first||readKey(first,strings).toLowerCase()!=='dely no')continue;
  if(/<c\b[^>]*\br="(?:[W-Z]|[A-Z]{2,})\d+"/.test(sheet))throw Error('Use the original OGL export with columns A through V. This sheet already has cells beyond V.');
  const counts=new Map();
  for(const [row] of sheet.matchAll(rowPattern)){
   const key=readKey(row,strings);
   if(/^\d+$/.test(key)&&!/^0+$/.test(key))counts.set(key,(counts.get(key)||0)+1);
  }
  return {file,entry:entry.name,sheet,strings,counts};
 }
 throw Error('Column I of the first data row must be headed Dely no. Choose the OGL .xlsx export.');
}
export function matchOgl(book,notes,invoiceFor){
 const deliveries=new Map(),findings=[];
 let matchedRows=0;
 for(const note of notes){
  const key=note.delivery?.trim();
  if(!key)continue;
  if(!deliveries.has(key))deliveries.set(key,new Set());
  deliveries.get(key).add(invoiceFor(note));
 }
 const matches=new Map();
 for(const [key,invoices] of deliveries){
  const count=book.counts.get(key)||0;
  const invoice=invoices.size===1?[...invoices][0]:'';
  if(count){matches.set(key,invoice);matchedRows+=count}
  if(!count||!invoice)findings.push({level:'Review',reference:key,source:book.file.name,title:count?'Invoice assignment needs review':'Delivery missing from OGL',detail:count?'Select a consistent invoice for this delivery under Extracted rows. Column W stays blank until resolved.':'No item row has this delivery number in column I.'});
 }
 return {matches,matchedRows,findings,total:deliveries.size};
}
function textCell(address,text){
 const safe=text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 return '<c r="'+address+'" t="inlineStr"><is><t>'+safe+'</t></is></c>';
}
export async function downloadOgl(book,{matches}){
 const zip=await JSZip.loadAsync(await book.file.arrayBuffer());
 let header=true;
 const result=book.sheet.replace(rowPattern,row=>{
  const key=readKey(row,book.strings);
  if(!header&&!matches.has(key))return row;
  const index=row.match(/\br="(\d+)"/)[1];
  const added=header?textCell('W'+index,'Invoice No.')+textCell('X'+index,'Delivery number'):
    (matches.get(key)?textCell('W'+index,matches.get(key)):'')+textCell('X'+index,key);
  header=false;
  return row.replace(/ spans="[^"]*"/,'').replace('</row>',added+'</row>');
 }).replace(/(<dimension\b[^>]*ref="[A-Z]+\d+:)[A-Z]+(\d+")/,'$1X$2');
 zip.file(book.entry,result);
 const url=URL.createObjectURL(await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:1}}));
 const link=document.createElement('a');
 link.href=url;link.download=book.file.name.replace(/\.xlsx$/i,'')+' - matched.xlsx';link.click();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
