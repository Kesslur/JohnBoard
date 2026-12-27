'use strict'
const fs=require('node:fs'),path=require('node:path')
const {Readable,Transform}=require('node:stream')
const {pipeline}=require('node:stream/promises')
function newer(next,current){
 const parts=s=>/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(s)?s.split('.').map(Number):null
 const a=parts(next),b=parts(current)
 if(!a||!b)return false
 for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i]
 return false
}
// Match JohnBeClippin's short, plain-text release summary. Packaging details
// after a divider belong on the full release page, never in the desktop UI.
function formatNotes(body){
 const lines=[]
 let length=0
 for(let line of (typeof body==='string'?body:'').split(/\r\n?|\n/)){
  line=line.trim()
  if(line==='---'&&length)break
  if(!line||line==='---')continue
  lines.push(line)
  length+=line.length+1
  if(length>4097)break
 }
 let text=lines.join('\n')
 if(text.length>4096)text=text.slice(0,4096).replace(/[\uD800-\uDBFF]$/,'')+'…'
 return text.replace(/[\x00-\x09\x0B-\x1F\x7F-\x9F\u202a-\u202e\u2066-\u2069]/g,' ')
  .replace(/`|\*\*/g,'').replace(/^#{1,6} +/gm,'').replace(/^[-*+] +/gm,'•  ')
  .replace(/!?\[([^\]\n]{1,256})\]\([^)\n]*\)/g,'$1').trim()||'No release notes were provided for this version.'
}
async function check(job,kind,current,request=fetch,report=()=>{},accepted=''){
 if(!['host','desktop'].includes(kind))throw Error('Unknown update channel')
 if(accepted&&(kind!=='desktop'||!newer(accepted,current)))throw Error('Invalid update choice')
 const project=kind==='host'?'JohnBoard':'JohnBoard-Desktop'
 const repo='https://api.github.com/repos/Kesslur/'+project+'/releases/latest'
 const base='https://github.com/Kesslur/'+project+'/releases/download/'
 const options={headers:{'User-Agent':'JohnBoard-Updater/'+current,'Accept':'application/vnd.github+json'},signal:AbortSignal.timeout(25000)}
 const r=await request(repo,options)
 if(r.status===404)return 'private'
 if(r.status===429||r.status===403&&r.headers.get('x-ratelimit-remaining')==='0')return 'limited'
 if(!r.ok)throw Error('Feed unavailable')
 const rel=await r.json()
 const tag=rel.tag_name
 if(rel.draft!==false||rel.prerelease!==false||typeof tag!=='string'||tag[0]!=='v'||!newer(tag.slice(1),'0.0.0'))throw Error('Invalid stable release')
 const version=tag.slice(1)
 if(accepted&&accepted!==version)return 'changed'
 if(!newer(version,current))return 'current'
 const name=kind==='host'?'JohnBoard-Host-Windows.zip':'JohnBoard-Windows.zip'
 function assetInfo(asset,limit){
  const url=base+tag+'/'+asset
  const matches=rel.assets.filter(a=>a?.name===asset)
  const entry=matches[0]
  if(matches.length!==1||entry.browser_download_url!==url||entry.state!=='uploaded'||
     !Number.isSafeInteger(entry.size)||entry.size<=0||entry.size>limit)throw Error('Incomplete release')
  return entry
 }
 const signature=assetInfo(name+'.sig',2048),zip=assetInfo(name,160*1024*1024)
 if(kind==='desktop'&&!accepted){
  fs.writeFileSync(path.join(job,'offer.txt'),version+'\n'+formatNotes(rel.body),{flag:'wx'})
  return 'available'
 }
 async function download(entry,file){
  const response=await request(entry.browser_download_url,{signal:AbortSignal.timeout(240000)})
  if(!response.ok)throw Error('Download failed')
  let bytes=0
  await pipeline(Readable.fromWeb(response.body),new Transform({transform(chunk,enc,cb){
   bytes+=chunk.length
   cb(bytes>entry.size?Error('Too large'):null,chunk)
  }}),fs.createWriteStream(path.join(job,file),{flags:'wx'}))
  if(bytes!==entry.size)throw Error('Partial download')
 }
 report('downloading')
 await download(signature,'release.sig')
 const ticket=fs.readFileSync(path.join(job,'release.sig'),'utf8')
 if(!ticket.startsWith(version+'|'+name+'|'))throw Error('Wrong release')
 await download(zip,'release.zip')
 return 'downloaded'
}
if(require.main===module){
 const e=process.env
 check(e.JB_UPDATE_JOB,e.JB_UPDATE_KIND,e.JB_UPDATE_VERSION,fetch,phase=>console.log(phase),e.JB_UPDATE_ACCEPTED)
  .then(state=>{process.exitCode=state==='private'?4:state==='limited'?5:state==='changed'?6:0})
  .catch(()=>{process.exitCode=1})
}
module.exports={check,newer,formatNotes}

