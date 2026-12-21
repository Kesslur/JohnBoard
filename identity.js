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
 if(typeof proof!=='string'||proof.length>16384)throw Error('Missing identity')
 const {payload}=await jwtVerify(proof,resolver,{issuer:'https://discord.com',audience,algorithms:['RS256'],requiredClaims:['sub','iat','exp','nonce'],clockTolerance:15})
 if(payload.sub!==uid||payload.nonce!==nonce(key)||payload.aud!==audience||
    (payload.azp!==undefined&&payload.azp!==audience)||payload.iat>Date.now()/1000+15)throw Error('Identity mismatch')
}
module.exports={device,nonce,verify}
