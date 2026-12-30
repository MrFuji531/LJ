// LJ weekly home screen widget. The import contains no personal key.
const openLJ = "shortcuts://run-shortcut?name=Open%20LJ"
const store = "lj.week.key.v1"
const files = FileManager.local()
const cache = files.joinPath(files.cacheDirectory(), "lj-week-v1.json")
const widget = new ListWidget()
widget.backgroundColor = new Color("#150F13")
widget.setPadding(12, 12, 12, 12)
widget.refreshAfterDate = new Date(Date.now() + 5 * 60000)
function clearCache() {
  if (files.fileExists(cache)) files.remove(cache)
}
function text(parent, value, size, color, bold) {
  const label = parent.addText(value)
  label.font = bold ? Font.semiboldSystemFont(size) : Font.systemFont(size)
  label.textColor = new Color(color || "#F4EBE6")
  label.lineLimit = 1
  return label
}
function header(label) {
  const row = widget.addStack()
  row.centerAlignContent()
  text(row, "LJ", 20, "#E8446B", true)
  row.addSpacer(9)
  text(row, "Our Calendar", 15, null, true)
  row.addSpacer()
  text(row, label, 12, "#CAB9B4")
  if (typeof row.addRefreshButton === "function") { row.addSpacer(5); row.addRefreshButton("↻") }
  widget.addSpacer(6)
}
function message(value) {
  header("")
  widget.addSpacer()
  const note = text(widget, value, 14)
  note.lineLimit = 5
  widget.addSpacer()
}
async function requestLJ(key,selectedDay) {
  const request = new Request("__URL__/functions/v1/lj-today")
  request.method = "POST"
  request.timeoutInterval = 8
  request.headers = {"Content-Type":"application/json", "Authorization":"Bearer __ANON__"}
  request.body = JSON.stringify(selectedDay ? {action:"selectDay",key,selectedDay} : {action:"week",key})
  let result
  try { result = await request.loadJSON() }
  catch (error) {
    if (!request.response || ![401,403].includes(request.response.statusCode)) throw error
  }
  if ([401,403].includes(request.response.statusCode)) return null
  if (selectedDay) {
    if (!result || !result.ok) throw Error("Date unavailable")
    return result
  }
  if (!result || !result.week || result.week.days.length !== 7) throw Error("No week")
  return result
}
async function pair() {
  const alert = new Alert()
  alert.title = "Our Calendar"
  alert.message = "Paste your private key from LJ → Settings → LJ Today widget."
  alert.addSecureTextField("Widget key")
  alert.addAction("Connect")
  alert.addCancelAction("Cancel")
  if (await alert.presentAlert() < 0) return null
  return alert.textFieldValue(0).trim()
}
function render(data, offline) {
  const cutoff = data.rollover * 1000
  const now = Date.now()
  const week = now < cutoff ? data.week : now < cutoff + 86400000 ? data.next : null
  if (!week) return message("Open Scriptable and run LJ Week to refresh.")
  if (cutoff > now && cutoff < widget.refreshAfterDate.getTime()) widget.refreshAfterDate = new Date(cutoff)
  const parts = new Intl.DateTimeFormat("en-AU", {timeZone:"Australia/Melbourne",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(now))
  const today = ["year","month","day"].map(k => parts.find(p => p.type === k).value).join("-")
  widget.url = openLJ
  header((offline ? "Offline · " : "") + week.label)
  const screen = Device.screenSize()
  const width = Math.min(screen.width, screen.height)
  const slots = week.days.map(() => 1)
  let extra = width < 375 ? 0 : width < 390 ? 1 : 2
  const first = Math.max(0,week.days.findIndex(d => d.iso === today))
  for (let n = 2; n <= 3; n++) {
    for (let i = 0; i < 7 && extra > 0; i++) {
      const j = (i + first) % 7
      if (week.days[j].items.length >= n) { slots[j]++; extra-- }
    }
  }
  week.days.forEach((day, i) => {
    widget.addSpacer()
    const row = widget.addStack()
    row.url = "scriptable:///run/" + encodeURIComponent(Script.name()) + "?ljDay=" + day.iso
    row.centerAlignContent()
    row.setPadding(4, 5, 4, 5)
    if (day.iso === today) { row.backgroundColor = new Color("#342029"); row.cornerRadius = 9 }
    const date = row.addStack()
    date.size = new Size(49, 0)
    text(date, day.label, 12, day.iso === today ? "#FF89A3" : "#CAB9B4", true)
    date.addSpacer()
    const entries = row.addStack()
    entries.layoutVertically()
    entries.spacing = 2
    const list = day.items.slice(0, slots[i])
    const hidden = day.count - list.length
    if (!list.length) { text(entries, "—", 14, "#AB989F"); row.addSpacer() }
    for (const item of list) {
      const line = entries.addStack()
      line.centerAlignContent()
      const color = item.owner === "Together" ? "#D991A7" : item.owner === "Lee" ? "#FF974F" : "#B28AFF"
      const stripe = line.addStack()
      stripe.size = new Size(3, 14)
      stripe.backgroundColor = new Color(color)
      stripe.cornerRadius = 2
      line.addSpacer(5)
      // Keep the title against the stripe. Only the gap before the time flexes.
      text(line, item.title, 13)
      line.addSpacer()
      text(line, item.time, 11, color)
    }
    if (hidden > 0) {
      row.addSpacer(5)
      const badge = row.addStack()
      badge.cornerRadius = 10
      badge.backgroundColor = new Color("#40323F")
      badge.setPadding(3,5,3,5)
      text(badge, "+" + hidden, 11, null, true)
    }
  })
  widget.addSpacer()
}
async function main() {
  if (config.runsInWidget && config.widgetFamily !== "large") return message("Choose the large Scriptable widget for LJ Week.")
  const saved = Keychain.contains(store) ? Keychain.get(store) : ""
  const key = saved || (config.runsInWidget ? "" : await pair())
  if (!key) return message("Run LJ Week in Scriptable to connect.")
  let data, offline = false
  try { data = await requestLJ(key) }
  catch {
    offline = true
    if (saved && files.fileExists(cache)) {
      try { data = JSON.parse(files.readString(cache)) } catch { clearCache() }
    }
    if (!data) return message("Couldn’t reach LJ. Check your connection and run LJ Week again.")
  }
  if (!data) {
    if (saved) Keychain.remove(store)
    clearCache()
    return message("Key unavailable. Run LJ Week again and paste a new key from LJ Settings.")
  }
  if (!offline) {
    if (!saved) { clearCache(); Keychain.set(store,key) }
    try { files.writeString(cache,JSON.stringify(data)) } catch { /* cache is optional */ }
  }
  render(data,offline)
}
const selectedDay = !config.runsInWidget && args.queryParameters.ljDay
if (selectedDay && /^\d{4}-\d{2}-\d{2}$/.test(selectedDay)) {
  let ready = false
  try {
    ready = Keychain.contains(store) && !!(await requestLJ(Keychain.get(store), selectedDay))
  } catch { /* Opening LJ still works when the day cannot be sent. */ }
  if (!ready) {
    const notice = new Alert()
    notice.title = "Couldn’t select that day"
    notice.message = "Check your connection and widget key, then try again."
    notice.addAction("Open LJ anyway")
    notice.addCancelAction("Cancel")
    ready = await notice.presentAlert() === 0
  }
  if (ready) Safari.open(openLJ)
} else {
  await main()
  if (config.runsInWidget) Script.setWidget(widget)
  else await widget.presentLarge()
}
Script.complete()
