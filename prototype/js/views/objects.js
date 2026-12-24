/* Data model (tables and fields), Code & CDS inventory, and the object page. */
(function () {
  var esc = M.esc;
  var dataTab = 'sap', codeQuery = '', codeKind = '';

  function findingCount(name) {
    var list = M.findings().filter(function (x) { return x.object === name && x.disposition !== 'none'; });
    var open = list.filter(function (x) { return !x.closed; }).length;
    return !list.length ? M.badge('Clean', 'good') : open ? M.badge(open + ' open', 'bad') : M.badge('Resolved', 'good');
  }

  M.views.data = function () {
    var custom = M.custom().filter(function (o) { return o.kind === 'table'; });
    var users = function (name) { return M.custom().filter(function (o) { return o.uses.indexOf(name) > -1; }); };
    var body;
    if (dataTab === 'sap') {
      var tables = M.STD_TABLES.filter(function (t) { return users(t.name).length; });
      var tone = { Removed: 'bad', Replaced: 'bad', Changed: 'warn', 'Compatibility view': 'info' };
      body = tables.length ? tables.map(function (t, i) {
        return '<details class="card"' + (i === 0 ? ' open' : '') + '><summary><span class="mono strong">' + t.name + '</span><span>' + t.desc + '</span>' + M.badge(t.status, tone[t.status]) +
          '<span class="muted small">used by ' + users(t.name).length + ' of your objects</span></summary><p>' + M.CHANGES[t.change].summary + '</p>' + M.fieldTable(t.name) +
          '<p class="small">Used by: ' + users(t.name).map(function (o) { return '<a href="' + M.link.object(o.name) + '">' + esc(o.name) + '</a>'; }).join(', ') + ' · <a href="#/impact/' + t.change + '">Impact map</a></p></details>';
      }).join('') : M.empty('No changed SAP tables in scope', 'None of the objects in scope use a changed SAP table.');
    } else {
      body = custom.length ? M.table(['Table', 'Description', 'Package', 'Fields', 'State'], custom.map(function (o) {
        return '<tr><td><a class="mono strong" href="' + M.link.object(o.name) + '">' + o.name + '</a></td><td>' + o.desc + '</td><td>' + o.pkg + '</td><td>' + M.CUSTOM_FIELDS[o.name].length + '</td><td>' + findingCount(o.name) + '</td></tr>';
      })) : M.empty('No custom tables in scope', 'Database tables were not selected for this assessment.');
    }
    return {
      html: M.pageHead('Data model', 'Table and field differences between ECC and ' + M.state.project.release + '. Catalogue entries are illustrative.') +
        '<div class="seg tabs"><button data-tab="sap" class="' + (dataTab === 'sap' ? 'on' : '') + '">Changed SAP tables</button><button data-tab="z" class="' + (dataTab === 'z' ? 'on' : '') + '">Your custom tables (' + custom.length + ')</button></div>' + body,
      mount: function (root) { M.on(root, 'click', '[data-tab]', function (el) { dataTab = el.dataset.tab; M.render(); }); }
    };
  };

  M.views.code = function () {
    var all = M.custom().filter(function (o) { return o.kind === 'abap' || o.kind === 'cds'; });
    return {
      html: M.pageHead('Code & CDS', all.length + ' ABAP objects and CDS views in scope.') +
        '<div class="filters"><input type="search" id="q" placeholder="Search name or description" value="' + esc(codeQuery) + '">' +
        '<select id="kind" aria-label="Type"><option value="">Type: all</option><option value="abap"' + (codeKind === 'abap' ? ' selected' : '') + '>ABAP</option><option value="cds"' + (codeKind === 'cds' ? ' selected' : '') + '>CDS views</option></select></div><div id="results"></div>',
      mount: function (root) {
        function paint() {
          var q = codeQuery.toLowerCase();
          var rows = all.filter(function (o) { return (!codeKind || o.kind === codeKind) && (o.name + ' ' + o.desc).toLowerCase().indexOf(q) > -1; });
          M.$('#results', root).innerHTML = rows.length ? M.table(['Object', 'Type', 'Package', 'Usage', 'Uses', 'State'], rows.map(function (o) {
            return '<tr><td><a class="mono strong" href="' + M.link.object(o.name) + '">' + esc(o.name) + '</a><small>' + esc(o.desc) + '</small></td><td>' + o.type + '</td><td>' + o.pkg + '</td><td>' + M.usageText(o) + '</td><td class="mono small">' + (o.uses.join(', ') || '—') + '</td><td>' + findingCount(o.name) + '</td></tr>';
          })) : M.empty('No objects match', 'Change the search or type filter.');
        }
        M.on(root, 'input', '#q', function (el) { codeQuery = el.value; paint(); });
        M.on(root, 'change', '#kind', function (el) { codeKind = el.value; paint(); });
        paint();
      }
    };
  };

  M.views.object = function (name) {
    var o = M.object(name);
    var std = o && M.STD_TABLES.indexOf(o) > -1;
    if (!o || (!std && !M.inScope(o))) return { html: M.pageHead('Object not found') + M.empty('This object is not available', 'It may be outside the selected scope.', '<a class="btn primary" href="#/code">All objects</a>') };
    var list = M.findings().filter(function (x) { return x.object === name; });
    var deps = M.dependents(name);
    var linkList = function (items) {
      return items.length ? '<ul class="links">' + items.map(function (i) {
        return '<li><a href="' + M.link.object(i.name) + '">' + esc(i.name) + '</a><small>' + esc(i.sub) + '</small></li>';
      }).join('') + '</ul>' : '<p class="muted">None.</p>';
    };
    var uses = (o.uses || []).map(function (u) { var t = M.object(u); return { name: u, sub: t.type || 'SAP table · ' + t.status }; });
    return {
      html: '<nav class="crumbs"><a href="' + (std || o.kind === 'table' ? '#/data' : '#/code') + '">' + (std || o.kind === 'table' ? 'Data model' : 'Code & CDS') + '</a> / ' + esc(name) + '</nav>' +
        M.pageHead(name, o.desc + (std ? '' : ' · ' + o.type + ' · package ' + o.pkg + (o.kind === 'abap' ? ' · ' + M.usageText(o) : ''))) +
        '<div class="grid main-side"><div>' +
        (M.fieldTable(name) ? '<section class="card"><h3>Fields: ECC vs S/4HANA</h3>' + M.fieldTable(name) + '</section>' : '') +
        (std ? '' : '<section class="card"><h3>Findings (' + list.length + ')</h3>' + (list.length ? '<ul class="links">' + list.map(function (x) {
          return '<li class="row">' + M.sev(x.severity) + '<a href="' + M.link.finding(x.id) + '">' + esc(x.title) + '</a>' + M.statusBadge(x.status) + '</li>';
        }).join('') + '</ul>' : '<p class="muted">No compatibility issues were found for this object.</p>') + '</section>') +
        '</div><aside>' + (std ? '' : '<section class="card"><h3>Uses</h3>' + linkList(uses) + '</section>') +
        '<section class="card"><h3>Used by (' + deps.length + ')</h3>' + linkList(deps.map(function (d) { return { name: d.obj.name, sub: d.obj.type + (d.depth === 1 ? ' · direct' : ' · through ' + d.via) }; })) + '</section></aside></div>'
    };
  };
})();
