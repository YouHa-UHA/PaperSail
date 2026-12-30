(() => {
  'use strict';

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function loadSource(source) {
    if (typeof source !== 'string' || !source.trim()) throw new Error('请选择封面原图。');
    if (/^data:image\/(png|jpeg|webp|gif|avif);base64,/i.test(source)) return source;
    const url = new URL(source, document.baseURI);
    if (url.origin !== location.origin || url.protocol !== location.protocol) {
      throw new Error('请从本机选择封面图片。');
    }
    return url.href;
  }

  // 横版使用整数倍的 47 × 20，避免导出时对图片做非等比拉伸。
  function outputSize(width, ratio) {
    const unit = ratio === 1 ? 1 : 47;
    const scale = Math.max(1, Math.floor(Math.min(width, 8192) / unit));
    return { width: scale * unit, height: scale * (ratio === 1 ? 1 : 20) };
  }

  function focalPoint(settings) {
    const value=(key,otherwise,min=0,max=1)=>Number.isFinite(settings?.[key])
      ? clamp(settings[key],min,max) : otherwise;
    return {x:value('x',.5),y:value('y',.5),zoom:value('zoom',1,1,4)};
  }

  // Focus is a point in the original, independent of the current viewport.
  // Clamp only the viewport so swapping to a different aspect keeps the point.
  function geometry(image,ratio,focus) {
    const iw=image.naturalWidth,ih=image.naturalHeight;
    const width=Math.min(iw,ih*ratio)/focus.zoom,height=width/ratio;
    const left=clamp(focus.x*iw-width/2,0,iw-width);
    const top=clamp(focus.y*ih-height/2,0,ih-height);
    return {left,top,width,height,output:outputSize(width,ratio)};
  }

  function exportJpeg(image, crop) {
    if (crop.left === 0 && crop.top === 0 && crop.width === image.naturalWidth && crop.height === image.naturalHeight &&
        crop.output.width === image.naturalWidth && crop.output.height === image.naturalHeight &&
        /^data:image\/jpeg;base64,/i.test(image.src)) return image.src;
    const canvas = document.createElement('canvas');
    canvas.width = crop.output.width;
    canvas.height = crop.output.height;
    const context = canvas.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, crop.left, crop.top, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
    const jpeg = canvas.toDataURL('image/jpeg', 0.96);
    if (!jpeg.startsWith('data:image/jpeg')) throw new Error('无法生成封面，请换一张图再试。');
    return jpeg;
  }

  // Replacing a framed image uses exactly the same canvas math as interactive
  // edits. Always start from its original bytes, never a previous JPEG export.
  async function bodyCrop(original,frame,initial,{interactive=true,check}={}) {
    if(!original||!['panorama','square'].includes(frame))throw Error('找不到原图或裁切比例。');
    const square=frame==='square',ratio=square?1:2.35;
    const source=imageURL.test(original.dataUrl)?original.dataUrl:
      (await withOriginals({assets:{photo:original}})).assets.photo.dataUrl;
    if(!imageURL.test(source))throw Error('请从本机选择正文图片。');
    if(source.startsWith('data:image/gif'))throw Error('动图需要使用原图比例，请先还原裁切。');
    let crop;
    if(interactive){
      check?.();
      crop=await window.editCover({source,ratio,initial,bodyPhoto:true});
      if(!crop)return null;
    }else{
      const image=new Image();image.src=source;
      try{await image.decode()}catch{throw Error('无法读取图片，请换一张原图。')}
      const settings=focalPoint(initial);
      const box=geometry(image,ratio,settings);
      crop={dataUrl:exportJpeg(image,box),settings,...box.output};
    }
    const {width,height,dataUrl,settings}=crop;
    const name=original.name.replace(/\.[^.]+$/,'')+(square?'-方形':'-宽幅')+'.jpg';
    return {photo:{name,dataUrl,width,height},settings};
  }

  function installCrop(b,originalId,frame,crop) {
    // A fresh edit may recreate an earlier crop exactly. Share its bytes
    // without taking over an original or rewriting a second placement.
    const asset=Object.keys(draft.assets).find(id=>id!==originalId&&
      draft.assets[id].name===crop.photo.name&&draft.assets[id].dataUrl===crop.photo.dataUrl)||uid();
    if(!Object.hasOwn(draft.assets,asset))draft.assets[asset]=crop.photo;
    Object.assign(b,{asset,originalAsset:originalId,frame,cropSettings:crop.settings});
  }
  window.paperPhotoCrop={bodyCrop,installCrop};

  window.editCover = async function editCover({source, ratio, initial, bodyPhoto=false}) {
    const square = ratio === 1;
    ratio = square ? 1 : 2.35;
    const dialog = document.createElement('dialog');
    dialog.className = 'papersail-crop';
    dialog.setAttribute('aria-labelledby', 'papersail-crop-title');
    dialog.innerHTML = `
      <div class="papersail-crop-header">
        <h2 id="papersail-crop-title">裁剪${square ? '方形' : '横版'}${bodyPhoto?'正文图片':'封面'}</h2>
        <span>${square ? '1 ∶ 1' : '2.35 ∶ 1'}</span>
      </div>
      <div class="papersail-crop-stage" tabindex="0" aria-label="拖动图片或使用方向键调整位置">
        <img draggable="false" alt="图片裁剪预览">
        <span class="papersail-crop-focus" aria-hidden="true" hidden></span>
      </div>
      <div class="papersail-crop-help"><button type="button" data-focus aria-pressed="false" disabled>设置焦点</button>
        <span data-guidance>拖动图片或用方向键微调</span><span class="papersail-crop-size"></span></div>
      <label class="papersail-crop-zoom">缩放
        <input type="range" min="100" max="400" step="1" value="100" aria-label="缩放比例">
        <output></output>
      </label>
      <div class="papersail-crop-error" role="alert"></div>
      <div class="papersail-crop-actions">
        <button type="button" data-reset>还原</button>
        <button type="button" data-cancel>取消</button>
        <button type="button" data-confirm disabled>确认裁剪</button>
      </div>`;

    const stage = dialog.querySelector('.papersail-crop-stage');
    stage.classList.toggle('square', square);
    const image = stage.querySelector('img');
    const zoom = dialog.querySelector('input');
    const confirm = dialog.querySelector('[data-confirm]');
    const error = dialog.querySelector('.papersail-crop-error');
    const settings=focalPoint(initial);
    const marker=stage.querySelector('.papersail-crop-focus');
    const button=dialog.querySelector('[data-focus]');
    const guidance=dialog.querySelector('[data-guidance]');
    let choosing=false,priorPoint;
    function choose(value,cancel=false){
      if(value)priorPoint={x:settings.x,y:settings.y,hidden:marker.hidden};
      if(cancel&&priorPoint){
        settings.x=priorPoint.x;settings.y=priorPoint.y;
        redraw();
      }
      choosing=value;
      stage.classList.toggle('picking',choosing);
      button.setAttribute('aria-pressed',String(value));
      button.textContent=value?'取消选点':'设置焦点';
      guidance.textContent=value?'点击图中需要保留的位置':'拖动图片或用方向键微调';
      marker.hidden=cancel&&priorPoint?priorPoint.hidden:false;
    }
    let result = null;
    let crop;
    let drag;

    function redraw() {
      const iw = image.naturalWidth;
      const ih = image.naturalHeight;
      crop=geometry(image,ratio,settings);
      const {left,top,width,height,output}=crop;
      marker.style.left=(settings.x*iw-left)/width*100+'%';
      marker.style.top=(settings.y*ih-top)/height*100+'%';
      image.style.width = `${iw / width * 100}%`;
      image.style.left = `${-left / width * 100}%`;
      image.style.top = `${-top / height * 100}%`;
      zoom.value = Math.round(settings.zoom * 100);
      dialog.querySelector('output').value = zoom.value + '%';
      dialog.querySelector('.papersail-crop-size').textContent = `${output.width} × ${output.height} 像素`;
    }

    button.onclick=()=>{choose(!choosing,choosing);stage.focus()};
    stage.onpointerdown = event => {
      if (!crop || event.button !== 0 || drag) return;
      if(choosing){
        const rect=stage.getBoundingClientRect();
        settings.x=clamp((crop.left+crop.width*(event.clientX-rect.left)/rect.width)/image.naturalWidth,0,1);
        settings.y=clamp((crop.top+crop.height*(event.clientY-rect.top)/rect.height)/image.naturalHeight,0,1);
        choose(false);redraw();
        return;
      }
      stage.setPointerCapture(event.pointerId);
      drag={id:event.pointerId,startX:event.clientX,startY:event.clientY,...crop};
      stage.classList.add('dragging');
    };
    function pan(start,dx,dy){
      const iw=image.naturalWidth,ih=image.naturalHeight;
      if(dx&&iw>start.width)settings.x=(clamp(start.left-dx,0,iw-start.width)+start.width/2)/iw;
      if(dy&&ih>start.height)settings.y=(clamp(start.top-dy,0,ih-start.height)+start.height/2)/ih;
      redraw();
    }
    stage.onpointermove = event => {
      if (event.pointerId !== drag?.id) return;
      const bounds=stage.getBoundingClientRect();
      pan(drag,(event.clientX-drag.startX)/bounds.width*drag.width,
        (event.clientY-drag.startY)/bounds.height*drag.height);
    };
    stage.onlostpointercapture = () => {
      stage.classList.remove('dragging');
      drag = null;
    };
    stage.onkeydown = event => {
      if(!crop)return;
      if(choosing&&['Enter','Escape'].includes(event.key)){
        event.preventDefault();choose(false,event.key==='Escape');return;
      }
      const axis={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
      if(!axis)return;
      event.preventDefault();
      const step=event.shiftKey?10:1;
      if(choosing){
        settings.x=clamp(settings.x+step*axis[0]/image.naturalWidth,0,1);
        settings.y=clamp(settings.y+step*axis[1]/image.naturalHeight,0,1);
        redraw();
      }else pan(crop,step*axis[0],step*axis[1]);
    };
    zoom.oninput = () => {
      if (!crop) return;
      settings.zoom = Number(zoom.value) / 100;
      redraw();
    };
    dialog.querySelector('[data-reset]').onclick = () => {
      if (!crop) return;
      Object.assign(settings, {x: 0.5, y: 0.5, zoom: 1});
      choose(false);marker.hidden=true;
      redraw();
    };
    dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
    confirm.onclick = () => {
      try {
        result = {dataUrl: exportJpeg(image, crop), settings: {...settings}, ...(bodyPhoto?crop.output:{})};
        dialog.close();
      } catch (err) {
        error.textContent = err.name === 'SecurityError'
          ? '浏览器限制直接读取本地文件。请在工作台中重新选择原图后裁剪。'
          : '图片生成失败，请换一张图再试。';
      }
    };

    const finished = new Promise(resolve => {
      dialog.onclose = () => {
        dialog.remove();
        resolve(result);
      };
    });
    document.body.append(dialog);
    dialog.showModal();
    image.onload = () => {
      redraw();
      confirm.disabled = false;button.disabled=false;marker.hidden=!initial;
    };
    image.onerror = () => {
      error.textContent = '原图读取失败，请重新选择图片。';
    };
    try {
      image.src = loadSource(source);
    } catch (err) {
      error.textContent = err.message;
    }
    return finished;
  };
})();
