const Swarm=require('hyperswarm')
require('hyperdht/testnet')(4).then(net=>{
 require.cache[require.resolve('hyperswarm')].exports=class extends Swarm{
  constructor(opts){super({...opts,dht:net.createNode({firewalled:false})})}
 }
 require('./server')
})
