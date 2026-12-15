export async function download(tabs,filename="Delivery reconciliation.xlsx"){
 const zip=new JSZip(),main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const esc=v=>String(v??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const relations=arr=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+arr.map(([t,target],i)=>'<Relationship Id="r'+i+'" Type="'+rel+'/'+t+'" Target="'+target+'"/>').join('')+'</Relationships>';
 zip.file('_rels/.rels',relations([['officeDocument','xl/workbook.xml']]));
 zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+tabs.map((_,i)=>'<Override PartName="/xl/worksheets/s'+i+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>');
 zip.file('xl/workbook.xml','<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+tabs.map(([name],i)=>'<sheet name="'+esc(name)+'" sheetId="'+(i+1)+'" r:id="r'+i+'"/>').join('')+'</sheets></workbook>');
 zip.file('xl/_rels/workbook.xml.rels',relations(tabs.map((_,i)=>['worksheet','worksheets/s'+i+'.xml'])));
 tabs.forEach(([,rows],i)=>zip.file('xl/worksheets/s'+i+'.xml','<worksheet xmlns="'+main+'"><cols>'+rows[0].map((_,c)=>'<col min="'+(c+1)+'" max="'+(c+1)+'" width="'+Math.min(90,Math.max(12,...rows.map(r=>String(r[c]??'').length+2)))+'" customWidth="1"/>').join('')+'</cols><sheetData>'+rows.map((row,j)=>'<row r="'+(j+1)+'">'+row.map(v=>typeof v==='boolean'?'<c t="b"><v>'+Number(v)+'</v></c>':typeof v==='number'?'<c><v>'+v+'</v></c>':'<c t="inlineStr"><is><t>'+esc(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>'));
 const a=document.createElement('a'),url=URL.createObjectURL(await zip.generateAsync({type:'blob'}));a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}

