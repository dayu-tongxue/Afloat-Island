import {test} from 'node:test';import assert from 'node:assert/strict';import {timerFontSize} from './src/timerLayout.ts';
test('timer readout keeps preferred size when room, fits short panel and long time',()=>{
 assert.equal(timerFontSize(360,108,150),56);
 assert.equal(timerFontSize(360,47,150),47);
 assert.equal(timerFontSize(240,100,400),33.6);
 assert.equal(timerFontSize(10,10,100),32);
 assert.equal(timerFontSize(360,108,0),56);
});
