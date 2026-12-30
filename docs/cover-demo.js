// Both views use the same, fixed 2.35:1 landscape. Only the square moves.
(() => {
  const host = document.getElementById('covers');
  if (!host) return;

  host.innerHTML = `
    <div class="cover-layout">
      <div class="cover-heading">
        <p class="cover-folio">双封面　／　2.35:1 与 1:1</p>
        <h2>把船留在画面里。</h2>
      </div>
      <div class="cover-instructions">
        <p id="cover-hint">左右拖动白框，给方形封面取景。横版里的那片水面，照旧留着。</p>
        <a href="media/product/covers.webp">查看封面设计器</a>
      </div>
      <figure class="cover-source">
        <div class="cover-track" role="slider" tabindex="0"
             aria-label="方形封面取景位置" aria-describedby="cover-hint"
             aria-valuemin="0" aria-valuemax="100" aria-orientation="horizontal">
          <img src="media/showcase/harbor.jpg" loading="lazy" draggable="false" alt="">
          <span class="cover-frame" aria-hidden="true"></span>
        </div>
        <figcaption>
          <span>横版 <small>2.35 : 1</small></span>
          <button type="button" class="cover-reset" aria-label="复位方形取景框">复位</button>
        </figcaption>
      </figure>
      <figure class="cover-result">
        <div class="cover-square">
          <img src="media/showcase/harbor.jpg" loading="lazy" draggable="false" alt="方形取景预览">
        </div>
        <figcaption><span>方形 <small>1 : 1</small></span></figcaption>
      </figure>
    </div>`;

  const layout = host.querySelector('.cover-layout');
  const track = host.querySelector('.cover-track');
  const frame = host.querySelector('.cover-frame');
  const reset = host.querySelector('.cover-reset');
  const initial = 90;
  let position;
  let drag;

  function place(value) {
    const next = Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
    if (next === position) return;
    position = next;
    layout.style.setProperty('--cover-x', String(position / 100));
    track.setAttribute('aria-valuenow', String(position));
    // The hull spans x=1258…1454 in the original 1662 px panorama.
    const right = 1662 / 2.35 + (1662 - 1662 / 2.35) * position / 100;
    const boat = right < 1258 ? '船在画外' : right < 1454 ? '船部分入画' : '船完整入画';
    track.setAttribute('aria-valuetext', position + '%，' + boat);
  }

  function move(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const { left, width } = track.getBoundingClientRect();
    const size = frame.getBoundingClientRect().width;
    const x = event.clientX - left - drag.grab * size;
    if (width > size) place(100 * x / (width - size));
  }

  track.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    const { left, right, width } = frame.getBoundingClientRect();
    if (!width) return;
    const inside = event.clientX >= left && event.clientX <= right;
    drag = {
      id: event.pointerId,
      grab: inside ? (event.clientX - left) / width : 0.5,
      start: position
    };
    track.focus({ preventScroll: true });
    track.setPointerCapture(event.pointerId);
    if (!inside) move(event);
  });
  track.addEventListener('pointermove', move);
  track.addEventListener('pointerup', event => {
    if (event.pointerId !== drag?.id) return;
    move(event);
    drag = null;
  });
  track.addEventListener('pointercancel', event => {
    if (event.pointerId !== drag?.id) return;
    // A vertical touch scroll should not move the crop.
    place(drag.start);
    drag = null;
  });
  track.addEventListener('lostpointercapture', event => {
    if (event.pointerId === drag?.id) drag = null;
  });
  track.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? 10 : 1;
    const dest = {
      ArrowLeft: position - step, ArrowRight: position + step,
      ArrowDown: position - step, ArrowUp: position + step,
      PageDown: position - 10, PageUp: position + 10,
      Home: 0, End: 100
    }[event.key];
    if (typeof dest !== 'number') return;
    event.preventDefault();
    event.stopPropagation();
    place(dest);
  });
  reset.addEventListener('click', () => place(initial));
  place(initial);
})();
