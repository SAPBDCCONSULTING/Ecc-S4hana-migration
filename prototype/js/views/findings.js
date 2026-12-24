/* Work queue: list or board, with filters and bulk assignment. */
(function () {
  var esc = M.esc;
  M.resetFilters = function () { M.filters = { q: '', severity: '', change: '', disposition: '', state: '' }; };
  M.resetFilters();
  var mode = 'list', selected = {};

  function matches(x) {
    var f = M.filters;
    if (f.severity && x.severity !== f.severity) return false;
    if (f.change && x.change !== f.change) return false;
    if (f.disposition && x.disposition !== f.disposition) return false;
    if (f.state === 'open' && x.closed) return false;
    if (f.state === 'closed' && !x.closed) return false;
    return !f.q || (x.id + ' ' + x.title + ' ' + x.object + ' ' + x.work.assignee).toLowerCase().indexOf(f.q.toLowerCase()) > -1;
  }
  function filtered() {
    return M.findings().filter(matches).sort(function (a, b) {
      return (a.closed - b.closed) || (b.score - a.score) || (M.SEVERITY[a.severity].order - M.SEVERITY[b.severity].order);
    });
  }

  function select(key, label, options) {
    return '<select data-f="' + key + '" aria-label="' + label + '"><option value="">' + label + ': all</option>' +
      options.map(function (o) { return '<option value="' + o[0] + '"' + (M.filters[key] === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
  }

  function listHtml(rows) {
    return M.table(['<input type="checkbox" id="all" aria-label="Select all shown">', 'Severity', 'Finding', 'Certainty', 'Action', 'Effort', 'Owner', 'Status'], rows.map(function (x) {
      return '<tr class="clickable" data-id="' + x.id + '"><td><input type="checkbox" class="pick" value="' + x.id + '"' + (selected[x.id] ? ' checked' : '') + ' aria-label="Select ' + x.id + '"></td><td>' + M.sev(x.severity) + '</td>' +
        '<td><a href="' + M.link.finding(x.id) + '"><strong>' + esc(x.title) + '</strong></a><small>' + x.id + ' · ' + esc(x.object) + ' · ' + esc(x.obj.type) + '</small></td>' +
        '<td>' + M.certainty(x.certainty) + '</td><td>' + M.DISPOSITION[x.disposition] + '</td><td class="num">' + x.effort + ' h</td>' +
        '<td>' + (x.work.assignee ? esc(x.work.assignee) : '<span class="muted">Unassigned</span>') + '</td><td>' + M.statusBadge(x.status) + '</td></tr>';
    }));
  }

  function boardHtml(rows) {
    var cols = [['To do', ['open', 'failed']], ['In progress', ['investigating', 'accepted']], ['Done', ['validated', 'manual', 'retired', 'dismissed']]];
    return '<div class="board">' + cols.map(function (c) {
      var items = rows.filter(function (x) { return c[1].indexOf(x.status) > -1; });
      return '<section><h3>' + c[0] + ' <span class="count">' + items.length + '</span></h3>' + (items.map(function (x) {
        return '<a class="card ticket" href="' + M.link.finding(x.id) + '">' + M.sev(x.severity) + '<strong>' + esc(x.title) + '</strong><small>' + esc(x.object) + '</small><div>' + M.statusBadge(x.status) + '<span class="muted small">' + esc(x.work.assignee || 'Unassigned') + '</span></div></a>';
      }).join('') || '<p class="muted small">Nothing here.</p>') + '</section>';
    }).join('') + '</div><p class="muted small">Findings that need no action are not shown on the board.</p>';
  }

  M.views.findings = function () {
    var html = M.pageHead('Findings', 'Ranked by severity, dependencies and usage.',
      '<div class="seg"><button data-mode="list" class="' + (mode === 'list' ? 'on' : '') + '">List</button><button data-mode="board" class="' + (mode === 'board' ? 'on' : '') + '">Board</button></div>') +
      '<div class="filters"><input type="search" id="q" placeholder="Search ID, object, title or owner" value="' + esc(M.filters.q) + '">' +
      select('severity', 'Severity', Object.keys(M.SEVERITY).map(function (k) { return [k, M.SEVERITY[k].label]; })) +
      select('change', 'SAP change', Object.keys(M.CHANGES).map(function (k) { return [k, M.CHANGES[k].name]; })) +
      select('disposition', 'Action', Object.keys(M.DISPOSITION).map(function (k) { return [k, M.DISPOSITION[k]]; })) +
      select('state', 'State', [['open', 'Open'], ['closed', 'Closed']]) +
      '<button class="btn" id="clear">Clear</button></div><div class="bulk" id="bulk"></div><div id="results"></div>';

    return {
      html: html,
      mount: function (root) {
        function paint() {
          var rows = filtered(), out = M.$('#results', root);
          var shown = {};
          rows.forEach(function (x) { shown[x.id] = true; });
          Object.keys(selected).forEach(function (id) { if (!shown[id]) delete selected[id]; });
          if (!rows.length) { out.innerHTML = M.empty('No findings match', 'Change or clear the filters.'); bulk(); return; }
          out.innerHTML = mode === 'board' ? boardHtml(rows) : listHtml(rows);
          M.on(out, 'click', 'tr.clickable', function (tr, e) { if (!e.target.closest('input, a')) M.go(M.link.finding(tr.dataset.id)); });
          M.on(out, 'change', '.pick', function (el) { if (el.checked) selected[el.value] = true; else delete selected[el.value]; bulk(); });
          M.on(out, 'change', '#all', function (el) {
            M.$$('.pick', out).forEach(function (c) { c.checked = el.checked; if (el.checked) selected[c.value] = true; else delete selected[c.value]; });
            bulk();
          });
          bulk();
        }
        function bulk() {
          var ids = Object.keys(selected), bar = M.$('#bulk', root);
          if (!ids.length || mode === 'board') { bar.innerHTML = ''; return; }
          bar.innerHTML = '<strong>' + ids.length + ' selected</strong><select id="who"><option value="">Assign to…</option>' + M.TEAM.map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select>';
          M.$('#who', bar).onchange = function () {
            var who = this.value;
            if (!who) return;
            var done = 0, skipped = 0;
            ids.forEach(function (id) {
              var x = M.finding(id);
              if (x.closed) { skipped++; return; }
              M.update(id, { assignee: who }, 'Assigned to ' + who); done++;
            });
            selected = {};
            M.toast(done + ' assigned to ' + who + (skipped ? ', ' + skipped + ' closed skipped' : ''));
            paint();
          };
        }
        M.on(root, 'input', '#q', function (el) { M.filters.q = el.value; paint(); });
        M.on(root, 'change', 'select[data-f]', function (el) { M.filters[el.dataset.f] = el.value; paint(); });
        M.on(root, 'click', '#clear', function () { M.resetFilters(); M.render(); });
        M.on(root, 'click', '[data-mode]', function (el) { mode = el.dataset.mode; selected = {}; M.render(); });
        paint();
      }
    };
  };
})();
