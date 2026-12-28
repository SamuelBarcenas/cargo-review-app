import {addTotals} from './totals.mjs?v=lineamount1';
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
const columnPattern=column=>new RegExp(deliveryCell.source.replace('I',column));
const amountCell=columnPattern('M');
function header(value){return value.trim().toLowerCase().replace(/\s+/g,' ').replace(/\.$/,'')}
const outputHeaders=['Invoice No.','Delivery number','Consignee (Name and Postal Address)','Invoice match or review reason','Invoice match'];
const cells=/<c\b[^>]*?\br="([A-Z]+)\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
function columnNumber(label){
 let number=0;
 for(const letter of label)number=number*26+letter.charCodeAt(0)-64;
 return number;
}
function columnName(number){
 let name='';
 while(number>0){
  number--;
  name=String.fromCharCode(65+number%26)+name;
  number=Math.floor(number/26);
 }
 return name;
}
function cellValue(cell,strings){
 return readKey(cell,strings,/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/);
}
function outputColumns(sheet,first,strings){
 const occupied=new Set();
 for(const [,col] of sheet.matchAll(/<c\b[^>]*?\br="([W-Z]|[A-Z]{2,})\d+"/g))occupied.add(col);
 const named=new Map();
 for(const [cell,col] of first.matchAll(cells)){
  if(columnNumber(col)>22)named.set(cellValue(cell,strings).toLowerCase(),col);
 }
 let end=Math.max(27,...Array.from(occupied,columnNumber));
 const columns=outputHeaders.map((title,i)=>{
  const preferred=columnName(23+i);
  const existing=named.get(title.toLowerCase());
  if(existing)return existing;
  if(!occupied.has(preferred))return preferred;
  if(end>=16384)throw Error('No space for additional match columns in this worksheet.');
  return columnName(++end);
 });
 return {columns,end};
}
function provisionalReason(reason){
 return /^(Source PDF candidates:|No readable invoice in source PDF)/.test(reason);
}
function fillRow(row,index,columns,values,strings,header){
 const updates=new Map();
 const existing=new Map();
 for(const [cell,col] of row.matchAll(cells)){
  if(columns.includes(col))existing.set(col,cell);
 }
 const replacing=!header&&provisionalReason(cellValue(existing.get(columns[3])||'',strings));
 for(const [i,col] of columns.entries()){
  const cell=existing.get(col);
  if(replacing&&i===2&&cell&&!/<f\b/.test(cell)&&!values[i]){
   updates.set(col,'');
   continue;
  }
  if((!values[i]&&values[i]!==false)||cell&&/<f\b/.test(cell))continue;
  const refreshMatch=!header&&(i===4||i===3||i===0||replacing&&i===2);
  if(cell&&cellValue(cell,strings)&&!refreshMatch)continue;
  const style=cell?.match(/\bs="\d+"/)?.[0];
  const created=textCell(col+index,i===4&&!header?(values[i]?'True':'False'):values[i]);
  updates.set(col,style?created.replace('<c ','<c '+style+' '):created);
 }
 if(!updates.size)return row;
 const pending=[...updates.keys()].sort((a,b)=>columnNumber(a)-columnNumber(b));
 function before(limit){
  let added='';
  while(pending.length&&columnNumber(pending[0])<limit)added+=updates.get(pending.shift());
  return added;
 }
 const updated=row.replace(cells,(cell,col)=>before(columnNumber(col))+(updates.has(col)?'':cell));
 return updated.replace(/ spans="[^"]*"/,'').replace(/<extLst\b|<\/row>/,tag=>before(Infinity)+tag);
}
export async function openOgl(file){
 const bytes=await file.arrayBuffer();
 const zip=await JSZip.loadAsync(bytes);
 const shared=zip.file('xl/sharedStrings.xml');
 const strings=shared?Array.from(xml(await shared.async('string')).getElementsByTagName('si'),si=>si.textContent):[];
 for(const entry of zip.file(/^xl\/worksheets\/[^/]+\.xml$/)){
  const sheet=await entry.async('string');
  const first=sheet.match(/<row\b[^>]*>[\s\S]*?<\/row>/)?.[0];
  if(!first||header(readKey(first,strings))!=='dely no')continue;
  const {columns,end}=outputColumns(sheet,first,strings);
  const previous=new Map();
  const invoiceCell=new RegExp(deliveryCell.source.replace('I',columns[0]));
  const reasonCell=new RegExp(deliveryCell.source.replace('I',columns[3]));
  const counts=new Map(),details=new Map();
  const hasLineAmount=header(readKey(first,strings,amountCell))==='line amount';
  const layout=header(readKey(first,strings,columnPattern('G')))==='item number'||hasLineAmount
   ?[['G','item number'],['D','order no'],['N','ctr'],['O','customs stat no']]
   :[['C','item number'],['F','co no'],['U','ctr'],['V','customs stat no']];
  const fields=layout.map(([col,title])=>{
   const pattern=columnPattern(col);
   return header(readKey(first,strings,pattern))===title?pattern:null;
  });
  for(const [row] of sheet.matchAll(rowPattern)){
   const key=readKey(row,strings);
   if(/^\d+$/.test(key)&&!/^0+$/.test(key)){
    let prior=readKey(row,strings,invoiceCell);
    if(prior){
     const reason=readKey(row,strings,reasonCell);
     if(provisionalReason(reason)){
      const saved=reason.match(/\| Existing OGL: ([^.]+)/)?.[1]||'';
      const candidates=reason.match(/^Source PDF candidates: ([^|.]+)/)?.[1].trim().split(' / ')||[];
      const generated=[...new Set([saved,...candidates].filter(Boolean))].join(' / ')||'Invoice unavailable';
      if(prior===generated)prior=saved;
     }
    }
    if(prior){
     if(!previous.has(key))previous.set(key,new Set());
     for(const number of prior.split(/\s+\/\s+/))previous.get(key).add(number);
    }
    counts.set(key,(counts.get(key)||0)+1);
    const [id,order,origin,code]=fields.map(pattern=>pattern?readKey(row,strings,pattern):'');
    if(!details.has(key))details.set(key,[]);
    details.get(key).push({id,order:order.replace(/^0+(?=\d)/,''),origin,code});
   }
  }
  return {file,bytes,entry:entry.name,sheet,strings,counts,details,columns,end,previous,hasLineAmount,itemCell:fields[0]};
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
export async function buildOgl(book,{matches},links,unmatched,addresses,results,review){
 const amounts=new Map();
 const zip=await JSZip.loadAsync(book.bytes);
 for(const record of unmatched){
  const result=results.get(record[2]);
  if(result?.provisional){
   record[0]=result.display;
   record[1]=result.address;
   record[6]+='. '+result.reason;
  }else if(result?.conflict){
   record[0]=result.display;
   record[6]+='. Invoice numbers differ.';
  }
 }
 const conflicts=new Set();
 let header=true;
 const result=book.sheet.replace(rowPattern,row=>{
  const key=readKey(row,book.strings);
  if(!header&&!matches.has(key)){
   // Convert legacy flags on deliveries outside this batch without recalculating them.
   if(!row.includes('t="b"'))return row;
   return row.replace(cells,(cell,col)=>{
    if(col!==book.columns[4]||!cell.includes('t="b"')||/<f\b/.test(cell))return cell;
    return cell.replace(/<v>([01])<\/v>/,(_,bit)=>'<is><t>'+(bit==='1'?'True':'False')+'</t></is>').replace('t="b"','t="inlineStr"');
   });
  }
  const index=row.match(/\br="(\d+)"/)[1];
  if(!header){
   if(!amounts.has(key))amounts.set(key,[]);
   const item=book.itemCell?readKey(row,book.strings,book.itemCell):'';
   const amount=book.hasLineAmount?readKey(row,book.strings,amountCell):'';
   amounts.get(key).push({index,item,amount});
  }
  const {number:invoice,display:number,conflict,agrees,provisional,address,reason:original}=results.get(key)||{};
  let reason=original;
  if(conflict){
   reason='Invoice numbers differ. Review the listed numbers.';
   if(!conflicts.has(key)){
    conflicts.add(key);
    unmatched.push([number,'',key,'','',book.file.name,'Existing invoice differs: '+number]);
   }
  }else if(!provisional&&!invoice&&number){
   reason='Existing OGL invoice. PDF invoice unresolved.';
  }
  const values=header?outputHeaders:[number,key,address||addresses.get(number),reason,agrees];
  const output=fillRow(row,index,book.columns,values,book.strings,header);
  header=false;
  return output;
 }).replace(/(<dimension\b[^>]*ref="[A-Z]+\d+:)([A-Z]+)(\d+")/,(_,start,col,finish)=>
  start+columnName(Math.max(columnNumber(col),book.end))+finish);
 zip.file(book.entry,result);
 await addUnmatchedSheet(zip,unmatched,book.strings,book.counts,links);
 if(review?.files.length)await addTotals(zip,review,amounts,results,book.strings,book.entry);
 return zip.generateAsync({
  type:'blob',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  compression:'DEFLATE',compressionOptions:{level:1}
 });
}
function mergeFindings(previous,current,counts,links){
 const resolvedInvoices=new Set([...links.values()].filter(Boolean));
 const unique=new Map();
 function add(record){
  const data=record.slice(0,7).map(value=>String(value??'').trim());
  const [invoice,,delivery,,,source,reason]=data;
  if(!data.some(Boolean))return;
  // A delivery can span many PDF pages and repeated exports.
  const key=delivery?'delivery:'+delivery:invoice?'invoice:'+invoice:JSON.stringify([source,reason,data[3],data[4]]);
  const prior=unique.get(key);
  if(prior){
   if(!data[0])data[0]=prior[0];
   if(data[0]===prior[0]&&!data[1])data[1]=prior[1];
   for(const i of [3,4,5])if(!data[i])data[i]=prior[i];
  }
  unique.set(key,data);
 }
 for(const data of previous){
  const [invoice,,delivery,,,,reason]=data;
  if(delivery&&counts.has(delivery)&&/^Delivery missing from OGL/i.test(reason))continue;
  if(delivery&&links.has(delivery)&&(links.get(delivery)||reason.startsWith('Existing invoice differs')))continue;
  if(!delivery&&resolvedInvoices.has(invoice)&&reason==='No linked delivery note')continue;
  add(data);
 }
 for(const data of current)add(data);
 return [...unique.values()];
}
function sheetRows(records){
 return records.map((row,i)=>{
  const index=i+1;
  const content=row.map((v,j)=>textCell(columnName(j+1)+index,v)).join('')+
   textCell('H'+index,i===0?'Invoice match':'False');
  return '<row r="'+index+'">'+content+'</row>';
 }).join('');
}
async function addUnmatchedSheet(zip,records,strings,counts,links){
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
 const headers=['Invoice No.','Consignee (Name and Postal Address)','Delivery number','Order number','Customer order number','Source PDF / page','Reason'];
 // Keep previous review records, removing only entries resolved by this upload.
 for(const existingSheet of existing){
  if(!/^Unmatched( \d+)?$/i.test(existingSheet.getAttribute('name')))continue;
  const relId=existingSheet.getAttributeNS(relNs,'id');
  const target=[...rels.documentElement.children].find(r=>r.getAttribute('Id')===relId)?.getAttribute('Target');
  if(!target)continue;
  const oldPath=target.startsWith('/')?target.slice(1):'xl/'+target;
  if(!zip.file(oldPath))continue;
  const old=await zip.file(oldPath).async('string');
  const oldRows=[...old.matchAll(rowPattern)].map(m=>m[0]);
  const values=row=>{
   const fields=Array(7).fill('');
   for(const [cell,col] of row.matchAll(cells))fields[columnNumber(col)-1]=cellValue(cell,strings);
   return fields;
  };
  if(!oldRows.length)continue;
  const titles=values(oldRows[0]);
  if(titles.length===8&&titles[7]==='Invoice match')titles.pop();
  if(JSON.stringify(titles)!==JSON.stringify(headers))continue;
  const merged=mergeFindings(oldRows.slice(1).map(values),records,counts,links);
  const body=sheetRows([headers,...merged]);
  const last=merged.length+1;
  const updated=old.replace(/<sheetData\b[^>]*>[\s\S]*?<\/sheetData>/,()=>'<sheetData>'+body+'</sheetData>')
   .replace(/<dimension\b[^>]*\/>/,'<dimension ref="A1:H'+last+'"/>')
   .replace(/(<autoFilter\b[^>]*\bref="A1:)[GH]\d+"/,(_,prefix)=>prefix+'H'+last+'"');
  zip.file(oldPath,updated);
  return;
 }
 const sheet=append(workbook,sheets,'sheet',{name,sheetId:id});
 sheet.setAttributeNS(relNs,'r:id',rid);
 append(rels,rels.documentElement,'Relationship',{Id:rid,Type:relNs+'/worksheet',Target:path});
 append(types,types.documentElement,'Override',{PartName:'/xl/'+path,ContentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml'});
 const data=sheetRows([headers,...mergeFindings([],records,counts,links)]);
 const cols=[42,55,20,20,24,52,34,18].map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('');
 zip.file('xl/'+path,'<worksheet xmlns="'+sheets.namespaceURI+'"><cols>'+cols+'</cols><sheetData>'+data+'</sheetData></worksheet>');
 for(const [path,doc] of [[workbookPath,workbook],[relsPath,rels],[typesPath,types]])zip.file(path,new XMLSerializer().serializeToString(doc));
}
