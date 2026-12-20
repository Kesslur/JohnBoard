function landscape(){
const canvas=document.querySelector('canvas'),h=90,w=canvas.width=Math.floor(canvas.clientWidth*.52),x0=Math.floor(w*.755)
canvas.height=h
const c=canvas.getContext('2d')
let seed=99
function rand(){seed=seed*16807%2147483647;return seed/2147483647}
function rect(color,x,y,a=1,b=1){c.fillStyle=color;c.fillRect(Math.floor(x),Math.floor(y),a,b)}
let sky=c.createLinearGradient(0,0,0,62)
;['#372476','#9353ce','#ff88a4','#ffad83'].forEach((v,i)=>sky.addColorStop(i/3,v))
rect(sky,0,0,w,h)
for(let i=0;i<w*.32;i++){let x=rand()*w,y=rand()*39;rect('#fffada',x,y);if(i%13===0){rect('#fffada',x-1,y,3);rect('#fffada',x,y-1,1,3)}}
for(let y=-19;y<=19;y++){let r=Math.floor(Math.sqrt(370-y*y));if(![6,11,15].includes(y))rect(y<0?'#fff4bc':'#ffcf98',x0-r,35+y,2*r)}
for(let i=0;i<46;i++)rect('#ffc1bb77',rand()*w,25+rand()*28,Math.floor(rand()*44+4),1)
for(let j=0;j<3;j++){
let n=0
for(let x=0;x<w;x++){
 n=n*.86+rand()*3-1.5
 let y=57+j*6-(10+9*Math.sin(x*.062+j*3)+5*Math.cos(x*.14+j)+n)*Math.min(1,Math.abs(x-x0)/65)
 rect(['#9954ae','#613898','#37256f'][j],x,y,1,90)
}}
for(let y=62;y<h;y++){
let a=29+4*(y-62);rect('#7546ab',x0-a,y,a*2)
for(let i=0;i<12;i++)rect(i<4?'#ffabac':'#ae64cd',x0+(rand()-.5)*(i<4?25:a*2),y,Math.floor(rand()*14)+1)
}
for(let x=0;x<w;x++){
let d=Math.abs(x-x0),y=92-d*.26+5*Math.cos(x*.06)
rect('#1b1645',x,y,1,90)
if(rand()<.23&&d>53){let a=Math.floor(5+rand()*Math.min(37,d*.27));for(let k=0;k<a;k++){let r=Math.floor(k*.16*(1+k%5/6));rect('#1b1645',x-r,y-a+k,1+2*r)}}
}
let shade=c.createLinearGradient(0,0,w*.73,0)
shade.addColorStop(0,'#251c47');shade.addColorStop(.38,'#332259ed');shade.addColorStop(1,'#39216500');rect(shade,0,0,w,h)
}
onresize=landscape;landscape()
