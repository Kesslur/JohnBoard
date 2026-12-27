// Offline fixture loaded only by test.py
const {generateKeyPair,SignJWT}=require('jose')
const keys=generateKeyPair('RS256'),identity=require('./identity'),verify=identity.verify
identity.verify=async(...args)=>verify(...args,(await keys).publicKey)
const library=require('./storage').serverLibrary(new (require('node:sqlite').DatabaseSync)(':memory:'))
let simulatedVoice
require('./wire').client=()=>({close(){},async request(m){
 if(m.channel==='90'){
  simulatedVoice??=require('./test-call.cjs')(m.uid)
  return simulatedVoice.handle(m.uid,m,this)
 }
 if(m.op==='connect')return {channels:[]}
 if(m.op==='join')return {joined:true}
 if(m.op==='checkUpload'&&m.channel==='89')return {error:'unsupported'}
 if(m.op==='catalog'&&m.artwork&&m.channel==='88'){
  return {...library.run('55',m.uid,m),artwork:{guild:'55',hostVersion:'1.5.0'}}
 }
 return library.run('55',m.uid,m)
}})
global.fetch=async(url,options)=>({json:async()=>{
 if(!url.endsWith('/token'))return {id:'123456789',username:'Example'}
 const nonce=identity.nonce(identity.device(options.body.get('code_verifier')).publicKey)
 const id_token=await new SignJWT({nonce}).setProtectedHeader({alg:'RS256'}).setIssuer('https://discord.com').setAudience(['fixture']).setSubject('123456789').setIssuedAt().setExpirationTime('5m').sign((await keys).privateKey)
 return {access_token:'fixture',id_token}
}})
