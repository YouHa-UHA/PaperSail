// The gallery only swaps offline captures. It does not launch or control PaperSail.
(() => {
  const el = id => document.getElementById(id);
  const frames = 'media/showcase/';
  const narrow = matchMedia('(max-width: 600px)');
  const setPressed = (group, selected) => {
    el(group).querySelectorAll('button').forEach(button =>
      button.setAttribute('aria-pressed', button === selected ? 'true' : 'false'));
  };
  const brush = el('brush');
  const screen = el('screen');
  el('choices').addEventListener('click', event => {
    const choice = event.target.closest('[data-look]');
    if (!choice) return;
    setPressed('choices', choice);
    const base = frames + choice.dataset.look;
    screen.querySelector('source').srcset = base + '-mobile.jpg';
    screen.href = brush.src = base + '-detail.jpg';
    brush.alt = '纸帆实机画面，第一节标题「一条看不见的路」使用' + choice.textContent + '。';
    el('trial-label').textContent = '一条看不见的路　·　' + choice.textContent;
  });

  const box = el('lightbox');
  const large = el('enlarged');
  const compare = el('compare');
  function changeImage(url, title, wide) {
    large.toggleAttribute('data-wide', wide);
    large.alt = title;
    large.src = url;
    el('caption').textContent = title;
    large.parentElement.scrollTo(0, 0);
  }
  document.querySelectorAll('[data-zoom]').forEach(link => {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      compare.hidden = true;
      changeImage(link.href, link.dataset.title || link.querySelector('img').alt,
        link === screen || !!link.dataset.title || link.href.endsWith('-wide.jpg'));
      box.showModal();
    });
  });
  function example(button) {
    setPressed('compare', button);
    const same = button.dataset.state === 'both';
    changeImage(frames + button.dataset.state + (narrow.matches ? '-mobile.jpg' : '-detail.jpg'),
      same ? '两处标题都用居中短线' : '第二节保留原来的上下细线', false);
  }
  el('spread').addEventListener('click', () => {
    compare.hidden = false;
    example(compare.querySelector('button'));
    box.showModal();
  });
  compare.addEventListener('click', event => {
    if (event.target.matches('[data-state]')) example(event.target);
  });
  narrow.addEventListener('change', () => {
    if (box.open && !compare.hidden) example(compare.querySelector('[aria-pressed=true]'));
  });
  box.addEventListener('click', event => {
    if (event.target === box) box.close();
  });
  el('close-light').addEventListener('click', () => box.close());
  el('copy').addEventListener('click', async () => {
    const line = el('request');
    try {
      await navigator.clipboard.writeText(line.textContent);
      el('copy').textContent = '已复制';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(line);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      el('copy').textContent = '已选中，请手动复制';
    }
  });
})();
