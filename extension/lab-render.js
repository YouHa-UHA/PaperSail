// Pure renderer shared by the preview, export and isolated editor integration.
// Keep every photo in one image element; none of the effects require client scripts.
function labPictureLimits(effect) {
  if (effect === 'single') return [1, 1];
  if (effect === 'tapFold') return [2, 2];
  if (effect === 'tapPage' || effect === 'tapStack') return [2, 9];
  return [2, Infinity];
}
function labPictureIssue(effect, count) {
  const [min, max] = labPictureLimits(effect);
  if (count >= min && count <= max) return '';
  if (effect === 'tapFold') return '展开与收起需要 2 张图片，第一张作封面，第二张为展开内容。';
  if (max === 9) return '请选择 2 至 9 张图片，或拆成多组。';
  return '请至少选择两张图片。';
}

function labDefaultHint(effect) {
  const hints = {
    tapFold: '轻触封面展开或收起', tapPage: '轻触翻到下一张', tapStack: '轻触叠上下一张',
    open: '轻触封面展开 ↓', toggle: '轻触封面展开或收起', gallery: '左右滑动浏览 ↔',
    switch: '轻触图片切换', carousel: '自动轮播', fade: '自动播放',
    overlay: '轻触叠放下一张', magazine: '', static: ''
  };
  return Object.hasOwn(hints, effect) ? hints[effect] : undefined;
}
// Empty hides the reader hint. An absent value follows the selected effect.
function labReaderHint(block) {
  const fallback = labDefaultHint(block.effect);
  const custom = block.gestureHint;
  if (custom === undefined) return fallback;
  if (typeof custom !== 'string' || custom.length > 32 || /[\r\n]/.test(custom)) {
    throw Error('组图操作提示须为 32 字以内的单行文字。');
  }
  return fallback ? custom.trim() : '';
}
function renderLabBlock(block, photos, isBundled = false) {
  const effect = block?.effect;
  if (labDefaultHint(effect) === undefined || !/^[A-Za-z0-9_-]{1,96}$/.test(block.id || '')) {
    throw new Error('互动组件类型或编号无效。');
  }
  const issue = labPictureIssue(effect, Array.isArray(photos) ? photos.length : 0);
  if (issue) throw new Error(issue);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  const number = value => Number(value.toFixed(5));
  const width = 750;
  const frames = photos.map((photo, index) => {
    const { url, width: w, height: h } = photo;
    const inline = /^data:image\/(?:jpeg|png|webp|gif);base64,[a-z0-9+/]+=*$/i;
    const hosted = /^https:\/\/(?:mmbiz[a-z0-9_-]*\.qpic\.cn|mmbiz\.qlogo\.cn)\/[^\s"'<>\\]+$/i;
    const bundled = isBundled === true && /^union\/[a-z0-9_-]+\.(png|jpe?g|webp)$/i.test(url);
    if (typeof url !== 'string' || !(inline.test(url) || hosted.test(url) || bundled)) {
      throw new Error('互动图片必须是本地原图或微信图片。');
    }
    if (![w, h].every(n => Number.isSafeInteger(n) && n > 0 && n <= 100000)) {
      throw new Error('互动图片尺寸无效，请重新选择。');
    }
    return { url: escape(url), name: escape(photo.name || '配图 ' + (index + 1)), h: number(width * h / w) };
  });
  const n = frames.length;
  // SMIL interprets a hyphen in an event reference as a negative time offset.
  const prefix = 'papersail_' + block.id.replaceAll('_', '_u').replaceAll('-', '_h') + '_';
  const title = escape(String(block.text || '').trim());
  const hint = escape(labReaderHint(block));
  const header = title || hint
    ? '<section style="margin:0 0 12px;line-height:1.55;text-align:' + (title ? 'left' : 'right') + ';">' +
      (title ? '<strong style="font-size:18px;letter-spacing:1px;color:#263d43;">' + title + '</strong>' : '') +
      (hint ? '<span style="display:inline-block;margin-left:12px;max-width:calc(100% - 12px);overflow-wrap:anywhere;font-size:12px;color:#637878;">' + hint + '</span>' : '') +
      '</section>' : '';
  const svgStart = (height, style = '') =>
    '<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 750 ' + number(height) +
    '" preserveAspectRatio="xMinYMin meet" style="display:block;height:auto;overflow:hidden;' + style + '">';
  const image = (frame, x, y, w = width) =>
    '<image href="' + frame.url + '" x="' + number(x) + '" y="' + number(y) +
    '" width="' + number(w) + '" height="' + number(w * frame.h / width) +
    '" preserveAspectRatio="xMidYMid meet"><title>' + frame.name + '</title></image>';
  const img = frame => '<img src="' + frame.url + '" alt="' + frame.name +
    '" style="display:block;width:100%;max-width:100%;height:auto;border:0;">';
  const hit = (id, height, extra = '') =>
    '<rect' + (id ? ' id="' + id + '"' : '') + ' width="750" height="' + number(height) +
    '" fill="#fff" fill-opacity="0" pointer-events="visiblePainted" style="cursor:pointer;"' + extra + '></rect>';

  function expand() {
    // The art sits in a zero-height layer. Animating the separate SVG's width
    // changes its intrinsic height so following sections move with the reveal.
    let total = 0;
    const art = frames.map((frame, index) => {
      if (index) total += 12;
      const html = image(frame, 0, total);
      total += frame.h;
      return html;
    }).join('');
    const cover = frames[0].h;
    const end = number(100 * total / cover) + '%';
    const single = effect === 'open';
    const opener = prefix + 'open';
    const closer = prefix + 'close';
    const taps = single ? '' : hit(opener, cover) +
      '<rect id="' + closer + '" width="750" height="' + cover +
      '" visibility="hidden" fill="#fff" fill-opacity="0" pointer-events="visiblePainted" style="cursor:pointer;">' +
      '<set attributeName="visibility" to="visible" begin="' + opener + '.click" end="' + closer + '.click"></set></rect>';
    const animate = (begin, values) => '<animate attributeName="width" begin="' + begin +
      '" dur="0.35s" values="' + values + '" fill="freeze"' + (single ? ' restart="never"' : '') + '></animate>';
    const animation = single ? animate('click', '100%;' + end) + hit('', cover)
      : animate(opener + '.click', '100%;' + end) + animate(closer + '.click', end + ';100%');
    return '<section style="display:block;width:100%;overflow:hidden;line-height:0;">' +
      '<section style="height:0;line-height:0;">' + svgStart(total, 'max-width:100% !important;') +
      art + taps + '</svg></section>' + svgStart(cover, 'max-width:none !important;pointer-events:none;') +
      animation + '</svg></section>';
  }

  function slides() {
    const layered = effect === 'overlay';
    const maxHeight = Math.max(...frames.map(frame => frame.h));
    const height = layered ? maxHeight * .84 + 114 : maxHeight;
    const tapId = index => prefix + 'slide' + index;
    const next = index => tapId(index) + '.click';
    const content = frames.map((frame, index) => {
      // Tap to advance. The last card clears the pile so the first can be seen again.
      const show = index === 0
        ? (layered ? '' : '<set attributeName="visibility" to="hidden" begin="' + next(0) + '" end="' + next(n-1) + '"></set>')
        : '<set attributeName="visibility" to="visible" begin="' + next(index-1) + '" end="' +
          next(layered ? n-1 : index) + '"></set>';
      let picture = image(frame, 0, (height - frame.h) / 2);
      if (layered) {
        const top = (height - frame.h * .84) / 2;
        const degree = [ -3, 2, -1, 3 ][index % 4];
        const enter = index ? '<animateTransform attributeName="transform" type="translate" from="750 35" to="0 0" begin="' +
          next(index-1) + '" dur="0.3s"></animateTransform>' : '';
        picture = '<g>' + enter + '<g transform="rotate(' + degree + ' 375 ' + number(height/2) + ')">' +
          '<rect x="44" y="' + number(top - 11) + '" width="666" height="' + number(frame.h * .84 + 36) + '" fill="#201b13" opacity="0.14"></rect>' +
          '<rect x="42" y="' + number(top - 18) + '" width="666" height="' + number(frame.h * .84 + 36) + '" fill="#fff"></rect>' +
          image(frame, 60, top, 630) + '</g></g>';
      }
      return '<g visibility="' + (index ? 'hidden' : 'visible') + '">' + show + picture +
        '<rect x="0" y="' + number(height) + '" width="750" height="6" fill="#dae0db"></rect>' +
        '<rect x="0" y="' + number(height) + '" width="' + number(width * (index + 1) / n) +
        '" height="6" fill="#4d736d"></rect>' + hit(tapId(index), height + 6) + '</g>';
    }).join('');
    return svgStart(height + 6, 'background-color:' + (layered ? '#eeeae1' : '#f5f6f4') + ';') + content + '</svg>';
  }

  function autoplay() {
    const height = Math.max(...frames.map(frame => frame.h));
    const duration = n * 4;
    let art;
    if (effect === 'carousel') {
      const values = [];
      const times = [];
      for (let i = 0; i < n; i++) {
        values.push(-width * i + ' 0', -width * i + ' 0');
        times.push(number(i/n), i === n-1 ? 1 : number((i + .86)/n));
      }
      art = '<g><animateTransform attributeName="transform" type="translate" values="' + values.join(';') +
        '" keyTimes="' + times.join(';') + '" dur="' + duration + 's" repeatCount="indefinite"></animateTransform>' +
        frames.map((frame, i) => image(frame, i * width, (height - frame.h)/2)).join('') + '</g>';
    } else {
      const keys = [0, .2/n, 1/n, 1.2/n, 1].map(number).join(';');
      art = frames.map((frame, i) => '<g opacity="' + (i ? 0 : 1) + '">' +
        '<animate attributeName="opacity" values="0;1;1;0;0" keyTimes="' + keys +
        '" begin="-' + number(((n-i) % n) * 4 + .8) + 's" dur="' + duration + 's" repeatCount="indefinite"></animate>' +
        image(frame, 0, (height - frame.h)/2) + '</g>').join('');
    }
    return svgStart(height, 'background-color:#f4f5f2;') + art + '</svg>';
  }

  function spread() {
    let output = img(frames[0]);
    for (let i = 1; i < n; i += 2) {
      const left = frames[i], right = frames[i + 1];
      if (!right) {
        output += '<section style="margin:10px 0 0;">' + img(left) + '</section>';
        break;
      }
      // Pictures of different shapes share a baseline without cropping either one.
      const leftWidth = number(100 * right.h / (left.h + right.h));
      output += '<table style="margin-top:10px;width:100%;table-layout:fixed;border-collapse:collapse;">' +
        '<tbody><tr><td style="width:' + leftWidth + '%;padding:0 5px 0 0;vertical-align:middle;">' +
        img(left) + '</td><td style="padding:0 0 0 5px;vertical-align:middle;">' + img(right) + '</td></tr></tbody></table>';
    }
    return output;
  }

  // Each trigger starts on its own group. WeChat can strip IDs and break
  // "otherElement.click" references. Don't share targets between components.
  const touchArea = (x, w, h) => '<rect x="' + x + '" width="' + number(w) +
    '" height="' + number(h) + '" fill="#fff" fill-opacity="0" pointer-events="visiblePainted" style="cursor:pointer;"></rect>';
  function tapFold() {
    const cover = frames[0].h;
    const total = number(cover + frames[1].h);
    const timing = ' begin="click" restart="never" dur=".28s" fill="freeze"';
    // Put the art in the flow exactly once. Each zero-net-height spacer
    // contributes just its height change. The topmost target is used first.
    let body = '<section style="height:0;line-height:0;pointer-events:none;">' +
      svgStart(total, 'pointer-events:none;') + image(frames[0],0,0) + image(frames[1],0,cover) + '</svg></section>';
    for (let i = 4; i >= 0; --i) {
      const from = i % 2 ? total : cover, to = i % 2 ? cover : total;
      const percent = h => number(h * 100 / cover) + '%';
      body += '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 750 ' + cover +
        '" width="' + percent(from) + '" style="display:block;height:auto;overflow:hidden;max-width:none!important;' +
        'pointer-events:none;margin-bottom:-' + number(from * 100 / width) + '%;">' +
        '<animate attributeName="width" to="' + percent(to) + '"' + timing + '></animate><g>' +
        touchArea(0, width * cover / from, cover) +
        '<animateTransform attributeName="transform" type="translate" values="0 0;0 0;800 0" keyTimes="0;0.96;1"' +
        timing + '></animateTransform></g></svg>';
    }
    return '<section style="width:100%;line-height:0;overflow:hidden;box-sizing:content-box;padding-bottom:' +
      number(cover * 100 / width) + '%;">' + body + '</section>';
  }

  function tapSequence() {
    const pile = effect === 'tapStack';
    // Fit mixed portrait/landscape photos without cropping, preserving the
    // dimensions of the tested 2:1 stack. An opaque page masks prior frames.
    const maxWidth = pile ? 610 : width;
    // Leave enough room for the rotated border and its shadow at ±7 degrees.
    const maxHeight = pile ? 816 : 1080;
    const fitted = frames.map(frame => {
      const h = Math.min(frame.h * maxWidth / width, maxHeight);
      return {frame, h, w: h * width / frame.h};
    });
    const height = number(Math.max(160, ...fitted.map(f => f.h)) + (pile ? 195 : 4));
    const card = i => {
      const {frame, w, h} = fitted[i];
      const x = width * i, left = x + (width - w) / 2;
      const bar = '<rect x="' + x + '" width="' + number(width * (i+1) / n) +
        '" height="4" y="' + number(height - 4) + '" fill="#16a691"></rect>';
      if (!pile) return '<rect x="' + x + '" width="750" height="' + height + '" fill="#f5f6f4"></rect>' +
        image(frame, left, (height - 4 - h) / 2, w) + bar;
      const angle = [-7, 5, -1, 4, -4, 6][i % 6];
      const top = (height - h) / 2 - 5.5;
      const border = (dx,dy,paint) => '<rect x="' + number(left + dx) + '" y="' + number(top + dy) +
        '" width="' + number(w + 28) + '" height="' + number(h + 34) + '" ' + paint + '></rect>';
      return '<g transform="rotate(' + angle + ' ' + (x + width / 2) + ' ' + number(height / 2) + ')">' +
        border(-11,-6,'fill="#322523" opacity=".15"') + border(-14,-14,'fill="#fff"') +
        image(frame,left,top,w) + '</g>' + bar;
    };
    // A nested group owns each remaining step. Never move the final photo
    // out of frame, even when the reader continues to tap.
    let steps = '';
    for (let i = n - 1; i > 0; --i) {
      steps = '<g><animateTransform attributeName="transform" type="translate" from="0 0" to="-750 0" ' +
        'begin="click" restart="never" dur="' + (pile ? '.19' : '.28') + 's" fill="freeze"></animateTransform>' +
        card(i) + steps + touchArea((i - 1) * width, width, height) + '</g>';
    }
    return '<section style="width:100%;line-height:0;overflow:hidden;">' + svgStart(height) +
      (pile ? '<rect width="750" height="' + height + '" fill="#f1eadf"></rect>' : '') + card(0) + steps + '</svg></section>';
  }

  let body;
  if (effect === 'tapFold') body = tapFold();
  else if (effect === 'tapPage' || effect === 'tapStack') body = tapSequence();
  else if (effect === 'open' || effect === 'toggle') body = expand();
  else if (effect === 'switch' || effect === 'overlay') body = slides();
  else if (effect === 'carousel' || effect === 'fade') body = autoplay();
  else if (effect === 'magazine') body = spread();
  else if (effect === 'gallery') {
    body = '<section style="white-space:nowrap;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;line-height:0;">' +
      frames.map((frame, index) => '<section style="display:inline-block;vertical-align:middle;scroll-snap-align:center;width:90%;' +
        (index ? 'margin-left:10px;' : '') + '">' + img(frame) + '</section>').join('') + '</section>';
  } else body = frames.map(img).join('<section style="height:10px;"></section>');
  return '<section data-papersail-effect="' + effect + '" style="display:block;max-width:100%;margin:0 0 22px;line-height:0;">' +
    header + body + '</section>';
}
