import { randomUUID } from 'node:crypto'
import { isRecord } from '../main/settings.js'
import { validId } from '../companion/wallet.js'

export interface Note { id:string; text:string; color:string; pinned:boolean }
export function parseNote(v:unknown):Note {
  if(!isRecord(v)||!validId(v.id)||typeof v.text!=='string'||!v.text.trim()||v.text.length>4000||
     typeof v.pinned!=='boolean'||typeof v.color!=='string'||!['gold','mint','blue','rose'].includes(v.color))
    throw Error('请填写 1～4000 个字符并选择便签颜色')
  return {id:v.id,text:v.text,color:v.color,pinned:v.pinned}
}
export function changeNote(notes:Note[],input:Record<string,unknown>) {
  const {id,action,value}=input
  const note=notes.find(n=>n.id===id)
  if(action==='note.save' && isRecord(value) && (note||id==='')) {
    const next=parseNote({id:note?.id??randomUUID(),text:value.text,color:value.color,pinned:note?.pinned??false})
    if(note) Object.assign(note,next)
    else notes.unshift(next)
  } else if(action==='note.pin'&&note&&typeof value==='boolean') note.pinned=value
  else if(action==='note.delete'&&note) notes.splice(notes.indexOf(note),1)
  else throw Error('便签不存在或输入无效')
}
