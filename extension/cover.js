// The WeChat page accepts one hosted image, plus two [left, top, right, bottom]
// crop boxes in normalized source coordinates. Work only with the two exported
// designs: never send pixels the user excluded in the crop editor.
async function prepareCover(draft) {
  const horizontal = coverData(draft,'wide');
  const square = coverData(draft,'square');
  if (!horizontal && !square) return null;

  async function decode(src) {
    if (!imageURL.test(src)) throw new Error('封面格式无效，请在工作台重新选图。');
    const image = new Image();
    image.src = src;
    try { await image.decode(); }
    catch { throw new Error('封面读取失败，请重新选择图片。'); }
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('无法读取封面尺寸。');
    return image;
  }

  function centered(width,height,ratio) {
    const w = Math.min(1,ratio*height/width);
    const h = Math.min(1,width/(ratio*height));
    return [(1-w)/2,(1-h)/2,(1+w)/2,(1+h)/2];
  }

  const dual = Boolean(horizontal && square && horizontal !== square);
  const [left,right] = await Promise.all([decode(horizontal || square), dual ? decode(square) : null]);
  const src = horizontal || square;
  if (!dual && left.naturalWidth*left.naturalHeight <= 6000000 && src.length <= 12*1024*1024 &&
      /^data:image\/(jpeg|png);/.test(src)) {
    const width=left.naturalWidth, height=left.naturalHeight;
    return {name:src.startsWith('data:image/png')?'纸帆封面.png':'纸帆封面.jpg',
      dataUrl:src,width,height,mode:'single',wide:centered(width,height,2.35),square:centered(width,height,1)};
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法生成封面，请重新选图。');
  if (dual) {
    // Integer multiples of 47:20 and 20:20 avoid a fractional seam. A 1880×800
    // and an 800×800 design therefore both retain their original pixel grids.
    const unit = Math.min(60,Math.max(1,Math.floor(Math.max(
      Math.min(left.naturalWidth/47,left.naturalHeight/20),
      Math.min(right.naturalWidth,right.naturalHeight)/20))));
    canvas.width = 67*unit;
    canvas.height = 20*unit;
  } else {
    const scale = Math.min(1,Math.sqrt(4800000/(left.naturalWidth*left.naturalHeight)),
      4096/Math.max(left.naturalWidth,left.naturalHeight));
    canvas.width = Math.max(1,Math.floor(left.naturalWidth*scale));
    canvas.height = Math.max(1,Math.floor(left.naturalHeight*scale));
  }
  const {width,height}=canvas;
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,width,height);
  ctx.imageSmoothingQuality='high';
  function draw(image,x,w) {
    // Imported legacy manuscripts can have uncropped cover sources. Match the
    // center-cropped preview instead of stretching the source.
    const [x0,y0,x1,y1]=centered(image.naturalWidth,image.naturalHeight,w/height);
    ctx.drawImage(image,x0*image.naturalWidth,y0*image.naturalHeight,
      (x1-x0)*image.naturalWidth,(y1-y0)*image.naturalHeight,x,0,w,height);
  }
  const boundary=dual ? width-height : width;
  draw(left,0,boundary);
  if (dual) draw(right,boundary,height);
  let dataUrl=canvas.toDataURL('image/png');
  if (dataUrl.length>12*1024*1024) dataUrl=canvas.toDataURL('image/jpeg',0.97);
  if (!imageURL.test(dataUrl) || dataUrl.length>12*1024*1024) {
    throw new Error('封面合成失败或文件过大，请缩小图片后重试。');
  }
  return {name:'纸帆封面'+(dual?'-双版':'')+(dataUrl.startsWith('data:image/png')?'.png':'.jpg'),
    dataUrl,width,height,mode:dual?'dual':'single',
    wide:dual?[0,0,boundary/width,1]:centered(width,height,2.35),
    square:dual?[boundary/width,0,1,1]:centered(width,height,1)};
}
