import { useEffect, useState } from 'react'
import { sb } from '../lib/supabase'

export function WidgetSetup() {
  const android = /Android/i.test(navigator.userAgent)
  const [code,setCode] = useState('')
  const [copyNote,setCopyNote] = useState('')
  const [manual,setManual] = useState(false)
  const [failed,setFailed] = useState(false)
  const [attempt,setAttempt] = useState(0)
  useEffect(() => {
    if (android) return
    const abort = new AbortController()
    setFailed(false)
    void fetch(import.meta.env.BASE_URL+'LJ-Week.scriptable?v=together5', {signal:abort.signal}).then(async res => {
      if (!res.ok) throw Error()
      const data = await res.json()
      if (data.name !== 'LJ Week' || !data.script?.includes('Script.complete()')) throw Error()
      setCode(data.script)
    }).catch(()=>{if (!abort.signal.aborted) setFailed(true)})
    return () => abort.abort()
  },[android,attempt])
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
      setNote(data.key ? 'Keep this key private. Anyone with it can see your weekly plans.' : 'Widget access removed.')
    } catch { setNote('Couldn’t update widget access. Try again.') }
    finally { setBusy(false) }
  }
  return <details className="set-block" onToggle={e=>{if(!e.currentTarget.open){setKey('');setNote('')}}}>
    <summary style={{padding:'14px 0',cursor:'pointer'}}>LJ Today widget</summary>
    <div className="widget-guide">
    {android ? <>
      <p>Install the update over LJ Today to keep your pairing. Open it once and tap Pair or refresh. Android receives a refresh signal when either of you changes an event. Tap ↻ to refresh manually.</p>
      <a className="btn btn-quiet btn-block" href={import.meta.env.BASE_URL+"LJ-Today.apk?v=2.3"} download>Download LJ Today 2.3 for Android</a>
    </> : <>
      <strong>1. Open LJ from the widget</strong>
      <p>Keep LJ on your Home Screen. Download the ZIP. In Files → Downloads, tap Open-LJ-v2.zip to unpack it. Tap Open LJ.shortcut, then Add Shortcut. If asked, choose Replace to update Open LJ.</p>
      <a className="btn btn-accent btn-block" href={import.meta.env.BASE_URL+"Open-LJ-v2.zip"} download="Open-LJ-v2.zip">Download Open LJ (ZIP)</a>
      <p>Run Open LJ once in Apple Shortcuts. Check it opens your saved LJ app, then return here.</p>
      <strong>2. Install Scriptable</strong>
      <a className="btn btn-quiet btn-block" href="https://apps.apple.com/au/app/scriptable/id1405459188" target="_blank" rel="noreferrer">Get Scriptable</a>
      <strong>3. Add LJ Week</strong>
      <p>Already paired? Replace the code in your existing LJ Week script, save and run it once to add ↻. For a new widget, copy the code, then open Scriptable. Hold the blank editor and tap Paste. Tap the title, name it LJ Week and tap Done. If you don’t see the editor, tap + in Scriptable.</p>
      {failed ? <button className="btn btn-quiet btn-block" onClick={()=>setAttempt(n=>n+1)}>Retry loading widget</button> :
        <button className="btn btn-accent btn-block" disabled={!code} onClick={async()=>{
          try {
            await navigator.clipboard.writeText(code)
            setCopyNote('Copied. Paste into Scriptable before copying your private key.')
          } catch {
            setManual(true)
            setCopyNote('Hold the code below, then choose Select All and Copy.')
          }
        }}>{code ? 'Copy widget code' : 'Loading widget…'}</button>}
      {copyNote && <p role="status">{copyNote}</p>}
      {manual && <textarea readOnly aria-label="Widget code" rows={4} value={code} onFocus={e=>e.target.select()}/>}
      <a className="btn btn-quiet btn-block" href="scriptable:///add">Open Scriptable</a>
      <strong>4. Connect once</strong>
      <p>Create and copy your key here. In Scriptable, run LJ Week, paste the key and tap Connect. You’ll see a preview.</p>
    </>}
    {!key && <button disabled={busy} className="btn btn-quiet btn-block" onClick={()=>void change('pair')}>Create widget key</button>}
    {key && <><input aria-label="Private widget key" readOnly value={key} onFocus={e=>e.target.select()} style={{width:'100%',userSelect:'text'}}/>
      <button className="btn btn-accent btn-block" onClick={async()=>{try{await navigator.clipboard.writeText(key);setNote('Copied. Paste when prompted.')}catch{setNote('Select the key and copy it manually.')}}}>Copy private key</button></>}
    <p role="status">{note}</p>
    {!android && <>
      <strong>5. Add to your Home Screen</strong>
      <p>Hold an empty spot, tap Edit → Add Widget and find Scriptable. Add the large square. Hold the widget, tap Edit Widget and choose LJ Week under Script. Tap a day to open that date in saved LJ. Allow Scriptable to open Shortcuts if asked.</p>
    </>}
    <p>Next week starts Sunday at 8:30 pm Melbourne time. Your phone controls when the widget refreshes.</p>
    <button disabled={busy} className="btn btn-quiet btn-block" onClick={()=>void change('revoke')}>Remove widget access</button>
    </div>
  </details>
}
