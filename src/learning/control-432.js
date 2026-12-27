// <!-- Lucian UX/UI Prompt #432 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#432 -->
// React mounts this isolated control into an empty host and disposes listeners with its descendants.
export default function mount(root,receive) {
  root.innerHTML="<div class=\"u432-dz\" tabindex=\"0\" role=\"button\" aria-label=\"选择 PDF、DOCX 或图片\">\n    <div class=\"u432-idle\">\n      <span class=\"u432-ar\" aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"M12 16V5M7 9.5 12 4.5l5 5\"/><path d=\"M5 15v2.5A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5V15\"/></svg></span>\n      <b>拖放一份资料到这里</b><b aria-hidden=\"true\">松开以选择</b>\n      <small>或 <button type=\"button\" class=\"u432-br\" tabindex=\"-1\">选择文件</button> · 不超过 10 MB</small>\n    </div>\n    <div class=\"u432-up\" aria-hidden=\"true\">\n      <div class=\"u432-st\">\n        <svg class=\"u432-ring\" viewBox=\"0 0 100 100\"><circle class=\"tk\" cx=\"50\" cy=\"50\" r=\"46\"/><circle class=\"pg\" cx=\"50\" cy=\"50\" r=\"46\"/></svg>\n        <svg class=\"u432-doc\" viewBox=\"0 0 50 62\"><path class=\"pp\" d=\"M6 1h26l15 15v39a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6V7a6 6 0 0 1 6-6z\"/><path class=\"fd\" d=\"M32 1v10a5 5 0 0 0 5 5h10z\"/><rect class=\"ln\" x=\"9\" y=\"22\" width=\"24\" height=\"3\" rx=\"1.5\"/><rect class=\"ln\" x=\"9\" y=\"29\" width=\"30\" height=\"3\" rx=\"1.5\"/><rect class=\"tg\" x=\"-4\" y=\"40\" width=\"28\" height=\"14\" rx=\"3.5\"/><text x=\"10\" y=\"50\" text-anchor=\"middle\">PDF</text></svg>\n        <span class=\"u432-ok\"><svg viewBox=\"0 0 24 24\"><path d=\"m5 12.5 4.5 4.5L19 7.5\"/></svg></span>\n      </div>\n      <p class=\"u432-nm\"></p>\n    </div>\n    <input class=\"u432-file\" type=\"file\" accept=\".pdf,.docx,.png,.jpg,.jpeg,.webp\" tabindex=\"-1\" aria-hidden=\"true\">\n  </div>\n  <p class=\"u432-live\" role=\"status\"></p>"
var q = function (s) { return root.querySelector(s); };
  var dz = q('.u432-dz'), ring = q('.u432-ring .pg'), nm = q('.u432-nm'), tag = q('.u432-doc .tg'), tagT = q('.u432-doc text'), file = q('.u432-file'), live = q('.u432-live');
  var rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var T = { ok: '已选择，仅在本地读取', big: '超过 10 MB' };
  var COL = { pdf: '#E5484D', png: '#8E4EC6', jpg: '#0090FF', jpeg: '#0090FF', doc: '#2B63D9', docx: '#2B63D9', zip: '#C27A12' };
  var busy = false, raf = 0, timers = [];
  function later(fn, ms) { timers.push(setTimeout(function () { if (root.isConnected) fn(); }, ms)); }
  function size(b) { return b < 1048576 ? Math.max(1, Math.round(b / 1024)) + 'KB' : (b / 1048576).toFixed(1) + 'MB'; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function upload(f) {
    if (busy || !f) return;
    if(!receive(f))return; busy = true;
    var ext = (/\.([a-z0-9]+)$/i.exec(f.name) || [, 'file'])[1].toLowerCase();
    tag.style.setProperty('--c', COL[ext] || '#6B7280');
    tagT.textContent = ext.slice(0, 4).toUpperCase();
    root.classList.remove('is-done', 'is-out', 'is-err', 'is-drag');
    root.classList.add('is-up');
    ring.style.strokeDashoffset = 289;
    var tooBig = f.size > 10485760;
    nm.innerHTML = esc(f.name) + ' <small>· 0%</small>';
    var t0 = performance.now() + (rm ? 0 : 450), dur = rm ? 300 : 1500;
    cancelAnimationFrame(raf);
    (function step(now) {
      if (!root.isConnected) return;
      var k = Math.max(0, Math.min(1, (now - t0) / dur)), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      if (tooBig) e = Math.min(e, .18);
      ring.style.strokeDashoffset = (289 * (1 - e)).toFixed(1);
      nm.querySelector('small').textContent = '· ' + Math.round(e * 100) + '%';
      if (k < 1) { raf = requestAnimationFrame(step); return; }
      if (tooBig) { root.classList.add('is-err'); nm.querySelector('small').textContent = '· ' + T.big; live.textContent = T.big; }
      else { root.classList.add('is-done'); nm.querySelector('small').textContent = '· ' + size(f.size); live.textContent = f.name + ' ' + T.ok; }
      later(function () {
        root.classList.add('is-out');
        later(function () { root.classList.remove('is-up', 'is-done', 'is-out', 'is-err'); busy = false; }, 350);
      }, rm ? 900 : 1700);
    })(performance.now());
  }
  dz.addEventListener('click', function (e) { if (!busy && e.target !== file) file.click(); });
  dz.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && !busy) { e.preventDefault(); file.click(); } });
  file.addEventListener('change', function () { upload(file.files[0]); file.value = ''; });
  var depth = 0;
  dz.addEventListener('dragenter', function (e) { e.preventDefault(); depth++; if (!busy) root.classList.add('is-drag'); });
  dz.addEventListener('dragover', function (e) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; });
  dz.addEventListener('dragleave', function () { depth = Math.max(0, depth - 1); if (!depth) root.classList.remove('is-drag'); });
  dz.addEventListener('drop', function (e) { e.preventDefault(); depth = 0; root.classList.remove('is-drag'); if (e.dataTransfer && e.dataTransfer.files.length) upload(e.dataTransfer.files[0]); });

  return ()=>{cancelAnimationFrame(raf);timers.forEach(clearTimeout);root.replaceChildren()}
}
