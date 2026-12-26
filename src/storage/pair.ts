import { unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isRecord, writeJson } from '../main/settings.js'
import { openStore, type Schema } from './store.js'

// Every mutation is synchronous on the main thread. A journal contains both
// validated after-images, never a debit or a grant to execute a second time.
export function openPair<A,B>(directory:string, first:string, a:Schema<A>, second:string, b:Schema<B>) {
  const journal=join(directory,first+'.pending.json')
  const left=openStore(join(directory,first+'.json'),a)
  const right=openStore(join(directory,second+'.json'),b)
  function parse(raw:unknown) {
    if (!isRecord(raw) || typeof raw.op!=='string' || raw.leftVersion!==a.version ||
        raw.rightVersion!==b.version) throw Error('待恢复的交易版本无效')
    return {op:raw.op,leftVersion:a.version,rightVersion:b.version,
      left:a.parse(raw.left),right:b.parse(raw.right)}
  }
  let pending=openStore(journal,{version:1,parse}).read()
  function recover() {
    if (!pending) return
    left.save(pending.left)
    right.save(pending.right)
    unlinkSync(journal)
    pending=undefined
  }
  function save(x:A,y?:B,op:string=randomUUID()) {
    if (pending) throw Error('请先恢复交易')
    if (y===undefined) return left.save(x)
    const next=parse({op,leftVersion:a.version,rightVersion:b.version,left:x,right:y})
    writeJson(journal,{version:1,data:next})
    pending=next
    recover()
  }
  recover()
  return {save,recover,blocked:()=>!!pending,read:()=>[left.read(),right.read()] as const}
}
