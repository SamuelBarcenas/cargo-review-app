const byId=id=>document.getElementById(id);
const fallback=[];
let database;
function openDatabase(){
 if(!database)database=new Promise((resolve,reject)=>{
  const request=indexedDB.open('cargo-review-history',1);
  request.onupgradeneeded=()=>{
   const store=request.result.createObjectStore('uploads',{keyPath:'id',autoIncrement:true});
   store.createIndex('fingerprint','fingerprint');
  };
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
 });
 return database;
}
function storageWarning(){
 byId('history-warning').textContent='File history storage is unavailable. Duplicate checks may be incomplete and new entries may last only until this tab closes.';
}
async function lookup(fingerprint){
 const recent=fallback.find(entry=>entry.fingerprint===fingerprint);
 if(recent)return recent;
 try{
  const db=await openDatabase();
  return await new Promise((resolve,reject)=>{
   const store=db.transaction('uploads').objectStore('uploads');
   const request=store.index('fingerprint').openCursor(fingerprint,'prev');
   request.onsuccess=()=>resolve(request.result?.value);
   request.onerror=()=>reject(request.error);
  });
 }catch{storageWarning()}
}
export async function checkUpload(file,type){
 const bytes=await file.arrayBuffer();
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 const fingerprint=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
 const prior=await lookup(fingerprint);
 if(prior){
  const message=[file.name+' has been uploaded before.','Previous filename: '+prior.name,
   new Date(prior.time).toLocaleString()+' · '+prior.status,'Process it again? Cancel skips this file.'];
  if(!confirm(message.join('\n')))return null;
 }
 return {name:file.name,type,fingerprint};
}
export async function recordUpload(entry,status,pages){
 const record={...entry,time:Date.now(),status,pages};
 try{
  const db=await openDatabase();
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('uploads','readwrite');
   tx.oncomplete=resolve;
   tx.onabort=()=>reject(tx.error);
   tx.objectStore('uploads').add(record);
  });
 }catch{fallback.unshift(record);storageWarning()}
 if(!byId('history-view').hidden)await loadHistory();
}
let entries=[],page=0;
const pageSize=50;
function showHistory(){
 const query=byId('history-search').value.trim().toLowerCase();
 const results=entries.filter(entry=>entry.name.toLowerCase().includes(query));
 const start=page*pageSize;
 const body=byId('history-rows');
 body.replaceChildren();
 for(const entry of results.slice(start,start+pageSize)){
  const row=body.insertRow();
  for(const value of [entry.name,entry.type,new Date(entry.time).toLocaleString(),entry.pages??'—',entry.status]){
   row.insertCell().textContent=value;
  }
 }
 byId('history-count').textContent=results.length?
  (start+1)+'–'+Math.min(start+pageSize,results.length)+' of '+results.length:
  query?'No matching filenames.':'No files processed in this browser yet.';
 byId('history-prev').disabled=page===0;
 byId('history-next').disabled=start+pageSize>=results.length;
}
async function loadHistory(){
 let saved=[];
 try{
  const db=await openDatabase();
  saved=await new Promise((resolve,reject)=>{
   const request=db.transaction('uploads').objectStore('uploads').getAll();
   request.onsuccess=()=>resolve(request.result);
   request.onerror=()=>reject(request.error);
  });
 }catch{storageWarning()}
 entries=[...fallback,...saved.reverse()];
 showHistory();
}
function switchView(){
 const history=location.hash==='#history';
 byId('workspace').hidden=history;
 byId('history-view').hidden=!history;
 if(history){page=0;loadHistory()}
}
byId('history-search').oninput=()=>{page=0;showHistory()};
byId('history-prev').onclick=()=>{page--;showHistory()};
byId('history-next').onclick=()=>{page++;showHistory()};
window.addEventListener('hashchange',switchView);
switchView();
