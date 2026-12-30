'use strict';
// Dedicated preview renderer. No editor methods are exposed to this document.
const {ipcRenderer}=require('electron');
ipcRenderer.once('print:render',async(_event,{html,offset,view,canvas})=>{
  try {
    const main=document.querySelector('main');
    main.className=view;
    main.innerHTML=html;
    if(canvas) {
      main.style.width=canvas.width+'px';
      if(view!=='body') for(const picture of main.querySelectorAll('img')) {
        picture.style.width=canvas.width+'px';
        picture.style.height=canvas.height+'px';
      }
    }
    const svgPhotos=Array.from(main.querySelectorAll('svg image'),node=>{
      const img=new Image();
      img.src=node.getAttribute('href')||'';
      return img;
    });
    await Promise.all([...main.querySelectorAll('img'),...svgPhotos].map(img=>img.decode()));
    await document.fonts.ready;
    // Position the document explicitly. A hidden Chromium window can report
    // scrollY before the compositor has drawn the requested part of the page.
    const width=canvas?.width??innerWidth,height=canvas?.height??(innerHeight-2);
    const fullHeight=Math.max(height,Math.ceil(main.getBoundingClientRect().height));
    const top=Math.min(offset,fullHeight-height);
    const column=main.querySelector(':scope > section');
    const layout={width,contentWidth:column?.clientWidth??width,
      overflow:!!column && column.scrollWidth>column.clientWidth+1};
    document.body.style.overflow='hidden';
    main.style.position='relative';
    main.style.top=(-top)+'px';
    const stripe=document.createElement('div');
    stripe.style.cssText='position:fixed;z-index:2147483647;bottom:0;left:0;right:0;height:2px;background:#16b349';
    if(canvas)stripe.style.top=height+'px';
    document.body.append(stripe);
    ipcRenderer.send('print:ready',{offset:top,fullHeight,layout,
      nextOffset:top+height<fullHeight?Math.min(top+height-50,fullHeight-height):null});
  } catch {
    ipcRenderer.send('print:ready',{error:'预览图片未能解码，请检查素材。'});
  }
});
