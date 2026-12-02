import test from 'node:test';
import assert from 'node:assert/strict';
import { reclassifyCalendarGoal } from '../calendar-goal-edit.js';
import { occursOnDate, goalCalendarOccurrences, goalScheduleSegments, defaultOccurrenceDate } from '../goal-schedule.js';

const source = {id:'goal',title:'Цель',areaId:'other',initiativeId:'road',activityId:null,date:'2026-12-01',
  time:'23:00',endTime:'07:00',endDate:'',recurrence:{frequency:'daily',until:'2026-12-20'},doneDates:['2026-12-02'],
  completionDates:{'2026-12-02':'2026-12-03'},checklist:[{id:'check',title:'Пункт'}],checklistDoneByDate:{'2026-12-02':{check:true}}};
const classification = {areaId:'physio',initiativeId:'health',activityId:'dentistry'};
const change = (goal,scope,occurrenceDate='2026-12-02') => reclassifyCalendarGoal([goal],{goalId:goal.id,occurrenceDate,classification,scope,newId:'new'});
const dates = Array.from({length:30},(_,i)=>new Date(Date.UTC(2026,11,1+i)).toISOString().slice(0,10));
const slots = goals => goals.flatMap(g=>goalCalendarOccurrences(g,dates).flatMap(o=>goalScheduleSegments(o,dates).map(s=>[s.date,s.start,s.end].join(' ')))).sort();

test('reclassifying a single goal changes only its classification and ignores unrelated fields',()=>{
  const goal={...source,recurrence:null};
  const [changed]=reclassifyCalendarGoal([goal],{goalId:goal.id,classification:{...classification,title:'unwanted',time:'01:00'}});
  assert.deepEqual(changed,{...goal,...classification});
  assert.equal(goal.areaId,'other');
});
test('all occurrences retain time, recurrence, completion history and identity',()=>{
  const [changed]=change(source,'all');
  assert.deepEqual(changed,{...source,...classification});
  assert.deepEqual(slots([changed]),slots([source]));
});
test('one completed overnight occurrence detaches without a duplicate or lost completion',()=>{
  const before=JSON.stringify(source);
  const [series,one]=change(source,'one');
  assert.equal(JSON.stringify(source),before);
  assert.equal(series.areaId,'other');assert.equal(occursOnDate(series,'2026-12-02'),false);
  assert.equal(one.id,'new');assert.equal(one.recurrence,undefined);assert.equal(one.areaId,'physio');
  assert.equal(one.done,true);assert.equal(one.completedDate,'2026-12-03');assert.equal(one.checklist[0].done,true);
  assert.deepEqual(slots([series,one]),slots([source]));
});
test('future changes preserve past classification and the phase of fortnightly repeats',()=>{
  const goal={...source,date:'2026-12-01',recurrence:{frequency:'custom',unit:'week',interval:2,weekdays:[2,4],until:'2027-01-31'}};
  const [past,future]=change(goal,'future','2026-12-03');
  assert.equal(past.areaId,'other');assert.equal(future.areaId,'physio');
  assert.equal(past.recurrence.until,'2026-12-02');assert.equal(future.recurrence.anchorDate,'2026-12-01');
  assert.equal(occursOnDate(future,'2026-12-15'),true);assert.equal(occursOnDate(future,'2026-12-08'),false);
  assert.deepEqual(slots([past,future]),slots([goal]));
});
test('untimed goals and multiday series can change classification without needing a timed range',()=>{
  const untimed={...source,time:'без времени',endTime:''};
  const [series,one]=change(untimed,'one');
  assert.equal(one.time,'без времени');assert.equal(one.endTime,'');
  assert.equal(occursOnDate(series,one.date),false);
  const multiday={...source,time:'10:00',endTime:'21:00',endDate:'2026-12-03',recurrence:{frequency:'weekly'}};
  const split=change(multiday,'future','2026-12-08');
  assert.equal(split[1].endDate,'2026-12-10');
  assert.deepEqual(slots(split),slots([multiday]));
});
test('completion-based future split keeps the next pending occurrence',()=>{
  const goal={...source,recurrence:{frequency:'custom',unit:'day',interval:2,basis:'completion'},doneDates:['2026-12-01'],completionDates:{'2026-12-01':'2026-12-02'}};
  const [,future]=change(goal,'future','2026-12-04');
  assert.equal(defaultOccurrenceDate(future,'2026-12-03'),'2026-12-04');
});
test('invalid or stale classification requests leave the source unchanged',()=>{
  const before=JSON.stringify(source);
  assert.throws(()=>change(source,'one','2026-11-30'));
  assert.throws(()=>change(source,'bad'));
  assert.throws(()=>reclassifyCalendarGoal([source],{goalId:'missing',classification}));
  assert.throws(()=>reclassifyCalendarGoal([source],{goalId:source.id,classification:{}}));
  assert.equal(JSON.stringify(source),before);
});
