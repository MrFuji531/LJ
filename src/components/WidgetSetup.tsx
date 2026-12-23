import { useState } from 'react'
import { sb } from '../lib/supabase'

export function WidgetSetup() {
  const [key, setKey] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  async function change(action: 'pair' | 'revoke') {
    if (!window.confirm(action === 'pair' ? 'Create a private widget key? This replaces your previous key.' : 'Stop your widget from getting new updates?')) return
    setBusy(true)
    try {
      const { data, error } = await sb()!.functions.invoke('lj-today', { body: { action } })
      if (error || !data) throw error
      setKey(data.key || '')
      setNote(data.key ? 'Paste this private key into LJ Today on your phone. Anyone with the key can see your weekly plans.' : 'Widget access removed.')
    } catch { setNote('Couldn’t update widget access. Try again.') }
    finally { setBusy(false) }
  }
  return <details className="set-block" onToggle={e=>{if(!e.currentTarget.open){setKey('');setNote('')}}}>
    <summary style={{padding:'14px 0',cursor:'pointer'}}>LJ Today widget</summary>
    <p>Install the LJ Today companion, pair it once, then add the large weekly widget. Next week starts at 8:30 pm Sunday, Melbourne time.</p>
    {/Android/i.test(navigator.userAgent) && <a className="btn btn-quiet btn-block" href={import.meta.env.BASE_URL+"LJ-Today.apk"} download>Download LJ Today for Android</a>}
    {key && <><input aria-label="Private widget key" readOnly value={key} onFocus={e=>e.target.select()} style={{width:'100%',userSelect:'text'}}/>
      <button className="btn btn-accent btn-block" onClick={async()=>{try{await navigator.clipboard.writeText(key);setNote('Copied. Paste into LJ Today.')}catch{setNote('Select the key and copy it manually.')}}}>Copy private key</button></>}
    <p role="status">{note}</p>
    <button disabled={busy} className="btn btn-quiet btn-block" onClick={()=>void change('pair')}>Create widget key</button>
    <button disabled={busy} className="btn btn-quiet btn-block" onClick={()=>void change('revoke')}>Remove widget access</button>
  </details>
}
