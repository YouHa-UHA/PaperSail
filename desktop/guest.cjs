// The builder prepends the shared wechat.js in this isolated, sandboxed world.
// No privileged function or IPC channel is exposed to the hosted page.
;(() => {
  const { ipcRenderer, webFrame } = require('electron');
  if (!process.isMainFrame || typeof globalThis.__papersailHandle !== 'function') return;
  async function runInEditor(request) {
    if (location.origin !== 'https://mp.weixin.qq.com') throw new Error('编辑页已变化。');
    try {
      const script = '(' + papersailEditorAction.toString() + ')(' + JSON.stringify(request) + ')';
      return await webFrame.executeJavaScript(script);
    } catch {
      throw new Error('未能连接微信编辑器，请重新打开图文。');
    }
  }
  const active=new Map();
  ipcRenderer.on('papersail:cancel',(_event,id)=>active.get(id)?.abort());
  ipcRenderer.on('papersail:request', async (_event, requestId, message) => {
    const task=new AbortController();
    active.set(requestId,task);
    try {
      const result=location.origin==='https://mp.weixin.qq.com'
        ? await globalThis.__papersailHandle(message,runInEditor,task.signal)
        : {ok:false,error:'请先打开公众号的图文编辑页。'};
      if (!task.signal.aborted) ipcRenderer.send('papersail:response',requestId,result);
    } finally { active.delete(requestId); }
  });
})();
