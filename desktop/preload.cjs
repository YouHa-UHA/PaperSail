'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// The installer needs a usable library, independently of the optional AI service.
if (process.platform==='win32') {
  window.addEventListener('papersail-library-ready',()=>ipcRenderer.send('window:editor-ready'),{once:true});
}

// Only the packaged local editor has these capabilities.
contextBridge.exposeInMainWorld('papersail', {
  windows:process.platform==='win32',
  updates:Object.freeze({
    get:()=>ipcRenderer.invoke('updates:action','get'),
    act:action=>ipcRenderer.invoke('updates:action',action),
    subscribe:fn=>{
      const handler=(_event,state)=>fn(state);
      ipcRenderer.on('updates:state',handler);
      return ()=>ipcRenderer.removeListener('updates:state',handler);
    }
  }),
  navigate: (action, tabId) => ipcRenderer.invoke('browser:navigate', action, tabId),
  inspect: tabId => ipcRenderer.invoke('browser:probe', tabId),
  insert: (tabId, fingerprint, article, overwrite) => ipcRenderer.invoke('browser:insert', tabId, fingerprint, article, overwrite),
  onState: callback => ipcRenderer.on('browser:state', (_event, data) => callback(data)),
  connections: Object.freeze({
    inspect: () => ipcRenderer.invoke('connections:inspect'),
    launch: id => ipcRenderer.invoke('connections:launch',id),
    diagnose: () => ipcRenderer.invoke('connections:diagnose'),
    connect: (id,manual=false) => ipcRenderer.invoke('connections:connect',id,manual),
    disconnect: id => ipcRenderer.invoke('connections:disconnect',id),
    recover: id => ipcRenderer.invoke('connections:recover',id),
    onVerified: fn => {
      const handler=(_event,id)=>fn(id);
      ipcRenderer.on('connections:verified',handler);
      return ()=>ipcRenderer.removeListener('connections:verified',handler);
    },
    examples: () => ipcRenderer.invoke('connections:examples')
  }),
  agentStatus: ()=>ipcRenderer.invoke('agent:status'),
  onAgent: callback=>{
    ipcRenderer.on('agent:request',async(_event,id,request)=>{
      let result;
      try { result={ok:true,data:await callback(request)}; }
      catch (err) { result={ok:false,error:err?.message||'稿件处理失败。'}; }
      ipcRenderer.send('agent:result',id,result);
    });
    return ipcRenderer.invoke('agent:ready');
  },
  onQuit: (flush,resume) => {
    ipcRenderer.on('editor:resume',(_event,id)=>resume(id));
    ipcRenderer.on('editor:flush',async(_event,id)=>{
      let result='failed';
      try {result=await flush(id);} catch {}
      ipcRenderer.send('editor:flushed',id,result);
    });
  }
});
