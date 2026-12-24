/* Small HTML helpers shared by all views. */
(function () {
  M.views = {};

  M.esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var esc = M.esc;

  M.$ = function (sel, root) { return (root || document).querySelector(sel); };
  M.$$ = function (sel, root) { return Array.from((root || document).querySelectorAll(sel)); };
  M.on = function (root, event, sel, fn) {
    M.$$(sel, root).forEach(function (el) { el.addEventListener(event, function (e) { fn(el, e); }); });
  };
  M.go = function (hash) { if (location.hash === hash) M.render(); else location.hash = hash; };
  M.link = {
    finding: function (id) { return '#/finding/' + encodeURIComponent(id); },
    object: function (name) { return '#/object/' + encodeURIComponent(name); }
  };

  M.badge = function (text, tone) { return '<span class="badge ' + (tone || '') + '">' + esc(text) + '</span>'; };
  M.sev = function (s) { return '<span class="sev sev-' + s + '"><i></i>' + M.SEVERITY[s].label + '</span>'; };
  M.statusBadge = function (s) {
    var tone = { validated: 'good', manual: 'good', retired: 'good', accepted: 'info', failed: 'bad', investigating: 'warn' }[s];
    return M.badge(M.STATUS[s], tone);
  };
  M.certainty = function (c) {
    return M.badge({ confirmed: 'Confirmed', potential: 'Potential', noaction: 'No action' }[c], c === 'confirmed' ? 'solid' : 'outline');
  };

  M.pageHead = function (title, sub, actions) {
    return '<header class="page-head"><div><h1>' + esc(title) + '</h1>' + (sub ? '<p>' + esc(sub) + '</p>' : '') +
      '</div><div class="actions">' + (actions || '') + '</div></header>';
  };
  M.empty = function (title, text, action) {
    return '<div class="empty"><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' + (action || '') + '</div>';
  };
  M.table = function (heads, rows) {
    return '<div class="table-wrap"><table><thead><tr>' + heads.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  };

  /* Horizontal bars, one hue, value written beside each bar. */
  M.bars = function (items) {
    var max = Math.max.apply(null, items.map(function (i) { return i.value; }).concat(1));
    return '<ul class="bars">' + items.map(function (i) {
      return '<li title="' + esc(i.tip || i.label + ': ' + i.value) + '"><a href="' + (i.href || '#/findings') + '" data-filter="' + esc(i.filter || '') + '">' +
        '<span class="bar-label">' + (i.labelHtml || esc(i.label)) + '</span>' +
        '<span class="bar-track"><span class="bar-fill ' + (i.tone || '') + '" style="width:' + (i.value / max * 100) + '%"></span></span>' +
        '<span class="bar-value">' + esc(i.text || i.value) + '</span></a></li>';
    }).join('') + '</ul>';
  };

  var toastTimer;
  M.toast = function (msg) {
    var t = M.$('#toast');
    t.textContent = msg; t.className = 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ''; }, 3200);
  };

  /* onOk returns a string to show an error and keep the dialog open. */
  M.modal = function (title, body, okLabel, onOk) {
    var d = M.$('#modal');
    d.innerHTML = '<h3>' + esc(title) + '</h3>' + body + '<p class="error" id="m-error"></p><div class="actions">' +
      '<button class="btn" id="m-cancel">Cancel</button><button class="btn primary" id="m-ok">' + esc(okLabel) + '</button></div>';
    M.$('#m-cancel', d).onclick = function () { d.close(); };
    M.$('#m-ok', d).onclick = function () {
      var err = onOk(d);
      if (err) M.$('#m-error', d).textContent = err; else d.close();
    };
    d.showModal();
  };

  /* Line diff (longest common subsequence), shown side by side. */
  M.diff = function (a, b, leftTitle, rightTitle) {
    var x = a.split('\n'), y = b.split('\n'), n = x.length, m = y.length;
    var L = Array.from({ length: n + 1 }, function () { return new Array(m + 1).fill(0); });
    var i, j;
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--)
      L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    var left = [], right = []; i = 0; j = 0;
    var line = function (t, cls) { return '<span class="line ' + cls + '">' + (esc(t) || ' ') + '</span>'; };
    while (i < n || j < m) {
      if (i < n && j < m && x[i] === y[j]) { left.push(line(x[i++], '')); right.push(line(y[j++], '')); }
      else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) left.push(line(x[i++], 'del'));
      else right.push(line(y[j++], 'add'));
    }
    return '<div class="diff"><figure><figcaption>' + esc(leftTitle) + '</figcaption><pre>' + left.join('') + '</pre></figure>' +
      '<figure><figcaption>' + esc(rightTitle) + '</figcaption><pre>' + right.join('') + '</pre></figure></div>';
  };

  M.download = function (name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  };
})();
