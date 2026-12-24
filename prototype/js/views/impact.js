/* Layered map: SAP change -> your affected objects -> everything that depends on them. */
(function () {
  var esc = M.esc;
  var W = 204, H = 48, GX = 44, GY = 14;

  function build(key) {
    var list = M.findings().filter(function (x) { return x.change === key && x.disposition !== 'none'; });
    var nodes = {}, edges = [];
    list.forEach(function (x) {
      nodes[x.object] = { name: x.object, type: x.obj.type, depth: 1, hit: true };
    });
    Object.keys(nodes).forEach(function (root) {
      M.dependents(root).forEach(function (d) {
        var n = d.obj.name;
        if (!nodes[n]) nodes[n] = { name: n, type: d.obj.type, depth: d.depth + 1, hit: false };
        });
    });
    var names = Object.keys(nodes);
    var parents = function (n) { return (M.object(n).uses || []).filter(function (u) { return nodes[u]; }); };
    names.forEach(function (n) { nodes[n].depth = 1; });
    /* Longest chain from the change; the pass limit stops a circular reference from looping. */
    for (var pass = 0; pass < names.length; pass++) {
      names.forEach(function (n) {
        parents(n).forEach(function (u) { nodes[n].depth = Math.max(nodes[n].depth, Math.min(nodes[u].depth + 1, names.length)); });
      });
    }
    names.forEach(function (n) {
      if (!parents(n).length) edges.push(['__root', n]);
      parents(n).forEach(function (u) { edges.push([u, n]); });
    });
    return { nodes: nodes, edges: edges };
  }

  function svg(key, g) {
    var cols = [['__root']];
    Object.keys(g.nodes).forEach(function (n) { var d = g.nodes[n].depth; (cols[d] = cols[d] || []).push(n); });
    cols = cols.filter(Boolean);
    var colOf = {};
    cols.forEach(function (c, i) { c.forEach(function (n) { colOf[n] = i; }); });
    /* A connector that skips columns gets an empty lane in each, so it never runs behind a box. */
    var lanes = g.edges.map(function (e, k) {
      var ids = [];
      for (var i = colOf[e[0]] + 1; i < colOf[e[1]]; i++) { ids.push('__lane' + k + '_' + i); cols[i].push(ids[ids.length - 1]); }
      return ids;
    });
    var size = function (n) { return n.indexOf('__lane') === 0 ? 4 : H; };
    var tall = function (c) { return c.reduce(function (t, n) { return t + size(n) + GY; }, -GY); };
    var height = Math.max.apply(null, cols.map(tall)) + GY * 2;
    var width = cols.length * (W + GX) - GX + 4;
    var pos = {};
    cols.forEach(function (c, i) {
      var y = (height - tall(c)) / 2;
      c.forEach(function (n) { pos[n] = { x: i * (W + GX) + 2, y: y, col: i }; y += size(n) + GY; });
    });
    var curve = function (x1, y1, x2, y2) {
      var mid = x1 === x2 ? x1 + 40 : (x1 + x2) / 2;
      return ' C' + mid + ' ' + y1 + ' ' + mid + ' ' + y2 + ' ' + x2 + ' ' + y2;
    };
    var lines = g.edges.map(function (e, k) {
      var a = pos[e[0]], b = pos[e[1]];
      if (!a || !b) return '';
      var x = a.x + W, y = a.y + H / 2, d = 'M' + x + ' ' + y;
      lanes[k].forEach(function (id) {
        var l = pos[id];
        d += curve(x, y, l.x, l.y + 2) + ' H' + (l.x + W);
        x = l.x + W; y = l.y + 2;
      });
      d += curve(x, y, a.col === b.col ? b.x + W : b.x, b.y + H / 2);
      return '<path marker-end="url(#arrow)" data-a="' + esc(e[0]) + '" data-b="' + esc(e[1]) + '" d="' + d + '"/>';
    }).join('');
    var clip = function (s, n) { return s.length > n ? s.slice(0, n - 1) + '…' : s; };
    var boxes = Object.keys(pos).filter(function (n) { return n.indexOf('__lane') !== 0; }).map(function (n) {
      var p = pos[n], root = n === '__root', node = g.nodes[n];
      var title = root ? M.STD_TABLES.filter(function (t) { return t.change === key; }).map(function (t) { return t.name; }).join(', ') || 'HANA database' : n;
      var sub = root ? 'SAP change' : node.type.replace('User exit (modified SAP)', 'Modified SAP exit') + (node.hit ? ' · needs work' : ' · indirectly affected');
      return '<g class="node ' + (root ? 'root' : node.hit ? 'hit' : '') + '" data-n="' + esc(n) + '" tabindex="' + (root ? -1 : 0) + '" transform="translate(' + p.x + ',' + p.y + ')">' +
        '<title>' + esc(root ? M.CHANGES[key].name : n + ': ' + sub) + '</title><rect width="' + W + '" height="' + H + '" rx="8"/>' +
        '<text x="12" y="20">' + esc(clip(title, 26)) + '</text><text class="sub" x="12" y="37">' + esc(clip(sub, 36)) + '</text></g>';
    }).join('');
    var extra = 4;
    return '<svg class="graph" style="max-width:' + (width + extra) + 'px" viewBox="0 0 ' + (width + extra) + ' ' + height + '" role="group" aria-label="Impact map"><defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8z"/></marker></defs>' + lines + boxes + '</svg>';
  }

  M.views.impact = function (key) {
    var withFindings = Object.keys(M.CHANGES).filter(function (k) {
      return M.findings().some(function (x) { return x.change === k && x.disposition !== 'none'; });
    });
    if (!withFindings.length) return { html: M.pageHead('Impact map') + M.empty('Nothing to map', 'No SAP change affects the objects in scope.') };
    if (withFindings.indexOf(key) < 0) key = withFindings[0];
    var g = build(key), names = Object.keys(g.nodes);
    var hit = names.filter(function (n) { return g.nodes[n].hit; }).length;
    return {
      html: M.pageHead('Impact map', 'Follow one SAP change through your landscape. Select a box to open it.') +
        '<div class="chips">' + withFindings.map(function (k) { return '<a class="chip' + (k === key ? ' on' : '') + '" href="#/impact/' + k + '">' + esc(M.CHANGES[k].name) + '</a>'; }).join('') + '</div>' +
        '<section class="card"><p>' + esc(M.CHANGES[key].summary) + '</p><p><strong>' + hit + '</strong> object' + (hit === 1 ? '' : 's') + ' need work · <strong>' + (names.length - hit) + '</strong> more affected indirectly</p>' +
        '<div class="graph-wrap">' + svg(key, g) + '</div><p class="legend"><span class="key root"></span>SAP change<span class="key hit"></span>Needs work<span class="key"></span>Indirectly affected<span class="key-note">Arrows point to what depends on it.</span></p></section>',
      mount: function (root) {
        var open = function (el) { if (el.dataset.n !== '__root') M.go(M.link.object(el.dataset.n)); };
        M.on(root, 'click', '.node', open);
        M.on(root, 'keydown', '.node', function (el, e) { if (e.key === 'Enter') open(el); });
        M.on(root, 'mouseenter', '.node', function (el) {
          M.$$('path', root).forEach(function (p) { p.classList.toggle('lit', p.dataset.a === el.dataset.n || p.dataset.b === el.dataset.n); });
        });
        M.on(root, 'mouseleave', '.node', function () { M.$$('path', root).forEach(function (p) { p.classList.remove('lit'); }); });
      }
    };
  };
})();
