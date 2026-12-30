// One allowlist shared by the desktop CLI, MCP, the editor and manual review.
// Keep legacy blocks readable. New effects require an explicit decision before AI can use them.
(()=>{
  const stable=Object.freeze(['open','gallery','carousel','fade','magazine','static']);
  const alternatives=Object.freeze({toggle:'open',switch:'gallery',overlay:'magazine'});
  // Manual variants are finite. Never reinterpret an existing looping block.
  const upgrades=Object.freeze({toggle:'tapFold',switch:'tapPage',overlay:'tapStack'});
  const manual=Object.freeze(Object.values(upgrades));
  const experimental=Object.freeze(Object.keys(alternatives));
  const allowed=id=>stable.includes(id);
  function requireAllowed(id) {
    if (allowed(id)) return;
    if (manual.includes(id)) throw Error('该轻触效果只提供给编辑手动使用，请使用 list_components 中的组件。');
    const fallback=typeof id==='string' && Object.hasOwn(alternatives,id) ? alternatives[id] : null;
    if (fallback) throw Error('该效果在微信手机预览中失效，AI 不可使用。可改用 '+fallback+'，修改已有稿件前请先确认替代方案。');
    throw Error('请使用 list_components 列出的正式组件。');
  }
  function guardInput(params) {
    const guard=block=>{if (block?.type==='interactive') requireAllowed(block.effect);};
    if (Array.isArray(params.blocks)) params.blocks.forEach(guard);
    if (Array.isArray(params.changes)) params.changes.forEach(change=>guard(change?.block));
  }
  function unsupported(blocks) {
    return [...new Set(blocks.filter(b=>b.type==='interactive' && !allowed(b.effect) && !manual.includes(b.effect)).map(b=>b.effect))];
  }
  // Shared frames fit the entire original. Widely different ratios can leave margins.
  function photoAdvice(effect,photos) {
    if (!['carousel','fade','tapPage','tapStack'].includes(effect)) return '';
    const ratios=photos.filter(p=>p?.width && p?.height).map(p=>p.width/p.height);
    if (ratios.length<2 || Math.max(...ratios)<=Math.min(...ratios)*1.18) return '';
    return '图片比例差异较大，部分画面会留白。可换用相近比例的图片。';
  }
  const policy=Object.freeze({photoAdvice,stable,manual,upgrades,experimental,alternatives,allowed,requireAllowed,guardInput,unsupported});
  if (typeof module!=='undefined' && module.exports) module.exports=policy;
  else window.papersailEffects=policy;
})();
