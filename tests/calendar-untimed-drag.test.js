import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {editCalendarGoal,calendarGoalBounds} from '../calendar-goal-edit.js';
import {occursOnDate,defaultOccurrenceDate} from '../goal-schedule.js';

const goal={id:'goal',title:'Купить билеты',areaId:'other',date:'2026-12-01',time:'без времени',endTime:'',endDate:'',description:'Заметка',checklist:[{id:'c',title:'Пункт'}]};
const move=(source,date,scope='one',occurrenceDate=source.date)=>editCalendarGoal([source],{goalId:source.id,occurrenceDate,range:{date},untimed:true,scope,newId:'new'});
test('moving a date-only goal changes its date without creating time or changing its identity',()=>{
  const [updated]=move(goal,'2026-12-03');
  assert.deepEqual(updated,{...goal,date:'2026-12-03'});
  assert.equal(goal.date,'2026-12-01');assert.equal(calendarGoalBounds(updated),null);
});
test('one untimed repeat detaches, preserves completion, and leaves no copy on the old day',()=>{
  const source={...goal,recurrence:{frequency:'weekly'},doneDates:['2026-12-08'],completionDates:{'2026-12-08':'2026-12-09'}};
  const [series,one]=move(source,'2026-12-10','one','2026-12-08');
  assert.equal(occursOnDate(series,'2026-12-08'),false);assert.equal(occursOnDate(series,'2026-12-15'),true);
  assert.equal(one.date,'2026-12-10');assert.equal(one.time,'без времени');assert.equal(one.done,true);assert.equal(one.completedDate,'2026-12-09');
  assert.equal(one.recurrence,undefined);
});
test('all and future untimed repeats shift weekdays, phase and end date but preserve past when split',()=>{
  const source={...goal,recurrence:{frequency:'custom',unit:'week',interval:2,weekdays:[2,4],until:'2027-01-31'}};
  const [all]=move(source,'2026-12-04','all','2026-12-03');
  assert.deepEqual(all.recurrence.weekdays,[3,5]);assert.equal(all.recurrence.until,'2027-02-01');assert.equal(all.time,'без времени');
  const [past,future]=move(source,'2026-12-04','future','2026-12-03');
  assert.equal(occursOnDate(past,'2026-12-01'),true);assert.equal(occursOnDate(past,'2026-12-03'),false);
  assert.equal(occursOnDate(future,'2026-12-04'),true);assert.equal(occursOnDate(future,'2026-12-09'),false);assert.equal(occursOnDate(future,'2026-12-16'),true);
  assert.equal(calendarGoalBounds(future),null);
});
test('month-end and completion-based untimed repeats retain their recurrence semantics',()=>{
  const monthly={...goal,date:'2027-01-31',recurrence:{frequency:'monthly'}};
  const [updated]=move(monthly,'2027-03-02','all','2027-02-28');
  assert.equal(occursOnDate(updated,'2027-04-02'),true);assert.equal(calendarGoalBounds(updated),null);
  const completion={...goal,recurrence:{frequency:'custom',unit:'day',interval:2,basis:'completion'},doneDates:['2026-12-01'],completionDates:{'2026-12-01':'2026-12-02'}};
  const [,future]=move(completion,'2026-12-05','future','2026-12-04');
  assert.equal(defaultOccurrenceDate(future,'2026-12-03'),'2026-12-05');
});
test('invalid dates and timed goals cannot be changed by the untimed drag transaction',()=>{
  for(const date of ['','oops','2026-02-30'])assert.throws(()=>move(goal,date));
  assert.throws(()=>move({...goal,time:'12:00',endTime:'13:00'},'2026-12-02'));
});

