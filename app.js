import * as e from './phms-rules-engine-v0.1.6.js'
const $=id=>document.getElementById(id)
const show=s=>$('status').textContent=s
const requireOK=(ok,s)=>{if(!ok)throw Error(s)}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const version='0.3.0-dev.1'
const get=async path=>(await fetch(path,{cache:'no-store'})).json()
const [fixture,rules,manifest]=await Promise.all(['PHMS-synthetic-data.json','phms-rules-v0.1.6.json','manifest.webmanifest'].map(get))
requireOK(manifest.name.endsWith(version)&&rules.version===e.RULES_VERSION&&fixture.rulesVersion===rules.version&&same(rules.thresholds,e.DEFAULT_THRESHOLDS),'版本不符')
const reg=await navigator.serviceWorker.register('sw.js',{updateViaCache:'none'})
navigator.serviceWorker.ready.then(()=>$('net').textContent='離線就緒')
const envelope=(days,type='sample')=>({app:'phms-lab',environment:'synthetic',schema:1,rules:rules.version,standard:e.STANDARD_INTERFACE_VERSION,type,units:{hrvMs:'ms',sleepHours:'h',restingHr:'bpm',activeKcal:'kcal'},days})
function check(b){
 if(same(b,fixture))b=envelope(fixture.days)
 requireOK(b&&Array.isArray(b.days)&&['sample','backup'].includes(b.type),'非指定格式')
 requireOK(same(b.units,envelope([]).units),'單位錯誤')
 requireOK(same(b,envelope(b.days,b.type)),'應用、版本或欄位不符')
 requireOK(b.days.length>0&&b.days.length<=90,'筆數超限')
 const dates=new Map()
 for(const d of b.days){
  requireOK(d&&typeof d.date==='string'&&fixture.days.some(r=>r.date===d.date),'日期錯誤')
  requireOK(!dates.has(d.date),same(d,dates.get(d.date))?'日期重複':'日期衝突')
  dates.set(d.date,d)
 }
 requireOK(same(b.days,fixture.days.slice(-b.days.length)),'僅接受依序至評估日的原始合成樣本')
 return b
}
function assess(days){
 const now=new Date(fixture.assessmentTimeLocal)
 const opts={mode:'synthetic',assessedAt:now,importPath:'synthetic-generator'}
 const dataset=e.buildStandardizedDataset(days,opts)
 const s=dataset.stats
 requireOK(s.acceptedRecords===days.length&&!s.rejectedRecords&&!s.conflicts&&!s.duplicatesRemoved&&!Object.keys(s.issueCounts).length,'資料品質異常')
 const a=e.assessToday([],'normal',e.DEFAULT_THRESHOLDS,now,{...opts,dataset})
 requireOK(a.dataset===dataset,'快照不符')
 return {a,md:e.phmWeeklyMarkdown([],a,e.DEFAULT_THRESHOLDS)}
}
const db=await new Promise((resolve,reject)=>{
 const r=indexedDB.open('phms-lab.synthetic',1)
 r.onupgradeneeded=()=>r.result.createObjectStore('state')
 r.onsuccess=()=>resolve(r.result)
 r.onerror=()=>reject(r.error)
})
function state(candidate){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('state',candidate?'readwrite':'readonly')
  const store=tx.objectStore('state'), r=store.get(1)
  let row
  tx.oncomplete=()=>resolve(row)
  tx.onabort=()=>reject(Error('版本過期或交易失敗，請重新預覽'))
  r.onsuccess=()=>{
   row=r.result??{rev:0}
   if(!candidate)return
   if(candidate.rev!==row.rev||(candidate.b.type==='backup'&&row.rev))return tx.abort()
   row={rev:row.rev+1,b:envelope(candidate.b.days,'backup')}
   store.put(row,1)
  }
 })
}
let pending,epoch=0
function reset(){pending=null;$('save').hidden=true;return ++epoch}
async function render(){
 const row=await state()
 $('rev').textContent='Revision '+row.rev
 if(!row.rev)return
 const {a,md}=assess(check(row.b).days)
 $('quality').textContent=row.b.days.length+' 日 · 近七日完整度 '+Math.round(a.completeness7d*100)+'%'
 $('panel').textContent=['恢復 '+a.recovery.level,'負荷 '+a.load.level,'HRV '+a.hrv.level,'靜息心率 '+a.restingHr.level,'睡眠 '+a.sleep.level].join('\n')
 $('weekly').textContent=md
 $('report').hidden=false
 $('backup').disabled=false
}
async function preview(load){
 const token=reset()
 show('驗證中')
 try{
  const b=check(await load())
  const row=await state()
  if(token!==epoch)return
  requireOK(b.type!=='backup'||!row.rev,'備份只能還原至空庫')
  if(row.rev)requireOK(b.days.length>check(row.b).days.length,'重複或縮減，未寫入')
  const {a}=assess(b.days)
  pending={rev:row.rev,b}
  show((b.type==='backup'?'還原':'匯入')+' · '+b.days[0].date+' ～ 12/17 · '+b.days.length+' 日 · 恢復 '+a.recovery.level+' · 取代 revision '+row.rev)
  $('save').hidden=false
 }catch(err){if(token===epoch)show('拒絕 · '+(err instanceof SyntaxError?'JSON 損壞':err.message))}
}
$('sample').onclick=()=>preview(()=>envelope(fixture.days.slice(1)))
$('full').onclick=()=>preview(()=>fixture)
$('file').onchange=event=>{
 const file=event.target.files[0]
 event.target.value=''
 preview(async()=>{
  requireOK(file&&file.size<=200000,'檔案超限')
  const raw=await file.text(), value=JSON.parse(raw)
  // Keep duplicate JSON keys and ambiguous numerical forms out of transfer files.
  const compact=raw.replace(/"(?:[^"\\]|\\.)*"|\s+/g,x=>x.startsWith('"')?x:'')
  requireOK(compact===JSON.stringify(value)||raw===await (await fetch('PHMS-synthetic-data.json')).text(),'格式非標準')
  return value
 })
}
$('save').onclick=async()=>{
 const p=pending
 reset()
 try{await state(p);show('已寫入')}catch(err){show('拒絕 · '+err.message)}
 await render()
}
$('backup').onclick=async()=>{
 const row=await state()
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([JSON.stringify(check(row.b))],{type:'application/json'}))
 link.download='phms-synthetic.json'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),3000)
}
await render()
