import test from 'node:test';
import assert from 'node:assert/strict';
import {deleteCalendarGoal} from '../calendar-goal-edit.js';
import {occursOnDate,goalCalendarOccurrences,goalScheduleSegments,defaultOccurrenceDate} from '../goal-schedule.js';

const series={id:'work',title:'AIR / Сколково',date:'2026-12-01',time:'12:00',endTime:'20:00',
  recurrence:{frequency:'daily',until:'2026-12-24'},doneDates:['2026-12-01'],
  completionDates:{'2026-12-01':'2026-12-01'},excludedDates:['2026-12-03'],
  checklist:[{id:'check',title:'Задача',done:false}],checklistDoneByDate:{'2026-12-01':{check:true}}};
const other={id:'other',title:'Другая цель',date:'2026-12-02',time:'12:00',endTime:'13:00'};
const remove=(goals,date,scope='one')=>deleteCalendarGoal(goals,{goalId:'work',occurrenceDate:date,scope});

test('deleting one occurrence keeps its series, neighbours, history and unrelated goals intact',()=>{
  const goals=[series,other],before=structuredClone(goals);
  const result=remove(goals,'2026-12-02');
  assert.deepEqual(goals,before);
  assert.equal(result.length,2);assert.equal(result[1],other);
  assert.equal(occursOnDate(result[0],'2026-12-01'),true);
  assert.equal(occursOnDate(result[0],'2026-12-02'),false);
  assert.equal(occursOnDate(result[0],'2026-12-03'),false);
  assert.equal(occursOnDate(result[0],'2026-12-04'),true);
  assert.deepEqual(result[0].checklist,series.checklist);
  assert.deepEqual(result[0].completionDates,series.completionDates);
});

test('deleting this and following ends the series before the selected occurrence and preserves past history',()=>{
  const source={...series,doneDates:['2026-12-01','2026-12-05'],completionDates:{'2026-12-01':'2026-12-01','2026-12-05':'2026-12-05'},
    checklistDoneByDate:{'2026-12-01':{check:true},'2026-12-05':{check:true}}};
  const [past]=remove([source],'2026-12-04','future');
  assert.equal(past.recurrence.until,'2026-12-03');
  assert.equal(occursOnDate(past,'2026-12-02'),true);
  assert.equal(occursOnDate(past,'2026-12-04'),false);
  assert.equal(occursOnDate(past,'2026-12-05'),false);
  assert.deepEqual(past.doneDates,['2026-12-01']);
  assert.deepEqual(past.completionDates,series.completionDates);
  assert.deepEqual(past.checklistDoneByDate,series.checklistDoneByDate);
});

test('entire series and future from the first occurrence remove only the selected goal',()=>{
  for(const scope of ['all','future']) assert.deepEqual(remove([series,other],series.date,scope),[other]);
  assert.deepEqual(remove([series,other],'2026-12-04','all'),[other]);
});

test('standalone multi-day and untimed goals are removed completely',()=>{
  for(const source of [{...series,recurrence:null,endDate:'2026-12-03'}, {...series,recurrence:null,time:'без времени',endTime:''}]) {
    assert.deepEqual(remove([source,other],source.date),[other]);
  }
});

test('deleting an overnight occurrence removes both visible segments, not the next night',()=>{
  const sleep={...series,time:'23:00',endTime:'07:00',excludedDates:[]};
  const [updated]=remove([sleep],'2026-12-01');
  const occurrences=goalCalendarOccurrences(updated,['2026-12-01','2026-12-02','2026-12-03']);
  assert.equal(occurrences.some(goal=>goal.occurrenceDate==='2026-12-01'),false);
  assert.equal(occurrences.some(goal=>goal.occurrenceDate==='2026-12-02'),true);
  const segments=occurrences.flatMap(goal=>goalScheduleSegments(goal,['2026-12-02']));
  assert.deepEqual(segments.map(segment=>[segment.start,segment.end]),[[23,24]]);
});

test('untimed recurring goals retain their date-only scheduling when one occurrence is deleted',()=>{
  const [updated]=remove([{...series,time:'без времени',endTime:''}],'2026-12-02');
  assert.deepEqual(goalCalendarOccurrences(updated,['2026-12-01','2026-12-02','2026-12-04']).map(goal=>goal.date),['2026-12-01','2026-12-04']);
  assert.equal(updated.time,'без времени');
});

test('completion-based repeats advance after deletion without resurrecting a completed occurrence',()=>{
  const source={...series,excludedDates:[],recurrence:{frequency:'custom',unit:'day',interval:2,basis:'completion'}};
  const [pastHidden]=remove([source],'2026-12-01');
  assert.equal(occursOnDate(pastHidden,'2026-12-01'),false);
  assert.equal(defaultOccurrenceDate(pastHidden,'2026-12-02'),'2026-12-03');
  const [pendingHidden]=remove([pastHidden],'2026-12-03');
  assert.equal(defaultOccurrenceDate(pendingHidden,'2026-12-02'),'2026-12-05');
});

test('invalid, missing and stale deletion requests leave the original data unchanged',()=>{
  const before=JSON.stringify(series);
  assert.throws(()=>remove([series],'2026-12-02','bad'));
  assert.throws(()=>remove([series],'2026-12-03'));
  assert.throws(()=>remove([series],'2026-11-30'));
  assert.throws(()=>remove([series],'2026-12-25'));
  assert.throws(()=>remove([],'2026-12-02'));
  assert.equal(JSON.stringify(series),before);
});
