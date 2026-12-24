import { test } from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const file=JSON.parse(readFileSync('public/LJ-Week.scriptable','utf8'))
const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor
async function render({mode='widget',tap='',at='2026-12-27T09:29:59Z',offline=false,denied=false,adjacent=false}={}){
 const labels=[],links=[],cache=new Map(),keys=new Map()
 const week={label:'21 – 27 Dec',days:Array.from({length:7},(_,i)=>({label:'day'+i,iso:'2026-12-'+(21+i),count:i===4?5:0,items:i===4?Array.from({length:3},()=>({owner:'Lee',title:'Lunch',time:'12 pm'})):[]}))}
 if(adjacent) {
  for(const [i,label,title] of [[3,'Thu 24','Dinner with friends'],[4,'Fri 25','Lunch']]){
   Object.assign(week.days[i],{label,count:1,items:[{title,owner:i===3?'James':'Lee',time:'12 pm'}]})
  }
 }
 const response={week,next:{...week,label:'28 Dec – 3 Jan'},rollover:Date.parse('2026-12-27T09:30:00Z')/1000}
 if(mode==='widget'||tap)keys.set('lj.week.key.v1','sample')
 cache.set('file',JSON.stringify(response))
 class Stack{
  set url(value){links.push(value)}
  addRefreshButton(title){labels.push(title)}
  children=[]
  addStack(){const child=new Stack();this.children.push(child);return child}
  addText(t){this.children.push(t);labels.push(t);return {}}
  centerAlignContent(){} addSpacer(n){this.children.push(n)} setPadding(){} layoutVertically(){} presentLarge(){}
 }
 let widget
 const posted=[],opened=[]
 const globals={args:{queryParameters:{ljDay:tap}},Safari:{open:url=>opened.push(url)},ListWidget:Stack,Color:class{},Size:class{constructor(width){this.width=width}},Font:{systemFont(){},semiboldSystemFont(){}},Device:{screenSize:()=>({width:390,height:844})},config:{runsInWidget:mode==='widget',widgetFamily:'large'},
  Date:class extends Date {static now(){return Date.parse(at)}},Script:{name:()=>"LJ Week",setWidget(w){widget=w},complete(){}},
  Alert:class{addSecureTextField(){} addAction(){} addCancelAction(){} presentAlert(){return 0} textFieldValue(){return 'sample'}},
  FileManager:{local:()=>({cacheDirectory:()=>'',joinPath:()=>'file',fileExists:k=>cache.has(k),readString:k=>cache.get(k),writeString:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
  Keychain:{contains:k=>keys.has(k),get:k=>keys.get(k),set:(k,v)=>keys.set(k,v),remove:k=>keys.delete(k)},
  Request:class{async loadJSON(){posted.push(JSON.parse(this.body));if(offline)throw Error();this.response={statusCode:denied?403:200};return denied?{}:tap?{ok:true}:response}}
 }
 await new AsyncFunction(...Object.keys(globals),file.script)(...Object.values(globals))
 return {labels,links,keys,cache,widget,posted,opened}
}
test('import, preview and private key pairing',async()=>{
 assert.equal(file.name,'LJ Week')
 const {keys,links,labels}=await render({mode:'app'})
 assert.equal(keys.size,1)
 assert.equal(links[0],'shortcuts://run-shortcut?name=Open%20LJ')
 assert.deepEqual(links.slice(1),Array.from({length:7},(_,i)=>'scriptable:///run/LJ%20Week?ljDay=2026-12-'+(21+i)))
 assert.ok(labels.includes('+2'))
 assert.ok(labels.includes('↻'))
})
test('Sunday Melbourne cutoff and offline preload',async()=>{
 const before=await render()
 assert.equal(before.widget.refreshAfterDate.toISOString(),'2026-12-27T09:30:00.000Z')
 const after=await render({at:'2026-12-27T09:30:00Z',offline:true})
 assert.ok(after.labels.includes('Offline · 28 Dec – 3 Jan'))
})
test('revocation clears cache and key',async()=>{
 const result=await render({denied:true})
 assert.equal(result.cache.size+result.keys.size+result.links.length,0)
})

test('day tap submits only the selected date with the widget key and opens saved LJ',async()=>{
 const {posted,opened}=await render({mode:'app',tap:'2026-12-26'})
 assert.deepEqual(posted,[{action:'selectDay',key:'sample',selectedDay:'2026-12-26'}])
 assert.deepEqual(opened,['shortcuts://run-shortcut?name=Open%20LJ'])
})

test('adjacent dates have a shared left edge for short and long event titles',async()=>{
 const {widget}=await render({adjacent:true,at:'2026-12-25T01:00:00Z'})
 const rows=widget.children.filter(child=>child?.children).slice(1)
 for(const [i,title] of [[3,'Dinner with friends'],[4,'Lunch']]){
  const [date,entries]=rows[i].children
  assert.equal(date.size.width,49)
  const [stripe,gap,label,flex,time]=entries.children[0].children
  assert.equal(stripe.size.width,3)
  assert.deepEqual([gap,label,flex,time],[5,title,undefined,'12 pm'])
 }
})
