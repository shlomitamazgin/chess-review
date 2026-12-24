// Builds app/data/book.json from the CC0 lichess-org/chess-openings TSV files. Usage: node build-book.mjs <tsv dir>
import fs from 'node:fs'; import {Chess} from '../app/vendor/chess.js'
const book={}
const key=f=>f.split(' ').slice(0,3).join(' ')
for(const f of 'abcde')for(const row of fs.readFileSync(`${process.argv[2]}/${f}.tsv`,'utf8').split(/\r?\n/).slice(1)){
  const [eco,name,pgn]=row.split('\t'); if(!pgn)continue
  const c=new Chess()
  for(const san of pgn.split(' ').filter(t=>!/^\d+\./.test(t))){c.move(san);book[key(c.fen())]??=0}
  book[key(c.fen())]=`${eco} ${name}`
}
fs.writeFileSync(new URL('../app/data/book.json',import.meta.url),JSON.stringify(book))
console.log(Object.keys(book).length,'positions')
