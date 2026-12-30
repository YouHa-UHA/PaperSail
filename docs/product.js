'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const menu = byId('menu');
  const nav = byId('main-nav');
  const setMenu = open => menu.setAttribute('aria-expanded', String(open));
  menu.onclick = () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    setMenu(open);
    if (open) nav.querySelector('a').focus({preventScroll:true});
  };
  document.addEventListener('click', event => {
    if (!menu.contains(event.target)) setMenu(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      setMenu(false);
      menu.focus();
    }
  });
  document.addEventListener('focusin', e => {
    if (!byId('top').contains(e.target)) setMenu(false);
  });

  const steps = Array.from(document.querySelectorAll('.step button'));
  function selectStep(active) {
    for (const step of steps) {
      step.setAttribute('aria-expanded', String(active === step));
      for (const id of step.getAttribute('aria-controls').split(' ')) {
        byId(id).hidden = step !== active;
      }
    }
  }
  function move(e, items) {
    const current = items.indexOf(e.currentTarget);
    const next = {ArrowLeft:current-1, ArrowRight:current+1, Home:0, End:items.length-1};
    if (items === steps) Object.assign(next, {ArrowUp:current-1, ArrowDown:current+1});
    if (e.altKey || e.ctrlKey || e.metaKey || !(e.key in next)) return;
    e.preventDefault();
    const target = items[(next[e.key]+items.length)%items.length];
    target.focus({preventScroll:true});
    target.click();
  }
  steps.forEach(step => {
    step.onclick = () => selectStep(step);
    step.onkeydown = event => move(event, steps);
  });

  // The anchors are also used in the README, the journal and shared bookmarks.
  const tabs = Array.from(document.querySelectorAll('.studio-head [role=tab]'));
  const studio = byId('studio');
  function activate(tab) {
    for (const option of tabs) {
      option.setAttribute('aria-selected', String(option === tab));
      option.tabIndex = option === tab ? 0 : -1;
      byId(option.getAttribute('aria-controls')).hidden = option !== tab;
    }
    document.querySelector('.export').hidden = ['#covers','#ai'].includes(tab.hash);
  }
  function route() {
    const tab = tabs.find(t => t.hash === location.hash);
    if (tab) {
      activate(tab);
      studio.scrollIntoView({behavior:'instant'});
    }
    const target = byId(location.hash.slice(1));
    if (target?.tagName === 'DETAILS') target.open = true;
  }
  for (const tab of tabs) {
    tab.onclick = e => {
      e.preventDefault();
      activate(tab);
      if (location.protocol !== 'file:') history.replaceState(null, '', tab.hash);
      else if (tab.hash !== location.hash) location.hash = tab.hash;
    };
    tab.onkeydown = e => {
      if (e.key === ' ') {e.preventDefault();tab.click();}
      else move(e,tabs);
    };
  }
  document.addEventListener('click',e=>{
    const link = e.target.closest('a[href^="#"]');
    if (!link || tabs.includes(link) || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const tab = tabs.find(t => t.hash === link.hash);
    if (tab) activate(tab);
    const target = byId(link.hash.slice(1));
    if (target?.tagName === 'DETAILS') target.open = true;
  });
  window.addEventListener('hashchange',route);
  window.addEventListener('DOMContentLoaded',route);

  // A local typography example. Only text stays editable while comparing.
  function compare(state) {
    const original = state === 'original';
    byId('mode').textContent = {original:'原稿', preview:'试排中', applied:'已采用'}[state];
    byId('line').classList.toggle('styled', !original);
    byId('showTrial').hidden = !original;
    byId('adopt').hidden = state !== 'preview';
    byId('revert').hidden = original;
    byId({original:'showTrial',preview:'adopt',applied:'revert'}[state]).focus({preventScroll:true});
  }
  byId('showTrial').onclick = () => compare('preview');
  byId('revert').onclick = () => compare('original');
  byId('adopt').onclick = () => compare('applied');
  byId('line').oninput = event => {
    byId('showTrial').disabled = !event.currentTarget.textContent.trim();
  };
  const detail = byId('detail');
  const large = byId('enlarged');
  document.querySelectorAll('[data-zoom]').forEach(trigger => {
    trigger.onclick = () => {
      const preview = trigger.querySelector('img');
      large.src = preview.src;
      large.alt = preview.alt;
      detail.showModal();
      detail.scrollLeft = (detail.scrollWidth-detail.clientWidth)/2;
    };
  });
  detail.onclick = () => detail.close();
})();
