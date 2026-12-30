'use strict';
(() => {
  // The homepage footer stays usable without JS. The journal keeps the
  // same generated package links in a template, beside the reader.
  const byId = id => document.getElementById(id);
  const list = document.querySelector('.downloads') || byId('download-list')?.content;
  if (!list || !window.HTMLDialogElement?.prototype.showModal) return;
  const sources = [list, ...Array.from(list.querySelectorAll('template'), t => t.content)];
  const versions = new Map();
  for (const source of sources) {
    for (const link of source.querySelectorAll('a[data-version]')) {
      const {version, bytes} = link.dataset;
      const item = link.cloneNode(true);
      const size = document.createElement('small');
      size.textContent = Math.round(Number(bytes)/1e6) + ' MB';
      item.querySelector('i').before(size);
      if (!versions.has(version)) versions.set(version, []);
      versions.get(version).push(item);
    }
  }
  if (!versions.size) return;
  document.body.insertAdjacentHTML('beforeend', `<dialog id="download" aria-labelledby="download-title">
  <div class="download-sheet">
    <div class="download-head">
      <h2 id="download-title">下载纸帆</h2>
      <span id="download-version"></span>
      <button aria-label="关闭下载窗口"><i class="i X"></i></button>
    </div>
    <div id="packages" aria-live="polite"></div>
  </div>
</dialog>`);
  const download = byId('download');
  const current = versions.keys().next().value;
  const versionLabel = byId('download-version');
  const releases = list.querySelector('.releases');
  const showPackages = version => byId('packages').replaceChildren(...versions.get(version));
  let selector;
  if (versions.size > 1) {
    selector = document.createElement('select');
    selector.setAttribute('aria-label', '选择下载版本');
    for (const version of versions.keys()) selector.add(new Option(version, version));
    selector.onchange = () => showPackages(selector.value);
    versionLabel.append(selector);
    if (releases) releases.hidden = false;
  } else {
    versionLabel.textContent = current;
  }
  byId('packages').after(list.querySelector('p').cloneNode(true));

  let opener;
  for (const trigger of document.querySelectorAll('a[href="#get"], a[href="index.html#get"], .downloads .releases')) {
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-controls', download.id);
    trigger.onclick = event => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      opener = trigger;
      if (selector) selector.value = current;
      showPackages(current);
      download.showModal();
      download.scrollTop = 0;
    };
  }
  download.querySelector('button').onclick = () => download.close();
  download.onclick = event => {
    if (event.target === download) download.close();
  };
  download.onkeydown = event => event.stopPropagation();
  download.onclose = () => opener?.focus({preventScroll:true});
})();
