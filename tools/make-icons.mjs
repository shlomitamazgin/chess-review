import fs from 'node:fs'; import zlib from 'node:zlib'
const crc=b=>{let c=~0;for(const x of b){c^=x;for(let k=0;k<8;k++)c=c&1?(c>>>1)^0xedb88320:c>>>1}return ~c>>>0}
const chunk=(t,d)=>{const b=Buffer.concat([Buffer.from(t),d]),l=Buffer.alloc(4),c=Buffer.alloc(4);l.writeUInt32BE(d.length);c.writeUInt32BE(crc(b));return Buffer.concat([l,b,c])}
const pawn=(x,y)=>Math.hypot(x-.5,y-.33)<.115||(y>.42&&y<.47&&Math.abs(x-.5)<.13)||(y>=.47&&y<.68&&Math.abs(x-.5)<.055+(y-.47)*.42)||(y>=.68&&y<.77&&Math.abs(x-.5)<.2)
for(const n of [180,192,512]){
  const raw=Buffer.alloc(n*(n*3+1))
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    let a=0;for(const i of [.25,.75])for(const j of [.25,.75])a+=pawn((x+i)/n,(y+j)/n)/4
    const bg=(x<n/2)===(y<n/2)?[129,182,76]:[106,155,65]
    bg.forEach((v,k)=>raw[y*(n*3+1)+1+x*3+k]=Math.round(v*(1-a)+255*a))
  }
  const h=Buffer.alloc(13);h.writeUInt32BE(n);h.writeUInt32BE(n,4);h[8]=8;h[9]=2
  fs.writeFileSync(new URL(`../app/icons/${n}.png`,import.meta.url),Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]))
}
