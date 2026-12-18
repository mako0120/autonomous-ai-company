import {test} from 'node:test';
import assert from 'node:assert/strict';
import {staggeredSchedule} from './staggered-schedule.mjs';
test('10 pairs each 100us apart',()=>{const s=staggeredSchedule();assert.equal(s.firstPairs.length,10);assert.equal(s.firstPairs[0].users[0].offsetMicroseconds,'0');assert.equal(s.firstPairs[0].users[1].offsetMicroseconds,'100');assert.equal(s.firstPairs[9].users[1].offsetMicroseconds,'1900');});
test('100k clients fill 10 second period without overlap',()=>{const s=staggeredSchedule();assert.equal(s.offsetOf(99999),9999900n);assert.equal(s.eventAt(0,1),'10000000');assert.equal(s.eventAt(99999,0),'9999900');});
test('3h totals remain 108 million',()=>{const s=staggeredSchedule();assert.equal(s.rounds,'1080');assert.equal(s.messages,'108000000');assert.equal(s.eventAt(99999,1079),'10799999900');});
test('reject impossible precision or workload',()=>{for(const o of [{users:99999},{users:20},{pairs:50001},{gapMicroseconds:101},{gapMicroseconds:0},{durationSeconds:10801}])assert.throws(()=>staggeredSchedule(o));});
