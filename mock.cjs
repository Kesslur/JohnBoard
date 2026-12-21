// Offline fixture loaded only by test.py
const {generateKeyPair,SignJWT}=require('jose')
const keys=generateKeyPair('RS256'),identity=require('./identity'),verify=identity.verify
identity.verify=async(...args)=>verify(...args,(await keys).publicKey)
require('./wire').client=()=>({close(){},async request(){return {channels:[]}}})
global.fetch=async(url,options)=>({json:async()=>{
 if(!url.endsWith('/token'))return {id:'123456789',username:'Example'}
 const nonce=identity.nonce(identity.device(options.body.get('code_verifier')).publicKey)
 const id_token=await new SignJWT({nonce}).setProtectedHeader({alg:'RS256'}).setIssuer('https://discord.com').setAudience(['fixture']).setSubject('123456789').setIssuedAt().setExpirationTime('5m').sign((await keys).privateKey)
 return {access_token:'fixture',id_token}
}})
