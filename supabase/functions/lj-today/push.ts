import { SignJWT, importPKCS8 } from 'npm:jose@5.10.0'

const project = 'lj-calendar'
const auth = 'https://oauth2.googleapis.com/token'
let cached: {token:string, until:number} | undefined

async function access() {
  if (cached && cached.until > Date.now()) return cached.token
  const pem = atob(Deno.env.get('LJ_FCM_KEY')!)
  const assertion = await new SignJWT({scope:'https://www.googleapis.com/auth/firebase.messaging'})
    .setProtectedHeader({alg:'RS256'}).setIssuedAt().setExpirationTime('10m')
    .setIssuer('lj-widget-sender@'+project+'.iam.gserviceaccount.com').setAudience(auth)
    .sign(await importPKCS8(pem,'RS256'))
  const r = await fetch(auth,{method:'POST',body:new URLSearchParams({
    grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion
  })})
  if (!r.ok) throw Error('FCM authorization failed')
  const {access_token,expires_in}=await r.json()
  cached={token:access_token,until:Date.now()+(expires_in-90)*1000}
  return cached.token
}

// Only a wake-up signal leaves LJ. The widget fetches its own authorised week.
export async function notify(token:string) {
  const r=await fetch('https://fcm.googleapis.com/v1/projects/'+project+'/messages:send',{
    method:'POST',headers:{Authorization:'Bearer '+await access(),'Content-Type':'application/json'},
    body:JSON.stringify({message:{token,data:{refresh:'calendar'},android:{
      priority:'NORMAL',collapse_key:'lj-week',ttl:'3600s'
    }}})
  })
  if (r.ok) return 'sent'
  const result=await r.json()
  if (result.error?.details?.some((d:{errorCode:string})=>d.errorCode==='UNREGISTERED')) return 'gone'
  if (r.status===401) cached=undefined
  throw Error('FCM '+r.status)
}
