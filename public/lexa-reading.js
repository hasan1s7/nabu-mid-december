import graph from '../data/wordgraph-source.json' with {type:'json'};
import packs from './lexa-reading-packs.json' with {type:'json'};
import phraseBank from '../data/phrasebank-source.json' with {type:'json'};
import {languageCode, validSpan} from './lexa-core.js';

export const readingPacks = packs;
const dialogues = new Map(phraseBank.concepts.map(row => [row.id,row]));
const concepts=new Map(graph.concepts.map(c=>[c.id,c]));
const formIndex=new Map();
for(const c of concepts.values()){
  for(const [code,form] of Object.entries(c.terms)){
    const key=code+'|'+form.normalize('NFC');
    if(!formIndex.has(key))formIndex.set(key,new Set());
    formIndex.get(key).add(c.id);
  }
}
export function bankSenses(code,form){
  return [...(formIndex.get(code+'|'+form.normalize('NFC'))||[])].map(id=>concepts.get(id));
}
export function wordReading(id,code){
  const c=concepts.get(id);return c?.terms[code]?{id,code,scope:c.terms[code],category:c.category,meaning:output=>output==='en'?c.sense:c.terms[output]}:null;
}
export function readings(code,kind='passages') {
  if (!packs[code]) return [];
  if(kind==='words')return [...concepts.values()].filter(c=>c.terms[code]).map(c=>({id:c.id,text:c.terms[code],title:bankSenses(code,c.terms[code]).length>1?c.terms[code]+' — '+c.sense:c.terms[code]}));
  const rows = [{id:'book', text:packs[code].line, title:packs[code].word}];
  for (const row of dialogues.values()) {
    const text=row.details?.examples?.[code], title=row.terms?.[code];
    if (text && title && text.includes(title)) rows.push({id:row.id,text,title});
  }
  return rows;
}

// Phrase meanings apply to the entire expression. A tap inside the expression
// keeps its own origin and exposes the larger scope explicitly.
export function targetFor(source, range) {
  const code=languageCode(source?.language), pack=packs[code];
  if (!pack || !range || !validSpan(source.text,range.start,range.end)) return null;
  const surface=source.text.slice(range.start,range.end);
  if(source.text===pack.line && surface===pack.word)
    return {id:'book',code,scope:surface,meaning:output=>packs[output]?.meanings.book};
  const word=wordReading(source.readingItem,code);
  if(word && source.text===word.scope)return word;
  const row=dialogues.get(source.readingItem);
  if(!row || row.details?.examples?.[code]!==source.text) return null;
  const phrase=row.terms[code];
  if(!phrase) return null;
  let pos=source.text.indexOf(phrase);
  while(pos>=0){
    if(pos<=range.start && range.end<=pos+phrase.length)
      return {id:row.id,code,scope:phrase,meaning:output=>row.terms[output]};
    pos=source.text.indexOf(phrase,pos+phrase.length);
  }
  return null;
}

export function makeOptions(item,output){
  const pack=packs[output];
  if(!pack) return [];
  // Draft dialogues use a reveal-and-compare activity. No distractor or
  // independent lexical assessment is inferred from translation equivalents.
  if(concepts.has(item.id)){
    const used=new Set([item.meaning(output)]),options=[{id:item.id,label:item.meaning(output)}];
    const seenCategories=new Set([item.category]);
    for(const id of ['food.bread','home.house','work.book','nature.sun','animals.cat','food.water']){
      const foil=wordReading(id,item.code);
      if(!foil||seenCategories.has(foil.category)||used.has(foil.meaning(output))||foil.scope===item.scope)continue;
      options.push({id,label:foil.meaning(output)});used.add(foil.meaning(output));seenCategories.add(foil.category);
      if(options.length===3)break;
    }
    return options.length===3?options:[];
  }
  if(item.id!=='book') return [];
  return Object.entries(pack.meanings).map(([id,label])=>({id,label}));
}

// Each attempt has its own key. A unique reservation for a fresh prompt is
// made in the same transaction as its start, including across tabs.
export function startReadingAttempt(db,attempt){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['attempts','shown'],'readwrite');
    const seen=tx.objectStore('shown');
    const key=[attempt.owner,attempt.promptId];
    const req=seen.get(key);
    req.onsuccess=()=>{
      if(attempt.fresh && req.result) attempt.support.push('previously-presented');
      seen.put(true,key);
      tx.objectStore('attempts').add(attempt);
    };
    tx.oncomplete=()=>resolve(attempt);
    tx.onabort=()=>reject(tx.error||Error('Could not save this attempt.'));
  });
}
export function changeReadingAttempt(db,id,owner,update){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('attempts','readwrite'),s=tx.objectStore('attempts'),q=s.get(id);
    let next;
    q.onsuccess=()=>{next=q.result;if(!next || next.owner!==owner){tx.abort();return;}update(next);s.put(next);};
    tx.oncomplete=()=>resolve(next);tx.onabort=()=>reject(tx.error||Error('Could not update this attempt.'));
  });
}
export function openReadingHistory(){
  return new Promise((resolve,reject)=>{
    const q=indexedDB.open('nabu-lexa-reading-checks',2);
    let abandoned=false;
    q.onupgradeneeded=event=>{
      if(event.oldVersion<1){q.result.createObjectStore('attempts',{keyPath:'id'});q.result.createObjectStore('shown');}
      q.transaction.objectStore('attempts').createIndex('owner-language-time',['owner','code','opened']);
    };
    q.onsuccess=()=>{const db=q.result;if(abandoned){db.close();return;}db.onversionchange=()=>db.close();resolve(db);};
    q.onerror=()=>reject(q.error);
    q.onblocked=()=>{abandoned=true;reject(Error('Storage is busy.'));};
  });
}
export function recentReadingAttempts(db,owner,code){
  return new Promise((resolve,reject)=>{
    const rows=[],tx=db.transaction('attempts'),idx=tx.objectStore('attempts').index('owner-language-time');
    const req=idx.openCursor(IDBKeyRange.bound([owner,code,0],[owner,code,Number.MAX_SAFE_INTEGER]),'prev');
    req.onsuccess=()=>{const cursor=req.result;if(cursor && rows.length<12){rows.push(cursor.value);cursor.continue();}};
    tx.oncomplete=()=>resolve(rows);tx.onabort=()=>reject(tx.error);
  });
}
export function gradeChoice(attempt,choice){
  if(attempt.closed||attempt.responses.length&&!attempt.retry)return;
  const assistance=[...attempt.support];
  if(attempt.responses.length)assistance.push('previous-feedback');
  attempt.responses.push({choice,correct:choice===attempt.itemId,assistance,independent:assistance.length===0,at:Date.now()});
  attempt.retry=false;
}
