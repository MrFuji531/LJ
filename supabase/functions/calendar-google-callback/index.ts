import {createClient} from 'npm:@supabase/supabase-js@2.112.2'
import {DateTime} from 'npm:luxon@3.7.2'
import {desired,imported,zone} from './events.mjs'
const env=(s:string)=>Deno.env.get(s)!
const base=env('SUPABASE_URL'), callback='https://mrfuji531.github.io/LJ/'
const app='https://mrfuji531.github.io/LJ/'
const db=createClient(base,env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false}})
const credentials={client_id:env('GOOGLE_CALENDAR_CLIENT_ID'),client_secret:env('GOOGLE_CALENDAR_CLIENT_SECRET')}
const headers={'Access-Control-Allow-Origin':new URL(app).origin,'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Cache-Control':'no-store'}
const send=(v:unknown,status=200)=>Response.json(v,{status,headers})
async function read(q:any){const {data,error}=await q;if(error)throw Error('database');return data}
const accounts=()=>db.from('lj_cal_tokens')
const copies=()=>db.from('lj_cal_copies')
async function token(args:Record<string,string>){
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...credentials,...args})})
 if(!r.ok)throw Error('auth')
 return r.json()
}
async function google(access:string,path:string,method='GET',body?:any){
 const r=await fetch('https://www.googleapis.com/calendar/v3/'+path,{method,headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
 if(method==='DELETE'&&[204,404,410].includes(r.status))return
 if(!r.ok)throw Error(String(r.status))
 return r.json()
}
async function list(access:string,path:string){
 const rows=[]
 let cursor=''
 do{
 const data=await google(access,path+(cursor?'&pageToken='+encodeURIComponent(cursor):''))
 rows.push(...(data.items||[]));cursor=data.nextPageToken
 }while(cursor)
 return rows
}
const access=async(refresh_token:string)=>(await token({grant_type:'refresh_token',refresh_token})).access_token
const path=(id:string)=>'calendars/'+encodeURIComponent(id)+'/events'
async function all(table:string,by:string,person?:string){
 const rows=[]
 for(let i=0;;i+=500){
 let q=db.from(table).select('*').order(by)
 if(person)q=q.eq('person',person)
 if(table==='lj_calendar_exceptions')q=q.order('original_start')
 const batch=await read(q.range(i,i+499))
 rows.push(...batch)
 if(batch.length<500)return rows
 }
}
async function push(person:string){
 const now=new Date().toISOString()
 const row=await read(accounts().update({lease:new Date(Date.now()+120000).toISOString()}).eq('person',person).not('token','is',null).or('lease.is.null,lease.lt.'+now).select().maybeSingle())
 if(!row)return
 try{
 const events=await all('lj_calendar_events','id')
 const changes=await all('lj_calendar_exceptions','event_id')
 const wanted=desired(events,changes,(d:string)=>DateTime.fromISO(d,{zone}).endOf('day').toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'"))
 const entries=await all('lj_cal_copies','entry',person)
 const existing=new Map(entries.map(e=>[e.entry,e]))
 const endpoint=path(row.destination)
 let bearer=''
 const auth=async()=>bearer||=await access(row.token)
 let budget=25
 for(const item of entries)if(!wanted.has(item.entry)){
 if(--budget<0)break
 await google(await auth(),endpoint+'/'+item.remote+'?sendUpdates=none','DELETE')
 await read(copies().delete().eq('person',person).eq('entry',item.entry))
 }
 for(const [entry,{body,version}] of wanted){
 let item=existing.get(entry)
 if(item?.version===version)continue
 if(--budget<0)break
 if(!item)item=await read(copies().insert({person,entry}).select().single())
 const url=endpoint+'/'+item.remote+'?sendUpdates=none'
 if(item.version===null){
 try{await google(await auth(),endpoint+'?sendUpdates=none','POST',{...body,id:item.remote})}
 catch(e){if(!(e instanceof Error)||e.message!=='409')throw e;await google(await auth(),url,'PUT',body)}
 }else{
 try{await google(await auth(),url,'PUT',body)}
 catch(e){if(!(e instanceof Error)||!['404','410'].includes(e.message))throw e;await read(copies().delete().eq('person',person).eq('entry',entry));continue}
 }
 await read(copies().update({version}).eq('person',person).eq('entry',entry))
 }
 await read(accounts().update({lease:null,issue:false,...(budget>=0?{synced:now}:{})}).eq('person',person).eq('generation',row.generation))
 }catch{
 await read(accounts().update({lease:null,issue:true}).eq('person',person).eq('generation',row.generation))
 }
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers})
 try{
 const release=await read(db.from('lj_calendar_release').select('*').single())
 const live=release.enabled&&Date.parse(release.release_at)<=Date.now()
 const input=await req.json()
 const {action}=input
 if(action==='worker'){
 const key=req.headers.get('x-calendar-worker')
 if(!key||key!==(await read(db.from('lj_cal_worker').select('secret').single())).secret)return send({},403)
 await Promise.all((live?['james','lee']:['james']).map(push))
 return send({ok:true})
 }
 const {data:{user}}=await db.auth.getUser((req.headers.get('Authorization')||'').replace(/^Bearer /,''))
 const person=user?.email==='james@lj.app'?'james':live&&user?.email==='lee@lj.app'?'lee':null
 if(!person)return send({},403)
 if(action==='finish'){
 if(!input.state||!input.code)return send({},400)
 await read(accounts().update({state:null}).eq('person',person).eq('state',input.state).gt('expires',new Date().toISOString()).select('person').single())
 const data=await token({grant_type:'authorization_code',code:input.code,redirect_uri:callback})
 if(!data.refresh_token)throw Error('auth')
 await read(accounts().update({pending:data.refresh_token}).eq('person',person))
 return send({ok:true})
 }
 if(action==='start'){
 const state=crypto.randomUUID()
 await read(accounts().upsert({person,state,pending:null,expires:new Date(Date.now()+600000).toISOString()}))
 const query=new URLSearchParams({client_id:credentials.client_id,redirect_uri:callback,response_type:'code',state,access_type:'offline',prompt:'consent select_account',scope:'https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events'})
 return send({url:'https://accounts.google.com/o/oauth2/v2/auth?'+query})
 }
 const row=await read(accounts().select('*').eq('person',person).maybeSingle())
 if(action==='disconnect'){
 await read(accounts().delete().eq('person',person).or('lease.is.null,lease.lt.'+new Date().toISOString()).select().single())
 return send({ok:true})
 }
 if(action==='month'){
 if(!/^20\d\d-(0[1-9]|1[012])$/.test(input.month))return send({},400)
 const from=DateTime.fromISO(input.month+'-01',{zone})
 const query=new URLSearchParams({singleEvents:'true',timeMin:from.toISO()!,timeMax:from.plus({months:1}).toISO()!,maxResults:'2500',timeZone:zone,fields:'nextPageToken,items(id,iCalUID,summary,location,start,end,status,extendedProperties)'})
 const out=new Map()
 let issue=!!row?.issue
 for(const a of await read(accounts().select('*').not('token','is',null).order('person'))){
 if(!live&&a.person!==person||!a.sources.length)continue
 try{
 const bearer=await access(a.token)
 for(const id of a.sources){
 for(const ev of await list(bearer,path(id)+'?'+query)){
 const entry=imported(ev,a.person,(s:string)=>DateTime.fromISO(s,{zone}).toFormat("yyyy-MM-dd'T'HH:mm:ss"))
 if(entry&&!out.has(entry.id))out.set(entry.id,entry)
 }
 }
 }catch{issue=true}
 }
 return send({connected:!!row?.token,pending:!!row?.pending,issue,events:[...out.values()]})
 }
 if(!row||!(row.pending||row.token))return send({},400)
 const bearer=await access(row.pending||row.token)
 const calendars=(await list(bearer,'users/me/calendarList?minAccessRole=reader')).map(c=>({id:c.id,name:c.summaryOverride||c.summary,write:['writer','owner'].includes(c.accessRole)}))
 if(action==='options')return send({calendars,sources:row.sources,destination:row.destination})
 if(action==='save'){
 const {sources,destination}=input
 if(!calendars.some(c=>c.write&&c.id===destination)||!Array.isArray(sources)||!sources.every(id=>calendars.some(c=>c.id===id)))return send({},400)
 if(row.token&&row.destination!==destination)return send({},409)
 await read(accounts().update({token:row.pending||row.token,pending:null,sources:[...new Set(sources)],destination,issue:false,state:null}).eq('person',person).eq('generation',row.generation).select().single())
 return send({ok:true})
 }
 return send({},400)
 }catch{return send({error:'Calendar unavailable'},503)}
})