const code=readFileSync(new URL('../calendar-goal-gestures.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replaceAll('export function','function');
function setup(t,month=false){
  t.mock.timers.enable({apis:['setTimeout']});
  class Element extends EventTarget {
    children=[];isConnected=true;scrollTop=0;offsetWidth=240;offsetHeight=60;style={setProperty(){}};
    classes=new Set();classList={add:(name)=>this.classes.add(name),remove:(name)=>this.classes.delete(name)};
    append(...nodes){this.children.push(...nodes);}remove(){this.removed=true;}
    get lastChild(){return this.children.at(-1);}
    getBoundingClientRect(){return {left:0,right:300,top:0,bottom:800};}
  }
  const root=new Element(),card=new Element(),browser=new EventTarget(),body=new Element();
  Object.assign(browser,{innerWidth:500,innerHeight:850});
  card.dataset={calendarGoalOpen:'goal',occurrenceDate:goal.date};
  const cells=[0,1,2].map(i=>{const cell=new Element();cell.dataset=month?{monthDate:`2026-12-0${i+1}`}:{untimedDate:`2026-12-0${i+1}`};cell.getBoundingClientRect=()=>({left:i*100,right:i*100+100,top:0,bottom:month?800:35});return cell;});
  root.closest=()=>month?null:root;
  root.querySelectorAll=selector=>selector.includes('data-week-date')?cells.map(cell=>({dataset:{weekDate:cell.dataset.untimedDate},getBoundingClientRect:()=>cell.getBoundingClientRect()})):cells;
  card.closest=selector=>selector==='.calendar-untimed-goal'?card:selector==='.calendar-untimed-day'?cells[0]:null;
  const changed=[];
  const ctx=vm.createContext({window:browser,document:{createElement:()=>new Element(),body},performance:{now:()=>100},
    getComputedStyle:()=>({getPropertyValue:()=>'#999'}),setTimeout,clearTimeout,calendarGoalBounds,root,goal,changed});
  vm.runInContext(code+'\nbindUntimedCalendarGoalGestures({root,getGoal:()=>goal,onChange:v=>changed.push(v)});',ctx);
  const send=(target,type,props={})=>{const event=new Event(type,{cancelable:true});for(const [key,value] of Object.entries({target:card,pointerId:1,pointerType:'mouse',isPrimary:true,button:0,clientX:50,clientY:18,...props}))Object.defineProperty(event,key,{value});target.dispatchEvent(event);return event;};
  return {changed,cells,card,body,down:p=>send(root,'pointerdown',p),move:p=>send(browser,'pointermove',p),up:p=>send(browser,'pointerup',p),
    escape:()=>send(browser,'keydown',{key:'Escape'}),cancel:()=>send(browser,'pointercancel'),advance:ms=>t.mock.timers.tick(ms),
    click:()=>{const event=new Event('click',{cancelable:true});Object.defineProperty(event,'target',{value:{closest:()=>root}});return ctx.consumeCalendarGestureClick(event);}};
}
test('an untimed click still opens the card; dragging into the hourly area changes only the date and consumes the click',t=>{
  const h=setup(t);h.down();h.move({clientX:52});h.up();assert.equal(h.changed.length,0);assert.equal(h.click(),false);
  h.down();h.move({clientX:150,clientY:300});assert.ok(h.cells[1].classes.has('is-untimed-drop-target'));
  h.up({clientX:150,clientY:300});assert.equal(h.changed[0].range.date,'2026-12-02');assert.equal(h.changed[0].range.time,undefined);assert.equal(h.changed[0].untimed,true);assert.equal(h.click(),true);
});
test('untimed drops outside, on the original day, Escape, and pointer cancellation do not save',t=>{
  const h=setup(t);
  for(const cancel of [()=>h.up({clientX:400}),()=>{h.escape();h.up({clientX:150});},()=>{h.cancel();h.up({clientX:150});},()=>h.up({clientX:50})]){h.down();h.move({clientX:150});cancel();}
  assert.equal(h.changed.length,0);assert.ok(h.body.children.every(node=>node.removed));
});
test('touch swipes scroll the untimed strip; holding then dragging moves a task',t=>{
  const h=setup(t);h.down({pointerType:'touch'});h.move({pointerType:'touch',clientY:40});h.advance(400);h.up({pointerType:'touch',clientY:40});assert.equal(h.changed.length,0);
  h.down({pointerType:'touch'});h.advance(350);h.move({pointerType:'touch',clientX:250});h.up({pointerType:'touch',clientX:250});assert.equal(h.changed[0].range.date,'2026-12-03');
});
test('month cells accept untimed goals while right click and secondary pointers do not move them',t=>{
  const h=setup(t,true);h.down({button:2});h.move({clientX:150});h.up({clientX:150});assert.equal(h.changed.length,0);
  h.down();h.move({clientX:150,pointerId:2});h.up({clientX:150,pointerId:2});assert.equal(h.changed.length,0);
  h.move({clientX:150,clientY:400});h.up({clientX:150,clientY:400});assert.equal(h.changed[0].range.date,'2026-12-02');
});
