/* One finding: why, evidence, fix, impact, history. */
(function () {
  var esc = M.esc;
  var editing = null;

  M.fieldTable = function (name) {
    var std = M.STD_TABLES.find(function (t) { return t.name === name; });
    if (std) {
      var tag = { same: M.badge('Same'), changed: M.badge('Changed', 'warn'), moved: M.badge('Moved', 'info') };
      return M.table(['ECC field', 'ECC type', 'S/4HANA', 'S/4HANA type', 'Result'], std.fields.map(function (r) {
        return '<tr><td class="mono">' + std.name + '-' + r[0] + '</td><td>' + r[1] + '</td><td class="mono">' + r[2] + '</td><td>' + r[3] + '</td><td>' + tag[r[4]] + '</td></tr>';
      }));
    }
    var rows = M.CUSTOM_FIELDS[name];
    if (!rows) return '';
    return M.table(['Field', 'Data element', 'ECC type', 'Needed in S/4HANA', 'Result'], rows.map(function (r) {
      var auto = r[4] && r[4].indexOf('automatically') > -1;
      return '<tr><td class="mono">' + r[0] + '</td><td class="mono">' + r[2] + '</td><td>' + r[1] + '</td><td>' + (r[3] || r[1]) + (r[4] ? '<small>' + r[4] + '</small>' : '') + '</td><td>' +
        (!r[3] ? M.badge('Same') : auto ? M.badge('Auto-extends', 'good') : M.badge('Change needed', 'bad')) + '</td></tr>';
    }));
  };

  function actionBar(x) {
    var b = function (id, label, cls) { return '<button class="btn ' + (cls || '') + '" data-act="' + id + '">' + label + '</button>'; };
    if (x.disposition === 'none') return '<p class="muted">No action is needed for the conversion.</p>';
    if (x.closed) return b('reopen', 'Reopen');
    if (x.status === 'accepted') return b('validate', 'Run validation', 'primary') + b('edit', 'Edit code') + b('reopen', 'Undo accept');
    var out = '';
    if (x.disposition === 'fix') out += b('accept', x.status === 'failed' ? 'Use suggestion instead' : 'Accept suggestion', 'primary') + b('edit', 'Edit before accepting');
    if (x.disposition === 'retire') out += b('retire', 'Confirm retirement', 'primary') + b('edit', 'Keep and fix instead');
    if (x.disposition === 'manual') out += b('resolve', 'Record manual resolution', 'primary');
    if (x.status !== 'investigating') out += b('investigate', 'Mark as investigating');
    return out + b('dismiss', 'Dismiss');
  }

  M.views.finding = function (id) {
    var x = M.finding(id);
    if (!x) return { html: M.pageHead('Finding not found') + M.empty('This finding does not exist', 'It may be outside the selected scope.', '<a class="btn primary" href="#/findings">All findings</a>') };
    var w = x.work, change = x.change && M.CHANGES[x.change];
    var changed = M.STD_TABLES.filter(function (t) { return t.change === x.change; });
    var used = changed.filter(function (t) { return x.obj.uses.indexOf(t.name) > -1; });
    var std = used.length ? used : changed;
    var deps = M.dependents(x.object);

    var code = '';
    var mine = w.code !== null && w.code !== x.after;
    if (editing === x.id) {
      code = '<h3>Your version</h3><textarea id="editor" spellcheck="false" rows="12">' + esc(w.code !== null ? w.code : (x.after || x.before || '')) + '</textarea>' +
        '<div class="actions"><button class="btn primary" id="save">Save and accept</button><button class="btn" id="cancel-edit">Cancel</button></div>';
    } else if (!x.before) {
      code = x.disposition === 'none' ? '' : M.empty('No source code available', 'This object could not be read, so no code is shown or suggested.');
    } else if (w.code !== null && w.code !== '') {
      code = M.diff(x.before, w.code, 'Current code', mine ? 'Your accepted version' : 'Accepted suggestion');
    } else if (x.after) {
      code = M.diff(x.before, x.after, 'Current code', 'Suggested code');
    } else {
      code = '<div class="diff one"><figure><figcaption>Current code</figcaption><pre>' + esc(x.before) + '</pre></figure></div><p class="muted">No automatic suggestion for this case.</p>';
    }

    var checks = w.checks && (w.status === 'validated' || w.status === 'failed') ? '<section class="card"><h3>Last validation</h3><ul class="checks">' + w.checks.map(function (c) {
      return '<li>' + M.badge({ pass: 'Passed', fail: 'Failed', skip: 'Skipped' }[c.result], { pass: 'good', fail: 'bad' }[c.result]) + '<strong>' + esc(c.name) + '</strong><span>' + esc(c.detail) + '</span></li>';
    }).join('') + '</ul></section>' : '';

    var confidence = { high: 'High confidence', medium: 'Medium confidence: needs functional review', low: 'Low confidence: manual analysis needed' }[x.confidence];

    var html = '<nav class="crumbs"><a href="#/findings">Findings</a> / ' + x.id + '</nav>' +
      M.pageHead(x.title, x.object + ' · ' + x.obj.type + ' · package ' + x.obj.pkg) +
      '<div class="tags">' + M.sev(x.severity) + M.certainty(x.certainty) + M.statusBadge(x.status) + M.badge(confidence, x.confidence === 'high' ? '' : 'warn') + '</div>' +
      (x.disposition === 'retire' ? '<div class="callout info"><strong>Never run in the last 13 months.</strong> Retiring this program is cheaper than fixing it. Confirm with the business owner first: some programs run only at year end or on demand.</div>' : '') +
      '<div class="actionbar">' + actionBar(x) + '</div>' +
      '<div class="grid main-side"><div>' +
      '<section class="card"><h3>Why this matters</h3><p>' + esc(x.why) + '</p><h4>Impact</h4><p>' + esc(x.impact) + '</p><h4>Recommendation</h4><p>' + esc(x.action) + '</p>' +
      (w.status === 'dismissed' || w.status === 'manual' ? '<h4>' + (w.status === 'manual' ? 'Manual resolution (not machine verified)' : 'Dismissal reason') + '</h4><p>' + esc(w.reason) + '</p>' : '') + '</section>' +
      (code ? '<section class="card"><h3>Code evidence and fix</h3>' + code + '</section>' : '') + checks +
      (std.length ? std.map(function (t) { return '<section class="card"><h3>' + t.name + ': ECC vs S/4HANA</h3>' + M.fieldTable(t.name) + '</section>'; }).join('') : '') +
      (x.obj.kind === 'table' ? '<section class="card"><h3>' + x.object + ' fields</h3>' + M.fieldTable(x.object) + '</section>' : '') +
      '</div><aside>' +
      '<section class="card"><h3>Details</h3><dl><dt>Action</dt><dd>' + M.DISPOSITION[x.disposition] + '</dd><dt>Effort estimate</dt><dd>' + x.effort + ' h</dd><dt>Usage</dt><dd>' + M.usageText(x.obj) + '</dd>' +
      '<dt>SAP change</dt><dd>' + (change ? '<a href="#/impact/' + x.change + '">' + change.name + '</a>' : 'Not linked to one change') + '</dd></dl>' +
      (x.disposition === 'none' ? '' : '<label class="field"><span>Owner</span><select id="owner"><option value="">Unassigned</option>' + M.TEAM.map(function (t) { return '<option' + (w.assignee === t ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></label>') + '</section>' +
      '<section class="card"><h3>Also affected (' + deps.length + ')</h3>' + (deps.length ? '<ul class="links">' + deps.map(function (d) {
        return '<li><a href="' + M.link.object(d.obj.name) + '">' + esc(d.obj.name) + '</a><small>' + esc(d.obj.type) + ' · ' + (d.depth === 1 ? 'direct' : 'through ' + esc(d.via)) + '</small></li>';
      }).join('') + '</ul>' : '<p class="muted">Nothing else uses this object.</p>') + '<a href="' + M.link.object(x.object) + '">Open ' + esc(x.object) + '</a></section>' +
      '<section class="card"><h3>Comments and history</h3><ul class="history">' + w.comments.map(function (c) { return { at: c.at, text: '“' + c.text + '”' }; }).concat(w.history)
        .sort(function (a, b) { return a.at < b.at ? -1 : 1; }).map(function (h) { return '<li><small>' + new Date(h.at).toLocaleString() + '</small>' + esc(h.text) + '</li>'; }).join('') +
      '</ul><textarea id="comment" rows="2" placeholder="Add a comment" maxlength="500"></textarea><button class="btn" id="post">Add comment</button></section>' +
      '</aside></div>';

    return {
      html: html,
      mount: function (root) {
        var done = function (msg) { M.toast(msg); M.render(); };
        var actions = {
          accept: function () { M.update(x.id, { status: 'accepted', code: x.after, checks: null }, 'Suggestion accepted'); done('Accepted. Run validation next.'); },
          edit: function () { editing = x.id; M.render(); M.$('#editor').focus(); },
          validate: function () { done(M.validate(M.finding(x.id)) ? 'Validation passed' : 'Validation failed. See the checks.'); },
          reopen: function () { editing = null; M.update(x.id, { status: 'open', code: null, checks: null, reason: '' }, 'Reopened'); done('Reopened'); },
          investigate: function () { M.update(x.id, { status: 'investigating' }, 'Marked as investigating'); done('Marked as investigating'); },
          retire: function () {
            M.modal('Retire ' + x.object + '?', '<p>This records the decision. Nothing is deleted in SAP.</p>', 'Confirm retirement', function () {
              M.update(x.id, { status: 'retired' }, 'Retirement confirmed'); done('Marked as retired');
            });
          },
          dismiss: function () { ask('Dismiss this finding', 'Why is no action needed?', 'Dismiss', 'dismissed', 'Dismissed'); },
          resolve: function () { ask('Record manual resolution', 'What was checked or changed?', 'Save resolution', 'manual', 'Resolved manually'); }
        };
        function ask(title, label, ok, status, note) {
          M.modal(title, '<label class="field"><span>' + label + '</span><textarea id="reason" rows="3" maxlength="500"></textarea></label>', ok, function (d) {
            var text = M.$('#reason', d).value.trim();
            if (text.length < 5) return 'Write a short reason (at least 5 characters).';
            M.update(x.id, { status: status, reason: text }, note + ': ' + text); done(note);
          });
        }
        M.on(root, 'click', '[data-act]', function (el) { actions[el.dataset.act](); });
        M.on(root, 'click', '#save', function () {
          var v = M.$('#editor').value;
          if (!v.trim()) return M.toast('The code is empty.');
          editing = null;
          M.update(x.id, { status: 'accepted', code: v, checks: null }, 'Edited code accepted'); done('Saved. Run validation next.');
        });
        M.on(root, 'click', '#cancel-edit', function () { editing = null; M.render(); });
        M.on(root, 'change', '#owner', function (el) { M.update(x.id, { assignee: el.value }, el.value ? 'Assigned to ' + el.value : 'Unassigned'); done('Owner updated'); });
        M.on(root, 'click', '#post', function () {
          var t = M.$('#comment').value.trim();
          if (!t) return M.toast('Write a comment first.');
          M.update(x.id, { comments: w.comments.concat({ at: new Date().toISOString(), text: t }) }); done('Comment added');
        });
      }
    };
  };
  M.stopEditing = function () { editing = null; };
})();
