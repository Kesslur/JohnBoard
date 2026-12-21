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
async function check(job,kind,current,request=fetch){
 const project=kind==='host'?'JohnBoard':'JohnBoard-Desktop'
 const repo='https://api.github.com/repos/Kesslur/'+project+'/releases/latest'
 const base='https://github.com/Kesslur/'+project+'/releases/download/'
 const options={headers:{'User-Agent':'JohnBoard-Updater/'+current,'Accept':'application/vnd.github+json'},signal:AbortSignal.timeout(25000)}
 const r=await request(repo,options)
 if(r.status===404)return 'private'
 if(!r.ok)throw Error('Feed unavailable')
 const rel=await r.json()
 const tag=rel.tag_name
 if(rel.draft||rel.prerelease||!/^v[0-9.]+$/.test(tag)||!newer(tag.slice(1),current))return 'current'
 const name=kind==='host'?'JohnBoard-Host-Windows.zip':'JohnBoard-Windows.zip'
 async function download(asset,file,limit){
  const url=base+tag+'/'+asset
  const entry=rel.assets.find(a=>a.name===asset&&a.browser_download_url===url&&a.state==='uploaded')
  if(!entry||entry.size<=0||entry.size>limit)throw Error('Incomplete release')
  const response=await request(url,{signal:AbortSignal.timeout(240000)})
  if(!response.ok)throw Error('Download failed')
  let bytes=0
  await pipeline(Readable.fromWeb(response.body),new Transform({transform(chunk,enc,cb){
   bytes+=chunk.length
   cb(bytes>entry.size?Error('Too large'):null,chunk)
  }}),fs.createWriteStream(path.join(job,file),{flags:'wx'}))
  if(bytes!==entry.size)throw Error('Partial download')
 }
 await download(name+'.sig','release.sig',2048)
 const ticket=fs.readFileSync(path.join(job,'release.sig'),'utf8')
 if(!ticket.startsWith(tag.slice(1)+'|'+name+'|'))throw Error('Wrong release')
 await download(name,'release.zip',160*1024*1024)
 return 'downloaded'
}
if(require.main===module){
 const e=process.env
 check(e.JB_UPDATE_JOB,e.JB_UPDATE_KIND,e.JB_UPDATE_VERSION).then(state=>{if(state==='private')process.exitCode=4}).catch(()=>{process.exitCode=1})
}
module.exports={check,newer}

