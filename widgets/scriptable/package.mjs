import { readFileSync, writeFileSync } from 'node:fs'
const env=readFileSync('.env.production','utf8')
const anon=env.match(/^VITE_SUPABASE_ANON_KEY=(.+)$/m)[1].trim()
const url=env.match(/^VITE_SUPABASE_URL=(.+)$/m)[1].trim()
if(JSON.parse(Buffer.from(anon.split('.')[1],'base64url')).role!=='anon') throw Error('Public anon key required')
const script=readFileSync('widgets/scriptable/LJ.js','utf8').replace('__URL__',url).replace('__ANON__',anon)
writeFileSync('public/LJ-Week.scriptable',JSON.stringify({name:'LJ Week',icon:{color:'purple',glyph:'calendar-alt'},always_run_in_app:false,script})+'\n')
