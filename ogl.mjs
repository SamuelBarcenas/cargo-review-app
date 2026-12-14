const rowPattern=/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
const deliveryCell=/<c\b(?=[^>]*\br="I\d+")([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/;
function xml(text){return new DOMParser().parseFromString(text,'application/xml')}
function readKey(row,strings,pattern=deliveryCell){
 const cell=row.match(pattern);
 if(!cell)return '';
 const [,attributes,body='']=cell;
 const value=body.match(/<v>([^<]*)<\/v>/)?.[1]||'';
 if(/\bt="s"/.test(attributes))return (strings[Number(value)]||'').trim();
 if(/\bt="inlineStr"/.test(attributes))return xml('<cell>'+body+'</cell>').documentElement.textContent.trim();
 return value.trim().replace(/^(\d+)\.0+$/, '$1');
}
const fields=['C','F','U','V'].map(column=>new RegExp(deliveryCell.source.replace('I',column)));
export async function openOgl(file){
 const zip=await JSZip.loadAsync(await file.arrayBuffer());
 const shared=zip.file('xl/sharedStrings.xml');
 const strings=shared?Array.from(xml(await shared.async('string')).getElementsByTagName('si'),si=>si.textContent):[];
 for(const entry of zip.file(/^xl\/worksheets\/[^/]+\.xml$/)){
  const sheet=await entry.async('string');
  const first=sheet.match(/<row\b[^>]*>[\s\S]*?<\/row>/)?.[0];
  if(!first||readKey(first,strings).toLowerCase()!=='dely no')continue;
  if(/<c\b[^>]*\br="(?:[W-Z]|[A-Z]{2,})\d+"/.test(sheet))throw Error('Use the original OGL export with columns A through V. This sheet already has cells beyond V.');
  const counts=new Map(),details=new Map();
  const headers=fields.map(pattern=>readKey(first,strings,pattern).toLowerCase());
  const expected=['item number','co no','ctr','customs stat no'];
  for(const [row] of sheet.matchAll(rowPattern)){
   const key=readKey(row,strings);
   if(/^\d+$/.test(key)&&!/^0+$/.test(key)){
    counts.set(key,(counts.get(key)||0)+1);
    const [id,order,origin,code]=fields.map((pattern,i)=>headers[i]===expected[i]?readKey(row,strings,pattern):'');
    if(!details.has(key))details.set(key,[]);
    details.get(key).push({id,order:order.replace(/^0+(?=\d)/,''),origin,code});
   }
  }
  return {file,entry:entry.name,sheet,strings,counts,details};
 }
 throw Error('Column I of the first data row must be headed Dely no. Choose the OGL .xlsx export.');
}
export function matchOgl(book,rows){
 const deliveries=new Set(rows.map(row=>row.delivery).filter(Boolean));
 const findings=[];
 let matchedRows=0;
 const matches=new Set();
 for(const key of deliveries){
  const count=book.counts.get(key)||0;
  if(count){matches.add(key);matchedRows+=count}
  if(!count)findings.push({level:'Review',reference:key,source:book.file.name,title:'Delivery missing from OGL',detail:'No item row has this delivery number in column I.'});
 }
 return {matches,matchedRows,findings,total:deliveries.size};
}
function textCell(address,text){
 const safe=text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 return '<c r="'+address+'" t="inlineStr"><is><t>'+safe+'</t></is></c>';
}
export async function downloadOgl(book,{matches},links,unmatched,addresses,reasons){
 const zip=await JSZip.loadAsync(await book.file.arrayBuffer());
 let header=true;
 const result=book.sheet.replace(rowPattern,row=>{
  const key=readKey(row,book.strings);
  if(!header&&!matches.has(key))return row;
  const index=row.match(/\br="(\d+)"/)[1];
  const invoice=links.get(key);
  const added=header?textCell('W'+index,'Invoice No.')+textCell('X'+index,'Delivery number')+textCell('Y'+index,'Consignee (Name and Postal Address)')+textCell('Z'+index,'Invoice match or review reason'):
    (invoice?textCell('W'+index,invoice):'')+textCell('X'+index,key)+textCell('Y'+index,addresses.get(invoice)||'')+textCell('Z'+index,reasons.get(key)||'');
  header=false;
  return row.replace(/ spans="[^"]*"/,'').replace('</row>',added+'</row>');
 }).replace(/(<dimension\b[^>]*ref="[A-Z]+\d+:)[A-Z]+(\d+")/,'$1Z$2');
 zip.file(book.entry,result);
 await addUnmatchedSheet(zip,unmatched);
 const url=URL.createObjectURL(await zip.generateAsync({type:'blob',compression:'DEFLATE',compressionOptions:{level:1}}));
 const link=document.createElement('a');
 link.href=url;link.download=book.file.name.replace(/\.xlsx$/i,'')+' - matched.xlsx';link.click();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function addUnmatchedSheet(zip,records){
 const workbookPath='xl/workbook.xml',relsPath='xl/_rels/workbook.xml.rels',typesPath='[Content_Types].xml';
 const read=async path=>xml(await zip.file(path).async('string'));
 const [workbook,rels,types]=await Promise.all([workbookPath,relsPath,typesPath].map(read));
 const sheets=workbook.getElementsByTagName('sheets')[0];
 const existing=[...sheets.children];
 const id=Math.max(0,...existing.map(s=>Number(s.getAttribute('sheetId'))))+1;
 const names=new Set(existing.map(s=>s.getAttribute('name').toLowerCase()));
 let name='Unmatched',suffix=2;
 while(names.has(name.toLowerCase()))name='Unmatched '+suffix++;
 let n=id;
 while(zip.file('xl/worksheets/sheet'+n+'.xml'))n++;
 const path='worksheets/sheet'+n+'.xml';
 const relationIds=new Set([...rels.documentElement.children].map(r=>r.getAttribute('Id')));
 let k=1;
 while(relationIds.has('rId'+k))k++;
 const rid='rId'+k;
 const relNs='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 function append(doc,parent,tag,attributes){
  const node=doc.createElementNS(parent.namespaceURI,tag);
  for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);
  parent.appendChild(node);
  return node;
 }
 const sheet=append(workbook,sheets,'sheet',{name,sheetId:id});
 sheet.setAttributeNS(relNs,'r:id',rid);
 append(rels,rels.documentElement,'Relationship',{Id:rid,Type:relNs+'/worksheet',Target:path});
 append(types,types.documentElement,'Override',{PartName:'/xl/'+path,ContentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml'});
 const headers=['Invoice No.','Consignee (Name and Postal Address)','Delivery number','Order number','Customer order number','Source PDF / page','Reason'];
 const data=[headers,...records].map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>textCell(String.fromCharCode(65+j)+(i+1),String(v??''))).join('')+'</row>').join('');
 const cols=[23,55,20,20,24,52,34].map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('');
 zip.file('xl/'+path,'<worksheet xmlns="'+sheets.namespaceURI+'"><cols>'+cols+'</cols><sheetData>'+data+'</sheetData></worksheet>');
 for(const [path,doc] of [[workbookPath,workbook],[relsPath,rels],[typesPath,types]])zip.file(path,new XMLSerializer().serializeToString(doc));
}
