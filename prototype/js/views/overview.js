(function () {
  var esc = M.esc;

  M.rankReason = function (x) {
    var parts = [M.SEVERITY[x.severity].label + ' severity'];
    if (x.dependents) parts.push(x.dependents + ' dependent object' + (x.dependents > 1 ? 's' : ''));
    if (x.usagePts >= 10) parts.push('heavily used');
    return parts.join(' · ');
  };

  M.views.overview = function () {
    var s = M.stats(), p = M.state.project;
    var tile = function (value, label, sub, tone) {
      return '<div class="card tile ' + (tone || '') + '"><span>' + label + '</span><strong>' + value + '</strong><small>' + sub + '</small></div>';
    };
    var sev = ['critical', 'high', 'medium', 'low'].map(function (k) {
      var n = s.open.filter(function (x) { return x.severity === k; }).length;
      return { label: M.SEVERITY[k].label, labelHtml: M.sev(k), value: n, tone: 'sev-' + k, filter: 'severity:' + k };
    });
    var byChange = Object.keys(M.CHANGES).map(function (k) {
      var items = s.open.filter(function (x) { return x.change === k; });
      var h = items.reduce(function (n, x) { return n + x.effort; }, 0);
      return { label: M.CHANGES[k].name, value: h, text: h + ' h', href: '#/impact/' + k,
        tip: M.CHANGES[k].name + ': ' + items.length + ' open findings, ' + h + ' hours' };
    }).filter(function (i) { return i.value; }).sort(function (a, b) { return b.value - a.value; });
    var split = ['fix', 'retire', 'manual', 'none'].map(function (k) {
      var n = s.list.filter(function (x) { return x.disposition === k; }).length;
      return { label: M.DISPOSITION[k], value: n, filter: 'disposition:' + k };
    });
    var top = s.open.filter(function (x) { return x.score > 0; }).sort(function (a, b) { return b.score - a.score; }).slice(0, 5);

    var html = M.pageHead(p.name, p.source + ' (' + M.SOURCES[p.source].release + ') to ' + p.release + ' · ' + (p.target === 'live' ? 'compared with live sandbox' : 'compared with change catalogue'),
      '<a class="btn" href="#/report">View report</a>');
    if (!M.SOURCES[p.source].unicode) html += '<div class="callout bad"><strong>Conversion blocker:</strong> ' + p.source + ' is not Unicode. Fix this before the conversion can start.</div>';
    if (!s.list.length) return { html: html + M.empty('Nothing to report', 'No findings in the selected scope. Start a new assessment with a wider scope.', '<a class="btn primary" href="#/">Back to start</a>') };

    html += '<div class="grid four">' +
      tile(s.open.length, 'Findings to resolve', s.critical + ' critical', s.critical ? 'alert' : '') +
      tile(s.effortLeft + ' h', 'Estimated effort left', 'of ' + s.effortAll + ' h in total') +
      tile(s.affected + ' of ' + s.scanned, 'Custom objects affected', (s.scanned - s.affected) + ' need no work') +
      tile(s.pct + '%', 'Resolved', s.resolved + ' of ' + s.actionable.length + ' findings', '') +
      '</div>';

    if (s.retire.length) html += '<div class="callout info"><strong>Do not fix what nobody uses.</strong> ' + s.retire.length + ' affected program never ran in 13 months. Retiring it saves about ' + s.retireSaved + ' hours. <a href="#/findings" data-filter="disposition:retire">Review</a></div>';
    else if (!M.hasUsage()) html += '<div class="callout warn"><strong>Usage is unknown.</strong> This system has no usage data, so unused code cannot be identified and effort may be overstated.</div>';

    html += '<div class="grid main-side"><section class="card"><h3>Fix these first</h3>' +
      (top.length ? '<ol class="priority">' + top.map(function (x) {
        return '<li><a href="' + M.link.finding(x.id) + '">' + M.sev(x.severity) + '<span><strong>' + esc(x.title) + '</strong><small>' + esc(x.object) + ' · ' + esc(M.rankReason(x)) + '</small></span><em>' + x.effort + ' h</em></a></li>';
      }).join('') + '</ol>' : M.empty('All done', 'No open findings are left to prioritise.')) +
      '</section><section class="card"><h3>Open findings by severity</h3>' + M.bars(sev) + '<h3>What to do</h3>' + M.bars(split) + '</section></div>' +
      '<section class="card"><h3>Remaining effort by SAP change</h3><p class="muted small">Select a change to see its impact map.</p>' +
      (byChange.length ? M.bars(byChange) : '<p class="muted">No remaining effort.</p>') + '</section>';

    return {
      html: html,
      mount: function (root) {
        M.on(root, 'click', '[data-filter]', function (el) {
          if (!el.dataset.filter) return;
          var kv = el.dataset.filter.split(':');
          M.resetFilters(); M.filters[kv[0]] = kv[1];
        });
      }
    };
  };
})();
