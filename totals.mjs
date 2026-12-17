const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const marker='PDF value comparison';
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const parseXml=s=>new DOMParser().parseFromString(s,'application/xml');
function number(raw){
 const s=raw.trim();
 if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(s))return null;
 const n=Number(s.replaceAll(',',''));
 return Number.isFinite(n)?n:null;
}
function formula(f,v){return {f,v}}
function worksheet(group,amounts,results,owners,styles){
 const {file,pages,deliveries}=group;
 const invoices=new Map(),currencies=new Set(),warnings=new Set();
 const lines=[],items=[],missing=[];
 let net=0,extended=0,valid=0,unconfirmed=0;
 if(file.status!=='Completed')warnings.add('Incomplete PDF scan');
 for(const p of pages){
  const inv=p.invoice;
  if(!inv){
   if(p.issue||p.kind==='note'&&!p.text)warnings.add('Check source page '+p.source);
   continue;
  }
  const key=inv.number||p;
  if(!invoices.has(key))invoices.set(key,{values:new Set(),refs:[]});
  const record=invoices.get(key);
  record.refs.push(p.source);
  if(Number.isSafeInteger(inv.cents))record.values.add(inv.cents);
  if(inv.currency)currencies.add(inv.currency);
 }
 if(!invoices.size)warnings.add('No customs invoice found');
 if(!deliveries.size)warnings.add('No readable delivery number');
 if(currencies.size>1)warnings.add('Multiple invoice currencies. No conversion applied');
 for(const [key,{values,refs}] of invoices){
  const identified=typeof key==='string';
  const issue=!identified?'Invoice number unreadable':values.size>1?'Conflicting net amounts':!values.size?'Net amount unreadable':'';
  const value=issue?null:[...values][0]/100;
  if(issue)warnings.add(issue);
  else net+=[...values][0];
  lines.push([identified?key:'Unknown',value,issue||'Counted once',refs.join(' / ')]);
 }
 for(const [id,sources] of deliveries){
  const found=amounts.get(id);
  const result=results.get(id);
  if(!found){missing.push(id);items.push([id,null,null,null,null,null,'Missing from OGL',sources.join(' / ')]);continue}
  if(!result?.agrees)unconfirmed++;
  const shared=owners.get(id)>1;
  if(shared)warnings.add('Delivery '+id+' also occurs in another PDF');
  for(const {item,index,qty,price} of found){
   const q=number(qty),p=number(price);
   const issue=q===null||p===null;
   if(issue)warnings.add('Check missing or invalid K / O values');
   else{extended+=q*p;valid++}
   const r=lines.length+10+items.length;
   const status=[issue?'Check K / O':'',shared?'Shared delivery':'',result?.agrees?'':'Invoice unconfirmed'].filter(Boolean).join(' · ');
   items.push([id,Number(index),item,q,p,issue?null:formula('D'+r+'*E'+r,Number((q*p).toPrecision(15))),status||'Included',sources.join(' / ')]);
  }
 }
 if(missing.length)warnings.add(missing.length+(missing.length===1?' delivery number':' delivery numbers')+' missing from OGL');
 const incomplete=warnings.size>0;
 if(unconfirmed)warnings.add(unconfirmed+(unconfirmed===1?' delivery':' deliveries')+' with unconfirmed invoices included');
 const netValid=lines.length&&lines.every(r=>r[1]!==null)&&currencies.size<=1;
 const first=lines.length+10,last=first+items.length-1;
 const rounded=Math.sign(extended)*Math.round(Number((Math.abs(extended)*100).toPrecision(15)));
 const ogl=rounded/100;
 const diff=(net-rounded)/100;
 const status=incomplete?'Incomplete':unconfirmed?'Review':diff===0?'Equal':'Difference';
 const rows=[
  [marker,file.name],
  ['Currency',[...currencies].join(' / ')||'Check invoice','OGL values assumed to use the same currency.'],
  ['Customs net total','OGL total (K × O)','Customs less OGL','Status','Invoices','Deliveries','OGL items'],
  [netValid?formula('ROUND(SUM(B8:B'+(7+lines.length)+'),2)',net/100):null,
   valid?formula('ROUND(SUM(F'+first+':F'+last+'),2)',ogl):null,
   !incomplete&&valid?formula('ROUND(A4-B4,2)',diff):null,status,lines.length,deliveries.size,valid],
  ['Review notes',[...warnings].join(' | ')||'All delivery numbers found.'],
  ['Calculation','Each OGL row counts once per PDF. Missing or invalid values are excluded.'],
  ['Invoice No.','NET amount','Check','Invoice source pages'],
  ...lines,[],
  ['Delivery number','OGL row','Item number','Quantity (K)','Net price (O)','Line value','Review','Delivery source pages'],
  ...items
 ];
 const headings=new Set([1,3,7,first-1]);
 const body=rows.map((row,i)=>{
  const r=i+1;
  return '<row r="'+r+'">'+row.map((value,j)=>{
   if(value==null)return '';
   const ref=String.fromCharCode(65+j)+r;
   const style=headings.has(r)?styles.heading:(r===4&&j<3||r>=8&&r<first-1&&j===1||r>=first&&j===5)?styles.money:null;
   const cell='<c r="'+ref+'"'+(style?' s="'+style+'"':'');
   if(typeof value==='object')return cell+'><f>'+value.f+'</f><v>'+value.v+'</v></c>';
   if(typeof value==='number')return cell+'><v>'+value+'</v></c>';
   return cell+' t="inlineStr"><is><t>'+escape(value.slice(0,32767))+'</t></is></c>';
  }).join('')+'</row>';
 }).join('');
 const cols=[29,22,29,23,20,22,38,58].map((width,j)=>'<col min="'+(j+1)+'" max="'+(j+1)+'" width="'+width+'" customWidth="1"/>').join('');
 return '<worksheet xmlns="'+main+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+body+'</sheetData></worksheet>';
}
function append(parent,name,attrs){
 const node=parent.ownerDocument.createElementNS(parent.namespaceURI,name);
 for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
 parent.appendChild(node);
 return node;
}
function formatStyles(doc){
 const styles={};
 const xfs=doc?.getElementsByTagName('cellXfs')[0];
 if(!xfs)return styles;
 for(const [key,format] of [['money','4'],['heading','0']]){
  const fonts=doc.getElementsByTagName('fonts')[0];
  let font=0;
  if(key==='heading'){
   font=[...fonts.children].findIndex(f=>f.getElementsByTagName('b').length&&!f.getElementsByTagName('color').length);
   if(font<0){
    font=fonts.children.length;
    append(append(fonts,'font',{}),'b',{});
    fonts.setAttribute('count',font+1);
   }
  }
  const attrs={numFmtId:format,fontId:String(font),fillId:'0',borderId:'0',xfId:'0',applyNumberFormat:'1',applyFont:'1'};
  let index=[...xfs.children].findIndex(x=>Object.entries(attrs).every(([k,v])=>x.getAttribute(k)===v));
  if(index<0){
   index=xfs.children.length;
   append(xfs,'xf',attrs);
   xfs.setAttribute('count',index+1);
  }
  styles[key]=index;
 }
 return styles;
}
function sheetName(file,names){
 const base=file.split(/[\\/]/).pop().replace(/\.pdf$/i,'').replace(/[\\/:?*[\]]/g,'-').trim().replace(/^'+|'+$/g,'')||'PDF';
 for(let i=1;;i++){
  const suffix=i===1?'':' ('+i+')';
  const name=base.slice(0,31-suffix.length).replace(/[\uD800-\uDBFF]$/,'').replace(/[ ']+$/,'')+suffix;
  if(!names.has(name.toLowerCase()))return name;
 }
}
export async function addTotals(zip,{files,pages,rows},amounts,results,strings,mainPath){
 const groups=new Map(files.map(file=>[file.batch,{file,pages:[],deliveries:new Map()}]));
 const owners=new Map();
 for(const page of pages)groups.get(page.batch)?.pages.push(page);
 for(const row of rows){
  const group=groups.get(row.batch);
  if(!group||!row.delivery)continue;
  if(!group.deliveries.has(row.delivery)){
   group.deliveries.set(row.delivery,[]);
   owners.set(row.delivery,(owners.get(row.delivery)||0)+1);
  }
  group.deliveries.get(row.delivery).push(row.source);
 }
 const paths=['xl/workbook.xml','xl/_rels/workbook.xml.rels','[Content_Types].xml','xl/styles.xml'];
 const docs=await Promise.all(paths.map(async p=>zip.file(p)?parseXml(await zip.file(p).async('string')):null));
 const [book,rels,types,styleDoc]=docs;
 const styles=formatStyles(styleDoc);
 const sheets=book.getElementsByTagName('sheets')[0];
 const links=new Map([...rels.documentElement.children].map(n=>[n.getAttribute('Id'),n.getAttribute('Target')]));
 const names=new Set(['history']),existing=new Map();
 let id=0;
 for(const sheet of sheets.children){
  names.add(sheet.getAttribute('name').toLowerCase());
  id=Math.max(id,Number(sheet.getAttribute('sheetId')));
  const target=links.get(sheet.getAttributeNS(office,'id'));
  if(!target)continue;
  const path=target.startsWith('/')?target.slice(1):'xl/'+target;
  const entry=zip.file(path);
  if(!entry||path===mainPath)continue;
  const first=(await entry.async('string')).match(/<row\b[^>]*>[\s\S]*?<\/row>/)?.[0];
  if(!first)continue;
  const cells=[...parseXml(first).getElementsByTagName('c')].map(c=>c.getAttribute('t')==='s'?strings[Number(c.textContent)]:c.textContent);
  if(cells[0]===marker&&cells[1])existing.set(cells[1],path);
 }
 let rel=1;
 for(const group of groups.values()){
  let path=existing.get(group.file.name);
  if(!path){
   const name=sheetName(group.file.name,names);
   names.add(name.toLowerCase());
   do{path='xl/worksheets/sheet'+(++id)+'.xml'}while(zip.file(path));
   while(links.has('rId'+rel))rel++;
   const rid='rId'+rel++;
   const tab=append(sheets,'sheet',{name,sheetId:id});
   tab.setAttributeNS(office,'r:id',rid);
   append(rels.documentElement,'Relationship',{Id:rid,Type:office+'/worksheet',Target:path.slice(3)});
   append(types.documentElement,'Override',{PartName:'/'+path,ContentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml'});
  }
  zip.file(path,worksheet(group,amounts,results,owners,styles));
 }
 docs.forEach((doc,i)=>{if(doc)zip.file(paths[i],new XMLSerializer().serializeToString(doc))});
}
