// <!-- Lucian UX/UI Prompt #431 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#431 -->
// React mounts this isolated control into an empty host and disposes listeners with its descendants.
export default function mount(root,selected,change) {
  root.innerHTML="<div class=\"u431-c\">\n    <div class=\"u431-hd\"><b aria-live=\"polite\"></b><button type=\"button\" class=\"u431-nav\" aria-label=\"上个月\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"m14.5 6-6 6 6 6\"/></svg></button><button type=\"button\" class=\"u431-nav\" aria-label=\"下个月\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"m9.5 6 6 6-6 6\"/></svg></button></div>\n    <div class=\"u431-wk\" aria-hidden=\"true\"></div>\n    <div class=\"u431-gw\"><i class=\"u431-sel\" aria-hidden=\"true\"></i><div class=\"u431-g\" role=\"grid\" aria-label=\"选择到期日\"></div></div>\n  </div>\n  <p class=\"u431-live\" role=\"status\"></p>"
var q = function (s) { return root.querySelector(s); };
  var hdT = q('.u431-hd b'), navs = root.querySelectorAll('.u431-nav'), wk = q('.u431-wk'), grid = q('.u431-g'), selEl = q('.u431-sel'), live = q('.u431-live');
  var rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var T={head:'{y} 年 {M}',aria:'{y}年{M}{d}日 星期{W}',today:'，今天'}, MON=Array.from({length:12},(_,i)=>(i+1)+'月'),WD=Array.from('日一二三四五六'),WDF=WD;
  var now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var first = new Date(today.getFullYear(), today.getMonth(), 1), last = new Date(9999,11,31);
  var sel = new Date(selected+'T00:00:00'), view = new Date(Math.max(first, new Date(sel.getFullYear(), sel.getMonth(), 1)));
  wk.innerHTML = WD.map(function (w) { return '<span>' + w + '</span>'; }).join('');
  function key(d) { return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate(); }
  function fill(t, d) { return t.replace('{y}', d.getFullYear()).replace('{M}', MON[d.getMonth()]).replace('{d}', d.getDate()).replace('{W}', WDF[d.getDay()]); }
  function btn(day) { return grid.querySelector('[data-day="' + day + '"]'); }
  function inView(d) { return !!d && d.getFullYear() === view.getFullYear() && d.getMonth() === view.getMonth(); }
  function moveSel(jump) {
    var b = inView(sel) ? btn(sel.getDate()) : null;
    selEl.classList.toggle('is-jump', !!jump);
    if (b) { selEl.style.setProperty('--sx', b.offsetLeft + 'px'); selEl.style.setProperty('--sy', b.offsetTop + 'px'); }
    selEl.style.setProperty('--ss', b ? 1 : 0);
    if (jump) { void selEl.offsetWidth; selEl.classList.remove('is-jump'); }
  }
  function render(dir) {
    var y = view.getFullYear(), m = view.getMonth(), off = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate(), html = '';
    for (var i = 0; i < 42; i++) {
      var day = i - off + 1;
      if (day < 1 || day > n) { html += '<span role="gridcell"></span>'; continue; }
      var d = new Date(y, m, day), isT = key(d) === key(today), ok = key(d) >= key(today) && key(d) <= key(last), isS = !!sel && key(d) === key(sel);
      html += '<button type="button" role="gridcell" class="u431-d" data-day="' + day + '" tabindex="-1" aria-selected="' + isS + '"' + (isT ? ' aria-current="date"' : '') + ' aria-label="' + fill(T.aria, d) + (isT ? T.today : '') + '"' + (ok ? '' : ' disabled') + '>' + day + '</button>';
    }
    grid.innerHTML = html;
    var focusDay = inView(sel) ? sel.getDate() : (inView(today) ? today.getDate() : 1), fb = btn(focusDay);
    if (fb && !fb.disabled) fb.tabIndex = 0; else { var en = grid.querySelector('.u431-d:not(:disabled)'); if (en) en.tabIndex = 0; }
    hdT.textContent = fill(T.head, view);
    navs[0].disabled = key(view) <= key(first);
    navs[1].disabled = view.getFullYear() * 12 + m >= last.getFullYear() * 12 + last.getMonth();
    grid.classList.remove('is-l', 'is-r');
    if (dir && !rm) { void grid.offsetWidth; grid.classList.add(dir > 0 ? 'is-l' : 'is-r'); }
    moveSel(true);
  }
  function pick(d, focus) {
    var prev = sel;
    sel = d;
    Array.prototype.forEach.call(grid.querySelectorAll('.u431-d'), function (b) { var on = +b.dataset.day === d.getDate(); b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; });
    moveSel(!inView(prev));
    if (!rm) { selEl.animate([{ borderRadius: '50%', filter: 'brightness(1.15)' }, { borderRadius: '50%', filter: 'none' }], { duration: 400 }); }
    live.textContent = fill(T.aria, d); change([d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'));
    if (focus) btn(d.getDate()).focus({ preventScroll: true });
  }
  function shift(n) {
    var nv = new Date(view.getFullYear(), view.getMonth() + n, 1);
    if (key(nv) < key(first) || key(nv) > key(last)) return false;
    view = nv; render(n); return true;
  }
  navs[0].addEventListener('click', function () { shift(-1); });
  navs[1].addEventListener('click', function () { shift(1); });
  grid.addEventListener('click', function (e) { var b = e.target.closest('.u431-d'); if (b && !b.disabled) pick(new Date(view.getFullYear(), view.getMonth(), +b.dataset.day), false); });
  grid.addEventListener('keydown', function (e) {
    var b = e.target.closest('.u431-d');
    if (!b) return;
    var cur = new Date(view.getFullYear(), view.getMonth(), +b.dataset.day), nd = null;
    var mv = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[e.key];
    if (mv) nd = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + mv);
    else if (e.key === 'PageDown' || e.key === 'PageUp') nd = new Date(cur.getFullYear(), cur.getMonth() + (e.key === 'PageDown' ? 1 : -1), Math.min(cur.getDate(), 28));
    else return;
    e.preventDefault(); e.stopPropagation();
    if (key(nd) < key(today)) nd = new Date(today);
    if (key(nd) > key(last)) nd = new Date(last);
    var dir = (nd.getFullYear() * 12 + nd.getMonth()) - (view.getFullYear() * 12 + view.getMonth());
    if (dir) { view = new Date(nd.getFullYear(), nd.getMonth(), 1); render(dir); }
    pick(nd, true);
  });
  render(0);

  return ()=>root.replaceChildren()
}
