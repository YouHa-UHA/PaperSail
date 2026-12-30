// AI collaboration is local to this editor. Opening a new delivery
// is explicit so an arrival never switches away from an in-progress article.
document.addEventListener('DOMContentLoaded',()=>{
  on('htmlImport',()=>openHtmlImport());
  if (window.papersail?.onAgent) {
    $('aiConnectEntry').hidden=false;
    on('aiConnectEntry',()=>openConnectionCenter());
  }
});
const pausedAgent=()=>localStorage.getItem('papersail-agent-paused')==='yes';
function notifyArrival(doc,prior) {
  if (shelf.visible()) shelf.refresh();
  const notice=$('agentNotice');
  const type=prior?'AI 已更新':'AI 已创建稿件';
  notice.innerHTML=`${icon('FileText')}<span><b>${type}</b>${e(doc.title||'未命名推文')}</span>
    <button id="arrivalOpen">查看稿件</button><button id="arrivalHide" aria-label="关闭提醒">${icon('X')}</button>`;
  notice.hidden=false;
  on('arrivalHide',()=>notice.hidden=true);
  on('arrivalOpen',async()=>{
    notice.hidden=true;
    const next=await library.read(doc.id);
    if (!next) return toast('此稿已移除');
    if (draft?.id!==next.id) {await shelf.syncLibrary();await openDraft(next);}
    else $('scroll').scrollTop=0;
  });
}
