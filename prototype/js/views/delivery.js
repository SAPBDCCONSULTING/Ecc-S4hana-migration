/* Validation queue and the client report. */
(function () {
  var esc = M.esc;

  M.views.validation = function () {
    var list = M.findings();
    var by = function (s) { return list.filter(function (x) { return x.status === s; }); };
    var queue = by('accepted'), failed = by('failed'), passed = by('validated');
    var rows = function (items, extra) {
      return M.table(['Finding', 'Object', 'Result'], items.map(function (x) {
        return '<tr><td><a href="' + M.link.finding(x.id) + '"><strong>' + x.id + '</strong> ' + esc(x.title) + '</a></td><td class="mono">' + esc(x.object) + '</td><td>' + extra(x) + '</td></tr>';
      }));
    };
    var summary = function (x) {
      var c = x.work.checks || [];
      var n = function (r) { return c.filter(function (i) { return i.result === r; }).length; };
      return M.statusBadge(x.status) + '<small>' + n('pass') + ' passed · ' + n('fail') + ' failed · ' + n('skip') + ' skipped</small>';
    };
    return {
      html: M.pageHead('Validation', 'Check accepted fixes. Syntax, unit test and comparison results are simulated in this prototype.',
        queue.length ? '<button class="btn primary" id="run">Run all (' + queue.length + ')</button>' : '') +
        (M.state.project.target === 'catalogue' ? '<div class="callout warn">No live S/4HANA system is connected, so output comparison is skipped. A passed result here is not proof of identical business output.</div>' : '') +
        '<section class="card"><h3>Waiting for validation</h3>' + (queue.length ? rows(queue, function (x) { return M.statusBadge(x.status); }) : M.empty('Queue is empty', 'Accept a suggestion on a finding and it appears here.', '<a class="btn" href="#/findings">Go to findings</a>')) + '</section>' +
        (failed.length ? '<section class="card"><h3>Failed</h3>' + rows(failed, summary) + '</section>' : '') +
        (passed.length ? '<section class="card"><h3>Passed</h3>' + rows(passed, summary) + '</section>' : ''),
      mount: function (root) {
        M.on(root, 'click', '#run', function () {
          var ok = 0, bad = 0;
          queue.forEach(function (x) { if (M.validate(M.finding(x.id))) ok++; else bad++; });
          M.toast(ok + ' passed, ' + bad + ' failed'); M.render();
        });
      }
    };
  };

  function csv() {
    var cell = function (v) {
      v = String(v == null ? '' : v);
      if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
      return '"' + v.replace(/"/g, '""') + '"';
    };
    var head = ['ID', 'Object', 'Type', 'Package', 'Title', 'Severity', 'Certainty', 'Action', 'Effort (h)', 'Owner', 'Status', 'Reason'];
    return [head].concat(M.findings().map(function (x) {
      return [x.id, x.object, x.obj.type, x.obj.pkg, x.title, M.SEVERITY[x.severity].label, x.certainty, M.DISPOSITION[x.disposition], x.effort, x.work.assignee, M.STATUS[x.status], x.work.reason];
    })).map(function (r) { return r.map(cell).join(','); }).join('\r\n');
  }

  M.views.report = function () {
    var s = M.stats(), p = M.state.project;
    var sevRows = ['critical', 'high', 'medium', 'low'].map(function (k) {
      var all = s.actionable.filter(function (x) { return x.severity === k; });
      var open = all.filter(function (x) { return !x.closed; });
      return '<tr><td>' + M.sev(k) + '</td><td class="num">' + all.length + '</td><td class="num">' + open.length + '</td><td class="num">' + open.reduce(function (n, x) { return n + x.effort; }, 0) + ' h</td></tr>';
    });
    var risks = s.open.filter(function (x) { return x.severity === 'critical'; });
    return {
      html: M.pageHead('Assessment report', 'A summary to share with the client.', '<button class="btn" id="csv">Export CSV</button><button class="btn primary" id="print">Print or save as PDF</button>') +
        '<article class="card report"><h2>' + esc(p.name) + '</h2><p class="muted">' + p.source + ' (' + M.SOURCES[p.source].release + ') to ' + p.release + ' · system conversion · ' + new Date().toLocaleDateString() + '</p>' +
        '<h3>Summary</h3><p>' + s.scanned + ' custom objects were analysed. ' + s.affected + ' are affected, with ' + s.actionable.length + ' findings needing action. ' + s.resolved + ' are resolved (' + s.pct + '%). The estimated remaining effort is ' + s.effortLeft + ' hours.</p>' +
        (!M.SOURCES[p.source].unicode ? '<p><strong>Blocker:</strong> the source system is not Unicode.</p>' : '') +
        M.table(['Severity', 'Findings', 'Open', 'Effort left'], sevRows) +
        '<h3>Open critical items</h3>' + (risks.length ? '<ul>' + risks.map(function (x) { return '<li><strong>' + esc(x.object) + '</strong>: ' + esc(x.title) + '. ' + esc(x.impact) + '</li>'; }).join('') + '</ul>' : '<p>None.</p>') +
        '<h3>Limits of this assessment</h3><ul>' +
        (M.hasUsage() ? '' : '<li>No usage data: unused code could not be identified.</li>') +
        (p.target === 'catalogue' ? '<li>No live S/4HANA system: business output was not compared.</li>' : '') +
        '<li>Protected or dynamic code needs manual review.</li><li>Effort figures are estimates and exclude functional testing and data migration.</li><li>Prototype with invented data.</li></ul></article>',
      mount: function (root) {
        M.on(root, 'click', '#print', function () { window.print(); });
        M.on(root, 'click', '#csv', function () { M.download('findings.csv', '﻿' + csv(), 'text/csv;charset=utf-8'); M.toast('CSV exported'); });
      }
    };
  };
  M.csv = csv;
})();
