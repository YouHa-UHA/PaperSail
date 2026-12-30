// Open a single editor per browser profile so two tabs cannot overwrite each other's changes.
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('index.html');
  const [existing] = await chrome.tabs.query({url});
  if (existing) {
    await chrome.windows.update(existing.windowId, {focused: true});
    await chrome.tabs.update(existing.id, {active: true});
    return;
  }
  await chrome.tabs.create({url});
});

// Only the isolated importer in the requesting top-level document can invoke this bridge.
importScripts('editor-api.js');
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if (message?.type !== 'PAPERSAIL_EDITOR' || sender.id !== chrome.runtime.id ||
      sender.frameId !== 0 || !sender.documentId || !sender.tab ||
      sender.origin !== 'https://mp.weixin.qq.com') return;
  chrome.scripting.executeScript({
    target:{tabId:sender.tab.id,documentIds:[sender.documentId]},
    world:'MAIN',func:papersailEditorAction,args:[message.request]
  }).then(rows=>reply(rows[0]?.result || {ok:false,error:'微信编辑器未响应。'}))
    .catch(()=>reply({ok:false,error:'编辑页已变化，请重新核对。'}));
  return true;
});
