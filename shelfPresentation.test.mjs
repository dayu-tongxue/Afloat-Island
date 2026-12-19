import {test} from 'node:test';import assert from 'node:assert/strict';
import {SHELF_TILE_LIMIT,splitShelfName,fitShelfName,shelfSize,shelfWindow} from './src/shelfPresentation.ts';
test('four-file threshold and two-column virtual ranges preserve all odd entries',()=>{
 assert.equal(SHELF_TILE_LIMIT,4);
 for(const count of [0,1,3,4,5,11,100]){const {first,end,total}=shelfWindow(count,0,10000);assert.equal(first,0);assert.equal(total,Math.ceil(count/2));assert.equal(end,total);const ids=Array.from({length:end-first},(_,i)=>[i*2,i*2+1]).flat().filter(i=>i<count);assert.equal(ids.length,count);}
 const range=shelfWindow(100,1000,180);assert.ok(range.first>0);assert.ok(range.end-range.first<15);
});
test('name keeps short extension, head and tail, handles folders and Unicode',()=>{
 assert.deepEqual(splitShelfName('项目.最终.docx',false),{stem:'项目.最终',extension:'.docx'});
 for(const name of ['.gitignore','folder.name','没有扩展名'])assert.equal(splitShelfName(name,true).extension,'');
 assert.equal(splitShelfName('name.longextension',false).extension,'');
 const measure=s=>Array.from(s).length;
 const fitted=fitShelfName('abcdefghijklmnop','.docx',14,measure);
 assert.ok(fitted.startsWith('abc'));assert.ok(fitted.endsWith('op'));assert.ok(measure(fitted+'.docx')<=14);
 assert.equal(fitShelfName('短名','.txt',100,measure),'短名');
 assert.ok(!fitShelfName('😀😀😀😀😀😀','.png',8,measure).includes('\uFFFD'));
});
test('size distinguishes unknown, zero bytes, shortcut bytes and binary units',()=>{
 assert.equal(shelfSize(null),'—');assert.equal(shelfSize(undefined),'—');assert.equal(shelfSize(0),'0 B');assert.equal(shelfSize(523),'523 B');assert.equal(shelfSize(1024),'1.0 KB');assert.equal(shelfSize(10240),'10 KB');assert.equal(shelfSize(220*1024*1024),'220 MB');
});
