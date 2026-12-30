// Both clients preview and send the exact same image and crop coordinates.
function coverThumbnail(cover, key) {
  const [x1,y1,x2,y2]=cover[key];
  const width=x2-x1, height=y2-y1;
  if (!(width>0 && height>0 && x1>=0 && y1>=0 && x2<=1 && y2<=1)) {
    throw Error('裁切范围无效');
  }
  const figure=document.createElement('figure');
  figure.className='crop-'+key;
  const frame=document.createElement('div');
  const image=new Image();
  image.alt=coverName(key)+'预览';
  image.src=cover.dataUrl;
  Object.assign(image.style,{
    width:100/width+'%',height:100/height+'%',
    left:-100*x1/width+'%',top:-100*y1/height+'%'
  });
  frame.append(image);
  const label=document.createElement('figcaption');
  label.textContent=coverName(key);
  figure.append(frame,label);
  return figure;
}

async function createCoverReview(source) {
  const updated=source.updated;
  const element=document.createElement('section');
  element.className='cover-review';
  element.innerHTML=`
    <label><input type="checkbox" id="syncCover" disabled>同步封面</label>
    <div class="crop-pair"></div>
    <p class="cover-note"></p>`;
  const checkbox=element.querySelector('input');
  const note=element.querySelector('.cover-note');
  let cover;
  try {
    cover=await prepareCover(source);
    if (cover) {
      element.querySelector('.crop-pair').append(coverThumbnail(cover,'wide'),coverThumbnail(cover,'square'));
      checkbox.disabled=false;
      checkbox.checked=true;
      const layout=cover.mode==='dual'?'两张封面合成一张原图，分别裁切。':'另一种比例按中心裁切。';
      const upload='封面原图将上传至公众号素材库，请在微信核对裁切。';
      const update=()=>{
        note.textContent=checkbox.checked ? layout+upload : '保留当前图文的封面。';
      };
      checkbox.onchange=update;
      update();
    } else {
      note.textContent='本稿未设置封面，将保留当前图文的封面。';
    }
  } catch (error) {
    const reason=(error?.message || '请检查图片').replace(/[。.]$/,'');
    note.textContent='封面准备失败，'+reason+'。可先填入正文，保留原封面。';
    note.classList.add('warning');
  }
  return {
    element,
    isCurrent:()=>draft===source && draft.updated===updated && element.isConnected,
    // The review panel has been removed while originals are being loaded.
    checkSource() {
      if (draft!==source || draft.updated!==updated) throw Error('稿件已修改，请重新核对本次填入的内容。');
    },
    selected:()=>checkbox.checked && !checkbox.disabled ? cover : null
  };
}

function coverReport(article,result) {
  if (!article.cover && !result.cover) return null;
  return result.cover || {ok:false,message:'未收到封面同步结果，请核对当前图文的封面。'};
}
