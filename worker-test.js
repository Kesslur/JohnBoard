const assert=require('node:assert/strict')
assert.equal(require('fs').readFileSync(0,'utf8').trim(),'fixture')
assert.equal(process.env.JB_HOST_DATA,require('path').join(process.cwd(),'state'))
console.log('ok')
