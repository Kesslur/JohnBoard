const assert=require('node:assert/strict')
assert.equal(require('fs').readFileSync(0,'utf8').trim(),'fixture')
assert.equal(process.env.JB_HOST_DATA,require('path').join(process.cwd(),'state'))
console.log('ok')
// The Windows test closes the reader after the first heartbeat. A lost
// service must release its bot worker even without a clean stop command.
require('./host').watchService(()=>false,150)
setTimeout(()=>process.exit(2),5000)
