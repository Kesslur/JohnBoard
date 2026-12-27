const {check,newer,formatNotes}=require('./update')
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {Readable}=require('node:stream')
async function run(){
 assert(newer('1.10.0','1.9.2'))
 assert(!newer('1.1.0','1.1.0'))
 assert(!newer('1.0.0','1.1.0'))
 assert(!newer('2.0.0-beta','1.1.0'))
 assert.equal(formatNotes(null),'No release notes were provided for this version.')
 assert.equal(formatNotes('### Hello\r\n\n- **Test** [link](https://example.invalid)\n* Two\n---\nPackaging details'),'Hello\n•  Test link\n•  Two')
 assert.equal(formatNotes('One\u202eTwo\u0000Three'),'One Two Three')
 assert.equal(formatNotes('x'.repeat(4095)+'🔥!'),'x'.repeat(4095)+'…')
 for(const kind of ['desktop','host']){
  const job=fs.mkdtempSync(path.join(os.tmpdir(),'jb-test-'))
  try{
   const name=kind==='host'?'JohnBoard-Host-Windows.zip':'JohnBoard-Windows.zip'
   // The public host feed stays on its last signed build for a desktop-only release.
   const version=fs.readFileSync(name+'.sig','utf8').split('|',1)[0]
   if(kind==='desktop')assert.equal(version,require('./package.json').version)
   const assets=[name,name+'.sig'].map(name=>({name,size:fs.statSync(name).size,state:'uploaded',browser_download_url:'https://github.com/Kesslur/'+(kind==='host'?'JohnBoard':'JohnBoard-Desktop')+'/releases/download/v'+version+'/'+name}))
   const feed='https://api.github.com/repos/Kesslur/'+(kind==='host'?'JohnBoard':'JohnBoard-Desktop')+'/releases/latest'
   const release={draft:false,prerelease:false,tag_name:'v'+version,assets,body:'- See **changes** | new\n---\nMetadata'}
   const fetched=[]
   const request=async url=>{
    fetched.push(url)
    if(url===feed)return Response.json(release)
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
   for(const patch of [{draft:true},{prerelease:true},{tag_name:'v1.4.0-beta'}, {assets:[]},{assets:[...assets,assets[0]]},
    {assets:assets.map(a=>({...a,browser_download_url:'https://example.invalid/untrusted'}))}]){
    const bad=async()=>Response.json({...release,...patch})
    await assert.rejects(check(job,kind,'1.0.0',bad))
   }
   assert.deepEqual(fs.readdirSync(job),[])
   const phases=[]
   fetched.length=0
   if(kind==='desktop'){
    assert.equal(await check(job,kind,'1.0.0',request,p=>phases.push(p)),'available')
    assert.deepEqual(fetched,[feed])
    assert.deepEqual(phases,[])
    assert.deepEqual(fs.readdirSync(job),['offer.txt'])
    assert.equal(fs.readFileSync(path.join(job,'offer.txt'),'utf8'),version+'\n•  See changes | new')
    fs.unlinkSync(path.join(job,'offer.txt'))
    fetched.length=0
    assert.equal(await check(job,kind,'1.0.0',request,undefined,'1.0.1'),'changed')
    assert.deepEqual(fetched,[feed])
    assert.deepEqual(fs.readdirSync(job),[])
    await assert.rejects(check(job,kind,'1.0.0',request,undefined,'1.0.0'))
    fetched.length=0
   }
   assert.equal(await check(job,kind,'1.0.0',request,p=>phases.push(p),kind==='desktop'?version:''),'downloaded')
   assert.deepEqual(fetched,[feed,assets[1].browser_download_url,assets[0].browser_download_url])
   assert.deepEqual(phases,['downloading'])
   assert.equal(fs.statSync(path.join(job,'release.zip')).size,assets[0].size)
   assert.equal(fs.readFileSync(path.join(job,'release.sig'),'utf8'),fs.readFileSync(name+'.sig','utf8'))
  }finally{fs.rmSync(job,{recursive:true,force:true})}
 }
 console.log('Feed tests passed')
}
run().catch(e=>{console.error(e);process.exitCode=1})
