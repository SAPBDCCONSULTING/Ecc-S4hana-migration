/* Router and application shell. */
(function () {
  var NAV = [['overview', 'Overview'], ['findings', 'Findings'], ['data', 'Data model'], ['code', 'Code & CDS'], ['impact', 'Impact map'], ['validation', 'Validation'], ['report', 'Report']];
  var PARENT = { finding: 'findings', object: 'code' };
  var lastHash = null;

  function shell(route, arg, inner) {
    var p = M.state.project, s = M.stats(), active = PARENT[route] || route;
    if (route === 'object') { var o = M.object(arg); if (o && (o.kind === 'table' || M.STD_TABLES.indexOf(o) > -1)) active = 'data'; }
    return '<div class="shell"><aside class="sidebar"><a class="brand" href="#/"><span class="logo"></span>' + M.esc(M.APP_NAME) + '</a>' +
      '<nav>' + NAV.map(function (n) {
        return '<a href="#/' + n[0] + '" class="' + (active === n[0] ? 'active' : '') + '">' + n[1] + (n[0] === 'findings' && s.open.length ? '<span class="count">' + s.open.length + '</span>' : '') + '</a>';
      }).join('') + '</nav><div class="side-foot"><small>' + M.esc(p.source) + ' → ' + M.esc(p.release) + '</small>' +
      '<div class="meter" title="' + s.pct + '% resolved"><span style="width:' + s.pct + '%"></span></div><small>' + s.pct + '% resolved</small>' +
      '<button class="link" id="reset">Reset demo</button></div></aside>' +
      '<main><div class="demo-bar">Demo data · no SAP system is connected' + (M.storageOk ? '' : ' · browser storage is unavailable, progress is lost on reload') + '</div><div class="content">' + inner + '</div></main></div>';
  }

  M.render = function () {
    var parts = location.hash.replace(/^#\/?/, '').split('/');
    var route = parts[0] || 'home', arg = '';
    try { arg = decodeURIComponent(parts.slice(1).join('/')); } catch (e) { arg = ''; }
    M.stopScan();
    var moved = location.hash !== lastHash;
    if (moved) { M.stopEditing(); if (M.$('#modal').open) M.$('#modal').close(); }

    var bare = route === 'home' || route === 'setup';
    var app = M.$('#app');
    if (!bare && !M.state.project) { location.replace('#/'); return; }

    var view = Object.prototype.hasOwnProperty.call(M.views, route)
      ? M.views[route](arg)
      : { html: M.pageHead('Page not found') + M.empty('There is nothing at this address', 'Use the menu to continue.', '<a class="btn primary" href="#/">Go to start</a>') };
    if (!view) return;
    var scroll = window.scrollY;
    app.innerHTML = bare || !M.state.project ? view.html : shell(route, arg, view.html);
    if (view.mount) view.mount(app);
    M.on(app, 'click', '#reset', function () {
      M.modal('Reset the demo?', '<p>This removes the project and all progress from this browser.</p>', 'Reset', function () {
        M.reset(); M.resetFilters(); M.newDraft(); M.go('#/');
      });
    });
    window.scrollTo(0, moved ? 0 : scroll);
    lastHash = location.hash;
  };

  window.addEventListener('hashchange', M.render);
  M.load();
  M.render();
})();
