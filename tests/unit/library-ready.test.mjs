import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createContext,runInContext} from 'node:vm'

// Use the shipped scripts in separate preload and page contexts. No real database or IPC.
function setup(platform='win32') {
  const window=new EventTarget(), calls=[], nodes=new Map()
  const load=(file,context)=>runInContext(readFileSync(new URL('../../'+file,import.meta.url),'utf8'),context,{filename:file})
  const electron={
    contextBridge:{exposeInMainWorld(name,api){window[name]=api}},
    ipcRenderer:{on(){},send(channel){calls.push(channel)},async invoke(channel){calls.push(channel)}}
  }
  load('desktop/preload.cjs',createContext({window,process:{platform},require:()=>electron}))
  const node=id=>{
    if(!nodes.has(id)) nodes.set(id,{
      value:'',scrollTop:0,classList:{toggle(){}},prepend(){},insertAdjacentHTML(){},
      setAttribute(){},addEventListener(){},replaceChildren(){}
    })
    return nodes.get(id)
  }
  const document={
    body:{classList:{contains:()=>true}},querySelector:node,
    addEventListener(type){if(type==='keydown') calls.push('commands')}
  }
  window.paperGuide={libraryReady(){},welcome(){calls.push('render');return true}}
  const page=createContext({
    window,document,Event,indexedDB:{open:()=>({})},$:node,$$:()=>[],on(){},e:String,icon:()=>'',
    papersailCore:{createSearch:()=>rows=>rows,mountSearch(){},draftName:r=>r.title},
    IntersectionObserver:class {constructor(){calls.push('render')}},
    startAgent:()=>window.papersail.onAgent(()=>{})
  })
  load('extension/library.js',page)
  load('extension/shelf.js',page)
  const {library,shelf,start}=runInContext('({library,shelf,start})',page)
  library.inventory=async()=>({rows:[],folders:[]})
  library.pendingReports=async()=>[]
  return {window,document,library,start,refresh:shelf.refresh,calls,node}
}

const receipt='window:editor-ready'
test('Windows 空库在绑定命令并完成首屏渲染后发一次回执，无需启动 AI',async()=>{
  const {window,calls,start,refresh}=setup()
  delete window.papersail.onAgent
  await start()
  await refresh()
  assert.deepEqual(calls,['commands','render',receipt,'render'])
})

test('升级已有稿件库时，稿件列表和命令都已就绪才能发回执',async()=>{
  const {library,start,node,calls}=setup()
  library.inventory=async()=>({rows:[{id:'a',title:'岛屿',updated:1}],folders:[]})
  await start()
  assert.match(node('shelfItems').innerHTML,/岛屿/)
  assert.deepEqual(calls,['commands','render',receipt,'agent:ready'])
})

test('读取或渲染失败时 AI 注册不会误报成功，重试成功可以确认',async()=>{
  const {window,library,calls,start,refresh,node}=setup()
  const {inventory}=library,{welcome}=window.paperGuide
  library.inventory=async()=>{throw Error('read failed')}
  await start()
  assert.match(node('noDraft').innerHTML,/无法载入/)
  assert.deepEqual(calls,['commands','agent:ready'])
  library.inventory=inventory
  window.paperGuide.welcome=()=>{throw Error('render failed')}
  await refresh()
  assert.ok(!calls.includes(receipt))
  window.paperGuide.welcome=welcome
  await refresh()
  assert.deepEqual(calls.slice(-2),['render',receipt])
})

test('过时的首次刷新与已离开的稿件库都不能触发回执',async()=>{
  const {document,library,calls,start,refresh}=setup()
  const {inventory}=library,first=Promise.withResolvers(),second=Promise.withResolvers()
  library.inventory=()=>first.promise
  const initial=start()
  library.inventory=()=>second.promise
  const newer=refresh()
  first.resolve(await inventory())
  await initial
  assert.ok(!calls.includes(receipt))
  document.body.classList.contains=()=>false
  second.resolve(await inventory())
  await newer
  assert.ok(!calls.includes(receipt))
  document.body.classList.contains=()=>true
  library.inventory=inventory
  await refresh()
  assert.deepEqual(calls.slice(-2),['render',receipt])
})

test('旧请求迟到的失败不会覆盖新请求已渲染的界面',async()=>{
  const {library,calls,start,refresh,node}=setup()
  const {inventory}=library,old=Promise.withResolvers()
  library.inventory=()=>old.promise
  const initial=start()
  library.inventory=inventory
  await refresh()
  old.reject(Error('late failure'))
  await initial
  assert.deepEqual(calls,['commands','render',receipt,'agent:ready'])
  assert.doesNotMatch(node('noDraft').innerHTML||'',/无法载入/)
})

test('Mac 保留 AI 注册，不发送 Windows 安装回执',async()=>{
  const {calls,start}=setup('darwin')
  await start()
  assert.deepEqual(calls,['commands','render','agent:ready'])
})
