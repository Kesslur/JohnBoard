const {check,newer}=require('./update')
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {Readable}=require('node:stream')
async function run(){
 assert(newer('1.10.0','1.9.2'))
 assert(!newer('1.1.0','1.1.0'))
 assert(!newer('1.0.0','1.1.0'))
 assert(!newer('2.0.0-beta','1.1.0'))
 const version=require('./package.json').version
 for(const kind of ['desktop','host']){
  const job=fs.mkdtempSync(path.join(os.tmpdir(),'jb-test-'))
  try{
   const name=kind==='host'?'JohnBoard-Host-Windows.zip':'JohnBoard-Windows.zip'
   const assets=[name,name+'.sig'].map(name=>({name,size:fs.statSync(name).size,state:'uploaded',browser_download_url:'https://github.com/Kesslur/'+(kind==='host'?'JohnBoard':'JohnBoard-Desktop')+'/releases/download/v'+version+'/'+name}))
   const request=async url=>{
    if(url.endsWith('/latest'))return Response.json({tag_name:'v'+version,assets})
    const file=assets.find(f=>f.browser_download_url===url)
    assert(file)
    return new Response(Readable.toWeb(fs.createReadStream(file.name)))
   }
   assert.equal(await check(job,kind,version,request),'current')
   assert.equal(await check(job,kind,'1.0.0',async()=>new Response(null,{status:404})),'private')
   assert.equal(await check(job,kind,'1.0.0',request),'downloaded')
   assert.equal(fs.statSync(path.join(job,'release.zip')).size,assets[0].size)
   assert.equal(fs.readFileSync(path.join(job,'release.sig'),'utf8'),fs.readFileSync(name+'.sig','utf8'))
  }finally{fs.rmSync(job,{recursive:true,force:true})}
 }
 console.log('Feed tests passed')
}
run().catch(e=>{console.error(e);process.exitCode=1})
