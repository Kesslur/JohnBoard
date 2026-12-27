const {check,newer}=require('./update')
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {Readable}=require('node:stream')
async function run(){
 assert(newer('1.10.0','1.9.2'))
 assert(!newer('1.1.0','1.1.0'))
 assert(!newer('1.0.0','1.1.0'))
 assert(!newer('2.0.0-beta','1.1.0'))
 for(const kind of ['desktop','host']){
  const job=fs.mkdtempSync(path.join(os.tmpdir(),'jb-test-'))
  try{
   const name=kind==='host'?'JohnBoard-Host-Windows.zip':'JohnBoard-Windows.zip'
   // The public host feed stays on its last signed build for a desktop-only release.
   const version=fs.readFileSync(name+'.sig','utf8').split('|',1)[0]
   if(kind==='desktop')assert.equal(version,require('./package.json').version)
   const assets=[name,name+'.sig'].map(name=>({name,size:fs.statSync(name).size,state:'uploaded',browser_download_url:'https://github.com/Kesslur/'+(kind==='host'?'JohnBoard':'JohnBoard-Desktop')+'/releases/download/v'+version+'/'+name}))
   const feed='https://api.github.com/repos/Kesslur/'+(kind==='host'?'JohnBoard':'JohnBoard-Desktop')+'/releases/latest'
   const request=async url=>{
    if(url===feed)return Response.json({tag_name:'v'+version,assets})
    const file=assets.find(f=>f.browser_download_url===url)
    assert(file)
    return new Response(Readable.toWeb(fs.createReadStream(file.name)))
   }
   assert.equal(await check(job,kind,version,request),'current')
   assert.equal(await check(job,kind,'1.0.0',async()=>new Response(null,{status:404})),'private')
   for(const status of [403,429]){
    assert.equal(await check(job,kind,'1.0.0',async()=>new Response(null,{status,headers:{'x-ratelimit-remaining':'0'}})),'limited')
   }
   await assert.rejects(check(job,'other',version,request),/Unknown/)
   for(const release of [{draft:true},{prerelease:true},{tag_name:'v1.4.0-beta'}, {assets:[]},
    {assets:assets.map(a=>({...a,browser_download_url:'https://example.invalid/untrusted'}))}]){
    const bad=async()=>Response.json({tag_name:'v'+version,assets,...release})
    await assert.rejects(check(job,kind,'1.0.0',bad))
   }
   assert.deepEqual(fs.readdirSync(job),[])
   const phases=[]
   assert.equal(await check(job,kind,'1.0.0',request,p=>phases.push(p)),'downloaded')
   assert.deepEqual(phases,['downloading'])
   assert.equal(fs.statSync(path.join(job,'release.zip')).size,assets[0].size)
   assert.equal(fs.readFileSync(path.join(job,'release.sig'),'utf8'),fs.readFileSync(name+'.sig','utf8'))
  }finally{fs.rmSync(job,{recursive:true,force:true})}
 }
 console.log('Feed tests passed')
}
run().catch(e=>{console.error(e);process.exitCode=1})
