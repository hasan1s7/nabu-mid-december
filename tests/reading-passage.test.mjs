import test from 'node:test';
import assert from 'node:assert/strict';
import {LANGUAGES} from '../public/nabu-core.js';
import {analyzeSourceText,scriptOf} from '../public/lexa-core.js';
import {readingPacks,readings,targetFor,wordReading,makeOptions,gradeChoice} from '../public/lexa-reading.js';

test('Every registered learning language ships the passage journey',()=>{
  assert.deepEqual(Object.keys(readingPacks).sort(),LANGUAGES.map(l=>l[0]).sort());
});
for(const [code] of LANGUAGES)test('Source and practice coverage: '+code,()=>{
  const pack=readingPacks[code],source={language:code,text:pack.line};
  const hits=analyzeSourceText(pack.line,scriptOf(code,pack.line),code).lines.flatMap(l=>l.segs||[]).filter(x=>x.s===pack.word);
  assert.equal(hits.length,2);
  assert.equal(targetFor(source,hits[1]).id,'book');
  assert.equal(targetFor({...source,text:'edited '+source.text},hits[1]),null);
  const words=readings(code,'words');assert.ok(words.length>=370);
  for(const w of words){
    const first=analyzeSourceText(w.text,scriptOf(code,w.text),code).terms[0]?.occurrences[0];
    assert.ok(first,w.id);
    const match=targetFor({language:code,text:w.text,readingItem:w.id},first);
    assert.equal(match?.id,w.id);
    for(const [output] of LANGUAGES){
      const opts=makeOptions(match,output);
      assert.equal(opts.length,3,w.id+' / '+output);
      assert.equal(new Set(opts.map(o=>o.label)).size,3);
      assert.equal(opts.find(o=>o.id===w.id).label,wordReading(w.id,code).meaning(output));
    }
  }
  const passages=readings(code).slice(1);assert.ok(passages.length>=45);
  for(const passage of passages){
    const src={language:code,text:passage.text,readingItem:passage.id};
    const matches=analyzeSourceText(src.text,scriptOf(code,src.text),code).terms.flatMap(t=>t.occurrences).map(r=>targetFor(src,r));
    assert.ok(matches.some(m=>m?.id===passage.id),passage.id+' has no selectable expression');
  }
});
test('First responses survive retry and duplicate clicks',()=>{
  const a={support:[],itemId:'home.house',responses:[]};
  gradeChoice(a,'work.book');gradeChoice(a,'home.house');assert.equal(a.responses.length,1);
  a.retry=true;gradeChoice(a,'home.house');
  assert.deepEqual(a.responses.map(r=>[r.correct,r.independent]),[[false,true],[true,false]]);
});
