// Compares accuracy formulas with chess.com's published accuracies; leave-one-game-out error.
// Input: lines "official,rating,moves,lichess,meandrop,bestshare,e05,e10,e20", two per game.
import fs from 'node:fs'
const R=fs.readFileSync(process.argv[2],'utf8').trim().split(/\r?\n/).map(l=>l.split(',').map(Number))
const solve=(X,y)=>{const n=X[0].length,A=Array.from({length:n},(_,i)=>[...Array.from({length:n},(_,j)=>X.reduce((s,r)=>s+r[i]*r[j],0)+(i===j&&i?1e-6:0)),X.reduce((s,r,k)=>s+r[i]*y[k],0)]);for(let i=0;i<n;i++){let p=i;for(let r=i;r<n;r++)if(Math.abs(A[r][i])>Math.abs(A[p][i]))p=r;[A[i],A[p]]=[A[p],A[i]];for(let r=0;r<n;r++)if(r!==i){const f=A[r][i]/A[i][i];for(let c=i;c<=n;c++)A[r][c]-=f*A[i][c]}}return A.map((r,i)=>r[n]/r[i])}
const models={e05:r=>[1,r[6]],e10:r=>[1,r[7]],e20:r=>[1,r[8]],'e05+rating':r=>[1,r[6],r[1]/1000],'e10+rating':r=>[1,r[7],r[1]/1000],'e20+rating':r=>[1,r[8],r[1]/1000]}
const stat=(name,e,extra='')=>console.log(name.padEnd(12),'MAE',(e.reduce((s,x)=>s+Math.abs(x),0)/e.length).toFixed(2),'bias',(e.reduce((s,x)=>s+x,0)/e.length).toFixed(2),'max',Math.max(...e.map(Math.abs)).toFixed(1),extra)
stat('current',R.map(r=>r[3]-r[0]))
for(const [k,f] of Object.entries(models)){
  const e=R.map((r,i)=>{const T=R.filter((_,j)=>j>>1!==i>>1),w=solve(T.map(f),T.map(t=>t[0]));return f(r).reduce((s,x,j)=>s+x*w[j],0)-r[0]})
  stat(k,e,solve(R.map(f),R.map(r=>r[0])).map(x=>x.toFixed(3)).join(' '))
}
