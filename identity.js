const crypto=require('node:crypto')
const {createRemoteJWKSet,jwtVerify}=require('jose')
const keys=createRemoteJWKSet(new URL('https://discord.com/api/oauth2/keys'))
function device(verifier){
 const seed=crypto.createHmac('sha256',verifier).update('JohnBoard/device/1').digest()
 return {seed,publicKey:require('hyperdht').keyPair(seed).publicKey.toString('hex')}
}
function nonce(key){
 return crypto.createHash('sha256').update('JohnBoard/voice/v1/'+key).digest('base64url')
}
async function verify(proof,key,uid,audience,resolver=keys){
 if(typeof proof!=='string'||proof.length>16384)throw Object.assign(Error(),{step:'missing-id-token'})
 const {payload}=await jwtVerify(proof,resolver,{issuer:'https://discord.com',audience,algorithms:['RS256'],requiredClaims:['sub','iat','exp','nonce'],clockTolerance:15})
 const checks={
  subject:payload.sub===uid,
  nonce:payload.nonce===nonce(key),
  // jwtVerify already requires our client ID. Multiple audiences also need an authorized party.
  audience:!Array.isArray(payload.aud)||payload.aud.length===1||payload.azp===audience,
  client:payload.azp===undefined||payload.azp===audience,
  clock:payload.iat<=Date.now()/1000+15
 }
 for(const [step,valid] of Object.entries(checks))if(!valid)throw Object.assign(Error(),{step})
 return payload.iat
}
module.exports={device,nonce,verify}
