import crypto = require('node:crypto')

// Only the local editor can call this coordinator. main.cjs owns the Electron
// sender checks, active web view and navigation policy. Keep no manuscript
// snapshots or URLs in the confirmation or in the pending request.
type Tab = {
  generation:number
  wc:{send:(channel:string,...args:unknown[])=>void}
}
type Article = {images?:unknown[]; cover?:unknown}
type Request =
  | {type:'PAPERSAIL_PROBE'}
  | {type:'PAPERSAIL_IMPORT'; fingerprint:string; article:Article; overwrite:boolean}
type Result = {ok:boolean; fingerprint?:string; blank?:boolean; error?:string; partial?:boolean}
type Target = {tab:Tab; generation:number}
type Confirmation = Target & {fingerprint:string; blank:boolean}
type Task = Target & {
  id:string; kind:Request['type']; timer:ReturnType<typeof setTimeout>
  resolve:(result:Result)=>void
}
const invalid=():Result=>({ok:false,error:'目标页已变化，请重新检测。'})

class WechatSession {
  private pending?:Task
  private confirmation?:Confirmation

  get writing() {return this.pending?.kind==='PAPERSAIL_IMPORT'}

  interrupt(tab:Tab) {
    tab.generation++
    if (this.confirmation?.tab===tab) this.confirmation=undefined
    if (this.pending?.tab===tab) this.cancel(this.pending,'页面已变更，请核对编辑页后重新检测。')
  }

  private cancel(task:Task,error:string) {
    if (this.pending!==task) return
    this.pending=undefined
    clearTimeout(task.timer)
    // Same-document navigation and a timeout can leave the preloaded script
    // running. Stop later steps even if the current upload eventually returns.
    try {task.tab.wc.send('papersail:cancel',task.id)} catch { /* web view closed */ }
    task.resolve({ok:false,partial:task.kind==='PAPERSAIL_IMPORT',error})
  }

  receive(sender:unknown,id:string,result:Result) {
    const task=this.pending
    if (!task || task.id!==id || sender!==task.tab.wc) return
    if (task.tab.generation!==task.generation) return this.cancel(task,'页面已变更，请重新检测。')
    clearTimeout(task.timer)
    this.pending=undefined
    if (task.kind==='PAPERSAIL_PROBE' && result?.ok && typeof result.fingerprint==='string' && result.fingerprint) {
      this.confirmation={tab:task.tab,generation:task.generation,fingerprint:result.fingerprint,blank:result.blank===true}
    }
    task.resolve(result && typeof result.ok==='boolean'?result:invalid())
  }

  probe(tab?:Tab) {return this.send(tab,{type:'PAPERSAIL_PROBE'})}

  insert(tab:Tab|undefined,fingerprint:string,article:Article,overwrite:boolean) {
    const check=this.confirmation
    if (!tab || !check || check.tab!==tab || check.generation!==tab.generation ||
        fingerprint!==check.fingerprint || !article || (!check.blank && overwrite!==true)) return invalid()
    return this.send(tab,{type:'PAPERSAIL_IMPORT',fingerprint,article,overwrite:!check.blank})
  }

  private send(tab:Tab|undefined,message:Request) {
    if (!tab || this.writing) return invalid()
    this.confirmation=undefined
    if (this.pending) this.cancel(this.pending,'请以最近一次核对为准。')
    const id=crypto.randomUUID()
    const wait=message.type==='PAPERSAIL_IMPORT'
      ? 26000+(message.article.images?.length||0)*35000+(message.article.cover?45000:0)
      : 9000
    return new Promise<Result>(resolve=>{
      const timer=setTimeout(()=>this.cancel(task,'等待结果超时，请先核对已填内容再重试。'),wait)
      const task:Task={id,tab,generation:tab.generation,kind:message.type,timer,resolve}
      this.pending=task
      try {tab.wc.send('papersail:request',id,message)}
      catch {this.cancel(task,'目标页已关闭，请重新打开。')}
    })
  }
}

export = {WechatSession}
