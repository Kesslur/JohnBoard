const {Board,schema,invite}=require('./peers'),{DatabaseSync}=require('node:sqlite'),assert=require('node:assert/strict')
const wait=async fn=>{for(let i=0;i<180;i++){if(fn())return;await new Promise(r=>setTimeout(r,100))}throw Error('timeout '+fn)}
async function run(){
 const net=await require('hyperdht/testnet')(4),code=invite('Studio')
 function make(){
  const db=new DatabaseSync(':memory:');db.exec(schema)
  return new Board(db,{code,room:'test',signer:require('crypto').generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'der'})},()=>({ok:true}),{dht:net.createNode({firewalled:false})})
 }
 const a=make(),b=make(),id=a.edit(null,'Chime','fx',Buffer.alloc(48000))
 await wait(()=>b.lookup(id))
 console.log('A to B synced')
 assert.throws(()=>b.edit(id,'other',''))
 assert.throws(()=>b.edit(null,'A new name','new',Buffer.alloc(48000)),e=>e.match?.id===id&&e.match.name==='Chime')
 assert.equal(b.count(),1)
 a.edit(id,'Bell','alerts')
 await wait(()=>JSON.parse(b.lookup(id).meta).name==='Bell')
 await a.close()
 const c=make()
 await wait(()=>c.lookup(id))
 console.log('B to C with A offline')
 const second=c.edit(null,'Buzz','test',Buffer.alloc(9600))
 await wait(()=>b.lookup(second))
 c.edit(second,null,null,null,1)
 await wait(()=>b.lookup(second).deleted)
 const restored=b.edit(null,'Restored','',Buffer.alloc(9600))
 await wait(()=>c.lookup(restored))
 console.log('passed')
}
run().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)})
