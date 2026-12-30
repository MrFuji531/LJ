import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
for(const running of [true,false])test('alert opens correct LJ tab with app '+(running?'running':'closed'),async()=>{
 const listeners={},scope='https://mrfuji531.github.io/LJ/'
 let result,focused=false,pending,notification
 const app={url:scope+'#lj-app',frameType:'top-level',focus(){focused=true},postMessage(m){result=m.ljRoute}}
 const self={addEventListener:(key,f)=>listeners[key]=f,registration:{scope,showNotification(_,options){notification=options}},clients:{matchAll:async()=>running?[app]:[],openWindow(url){assert.ok(url.startsWith(scope+'#lj-open='));result=JSON.parse(decodeURIComponent(url.split('=')[1]))}}}
 vm.runInNewContext(readFileSync('public/lj-push.js','utf8'),{self,URL})
 for(const tab of ['calendar','movies','shows','todo']){
   const data={tab,day:'2027-01-09',id:'test',recipient:'lee'}
   listeners.push({data:{json:()=>data},waitUntil:p=>pending=p})
   await pending
   listeners.notificationclick({notification:{...notification,close(){}},waitUntil:p=>pending=p})
   await pending
   assert.equal(focused,running)
   assert.deepEqual({...result},data)
 }
})
