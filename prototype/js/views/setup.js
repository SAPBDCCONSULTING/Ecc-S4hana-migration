/* Start page and the five-step setup wizard. */
(function () {
  var esc = M.esc;
  var STEPS = ['Migration type', 'Connect systems', 'Pre-checks', 'Scope', 'Scan'];
  var PACKAGES = { ZBC: 'Cross-application tools', ZFI: 'Finance', ZMM: 'Materials management', ZPP: 'Production planning', ZSD: 'Sales and distribution' };
  var timer = null;

  function newDraft() {
    var c = M.sampleConfig();
    return { name: 'ECC to S/4HANA conversion', approach: null, source: c.source, target: 'catalogue', release: c.release,
      user: 'MIGRATION_RO', password: '', connected: false, ack: false, scope: c.scope, done: 1 };
  }
  M.draft = newDraft();
  M.newDraft = function () { M.draft = newDraft(); };
  M.stopScan = function () { clearInterval(timer); timer = null; };

  M.views.home = function () {
    var p = M.state.project;
    return {
      html: '<div class="landing"><div class="brand big"><span class="logo"></span>' + esc(M.APP_NAME) + '</div>' +
        '<h1>Know what breaks before you convert to S/4HANA</h1>' +
        '<p class="lead">See which custom tables, ABAP code and CDS views are hit by SAP\'s data model changes, what depends on them, and how to fix them.</p>' +
        '<div class="actions center"><button class="btn primary lg" id="start">Start new assessment</button>' +
        (p ? '<a class="btn lg" href="#/overview">Resume: ' + esc(p.name) + '</a>' : '<button class="btn lg" id="sample">Explore sample results</button>') + '</div>' +
        '<div class="grid three features">' +
        [['Find', 'Field-level changes in tables, and the code and views that rely on them.'],
         ['Understand', 'Why each item breaks, how certain it is, and what else it affects.'],
         ['Fix', 'Suggested code, your edits, validation checks and a client-ready report.']]
          .map(function (c) { return '<div class="card"><h3>' + c[0] + '</h3><p>' + c[1] + '</p></div>'; }).join('') +
        '</div><p class="muted small">Prototype with invented demo data. It does not connect to any SAP system.</p></div>',
      mount: function (root) {
        M.on(root, 'click', '#start', function () {
          var begin = function () { M.newDraft(); M.go('#/setup/1'); };
          if (!p) return begin();
          M.modal('Start a new assessment?', '<p>Finishing setup will replace “' + esc(p.name) + '” and its progress.</p>', 'Continue', function () { begin(); });
        });
        M.on(root, 'click', '#sample', function () { M.createProject(M.sampleConfig()); M.go('#/overview'); });
      }
    };
  };

  function frame(step, body, nextLabel, canNext) {
    return '<div class="wizard"><div class="wizard-top"><a class="brand" href="#/"><span class="logo"></span>' + esc(M.APP_NAME) + '</a><a href="#/" class="muted">Exit setup</a></div>' +
      '<ol class="steps">' + STEPS.map(function (s, i) {
        var n = i + 1;
        return '<li class="' + (n === step ? 'current' : n < step ? 'done' : '') + '"><span>' + (n < step ? '✓' : n) + '</span>' + s + '</li>';
      }).join('') + '</ol><div class="wizard-body">' + body + '</div>' +
      (step < 5 ? '<div class="wizard-foot">' + (step > 1 ? '<a class="btn" href="#/setup/' + (step - 1) + '">Back</a>' : '<span></span>') +
        '<button class="btn primary" id="next"' + (canNext ? '' : ' disabled') + '>' + nextLabel + '</button></div>' : '') + '</div>';
  }
  function advance(step) { M.draft.done = Math.max(M.draft.done, step + 1); M.go('#/setup/' + (step + 1)); }

  function stepType() {
    var d = M.draft;
    var opts = [
      ['brownfield', 'Brownfield', 'System conversion', 'Keep your existing system, data and custom code, and convert it to S/4HANA.', true],
      ['greenfield', 'Greenfield', 'New implementation', 'Start on a new S/4HANA system and decide what to rebuild.', false],
      ['selective', 'Selective', 'Selective data transition', 'Move chosen company codes, data or processes.', false]
    ];
    return {
      html: frame(1, '<h2>Which migration are you planning?</h2><p class="muted">This decides what is analysed.</p>' +
        '<label class="field"><span>Project name</span><input id="name" maxlength="60" value="' + esc(d.name) + '"></label>' +
        '<div class="grid three">' + opts.map(function (o) {
          return '<button class="choice' + (d.approach === o[0] ? ' selected' : '') + '" data-v="' + o[0] + '"' + (o[4] ? '' : ' disabled') + ' aria-pressed="' + (d.approach === o[0]) + '">' +
            (o[4] ? M.badge('Available', 'good') : M.badge('Coming soon')) + '<strong>' + o[1] + '</strong><em>' + o[2] + '</em><p>' + o[3] + '</p></button>';
        }).join('') + '</div><p class="error" id="err"></p>', 'Continue', !!d.approach),
      mount: function (root) {
        M.on(root, 'input', '#name', function (el) { d.name = el.value; });
        M.on(root, 'click', '.choice', function (el) { d.approach = el.dataset.v; M.render(); });
        M.on(root, 'click', '#next', function () {
          if (!d.name.trim()) { M.$('#err').textContent = 'Give the project a name.'; return; }
          advance(1);
        });
      }
    };
  }

  function stepConnect() {
    var d = M.draft;
    var opt = function (v, label, cur) { return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(label) + '</option>'; };
    return {
      html: frame(2, '<h2>Connect your systems</h2><p class="muted">Access is read-only. Nothing is written to SAP.</p>' +
        '<div class="grid two"><section class="card"><h3>Source: SAP ECC</h3>' +
        '<label class="field"><span>System</span><select id="source">' + Object.keys(M.SOURCES).map(function (k) { return opt(k, M.SOURCES[k].label, d.source); }).join('') + '</select></label>' +
        '<label class="field"><span>Technical user</span><input id="user" value="' + esc(d.user) + '" autocomplete="off"></label>' +
        '<label class="field"><span>Password</span><input id="password" type="password" value="' + esc(d.password) + '" autocomplete="new-password"></label>' +
        '<p class="hint">Demo: any password works. Type <code>wrong</code> to see a failed login. Do not enter a real password.</p>' +
        '<button class="btn" id="test">Test connection</button><div id="result" class="conn">' + (d.connected ? '<p class="ok">✓ Connected to ' + d.source + '</p>' : '') + '</div></section>' +
        '<section class="card"><h3>Target: SAP S/4HANA</h3>' +
        '<label class="field"><span>Target release</span><select id="release">' + M.RELEASES.map(function (r) { return opt(r, r, d.release); }).join('') + '</select></label>' +
        '<label class="radio"><input type="radio" name="target" value="catalogue"' + (d.target === 'catalogue' ? ' checked' : '') + '><span><strong>Built-in change catalogue</strong><small>Assess before any S/4HANA system exists. Recommended to start.</small></span></label>' +
        '<label class="radio"><input type="radio" name="target" value="live"' + (d.target === 'live' ? ' checked' : '') + '><span><strong>Live S/4HANA sandbox (S4S)</strong><small>Also allows ECC vs S/4HANA output comparison.</small></span></label>' +
        '</section></div>', 'Run pre-checks', d.connected),
      mount: function (root) {
        var reset = function () { d.connected = false; d.ack = false; d.done = 2; M.$('#next').disabled = true; M.$('#result').innerHTML = ''; };
        M.on(root, 'change', '#source', function (el) { d.source = el.value; reset(); });
        M.on(root, 'input', '#user', function (el) { d.user = el.value; reset(); });
        M.on(root, 'input', '#password', function (el) { d.password = el.value; reset(); });
        M.on(root, 'change', '#release', function (el) { d.release = el.value; });
        M.on(root, 'change', 'input[name=target]', function (el) { d.target = el.value; });
        M.on(root, 'click', '#test', function (btn) {
          var out = M.$('#result');
          if (!d.user.trim() || !d.password) { out.innerHTML = '<p class="error">Enter a user and a password.</p>'; return; }
          btn.disabled = true; out.innerHTML = '<p class="muted"><span class="spinner"></span>Connecting…</p>';
          var src = d.source, pw = d.password;
          setTimeout(function () {
            if (!out.isConnected || src !== d.source || pw !== d.password) { btn.disabled = false; return; }
            btn.disabled = false;
            if (M.SOURCES[src].offline) out.innerHTML = '<p class="error">Cannot reach ' + src + '. Check the host, network and SAProuter settings, then retry.</p>';
            else if (pw === 'wrong') out.innerHTML = '<p class="error">Login failed: user or password not accepted. Nothing was changed.</p>';
            else { d.connected = true; out.innerHTML = '<p class="ok">✓ Connected to ' + src + '</p>'; M.$('#next').disabled = false; }
          }, 700);
        });
        M.on(root, 'click', '#next', function () { advance(2); });
      }
    };
  }

  function stepChecks() {
    var d = M.draft, s = M.SOURCES[d.source];
    var rows = [
      ['pass', 'Source release', s.release + ' can be converted.'],
      ['pass', 'System stack', s.stack + '.'],
      [s.unicode ? 'pass' : 'fail', 'Unicode', s.unicode ? 'System is Unicode.' : 'System is not Unicode. It must be converted to Unicode before the S/4HANA conversion.'],
      [s.db.indexOf('HANA') > -1 ? 'pass' : 'warn', 'Database', s.db.indexOf('HANA') > -1 ? s.db + '.' : s.db + '. The conversion must also move the database to SAP HANA (for example with DMO).'],
      [s.usage ? 'pass' : 'warn', 'Usage data', s.usage ? '13 months of usage data found. Unused code can be identified.' : 'No usage data. Turn on usage monitoring (SCMON) to identify unused code.'],
      ['pass', 'Read authorisations', 'Dictionary and source code can be read.']
    ];
    var blocked = rows.some(function (r) { return r[0] === 'fail'; });
    var label = { pass: 'Passed', warn: 'Warning', fail: 'Blocker' };
    return {
      html: frame(3, '<h2>Readiness pre-checks</h2><p class="muted">' + esc(d.source) + ' to ' + esc(d.release) + '</p><ul class="checks">' +
        rows.map(function (r) { return '<li class="' + r[0] + '">' + M.badge(label[r[0]], { pass: 'good', warn: 'warn', fail: 'bad' }[r[0]]) + '<strong>' + r[1] + '</strong><span>' + esc(r[2]) + '</span></li>'; }).join('') + '</ul>' +
        (blocked ? '<label class="radio callout bad"><input type="checkbox" id="ack"' + (d.ack ? ' checked' : '') + '><span><strong>Continue with the assessment anyway</strong><small>The findings are still useful, but the conversion cannot start until the blocker is fixed.</small></span></label>' : ''),
        'Choose scope', !blocked || d.ack),
      mount: function (root) {
        M.on(root, 'change', '#ack', function (el) { d.ack = el.checked; M.$('#next').disabled = !el.checked; });
        M.on(root, 'click', '#next', function () { advance(3); });
      }
    };
  }

  function stepScope() {
    var d = M.draft, sc = d.scope;
    var check = function (group, v, title, sub, on) {
      return '<label class="radio"><input type="checkbox" data-group="' + group + '" value="' + v + '"' + (on ? ' checked' : '') + '><span><strong>' + title + '</strong><small>' + sub + '</small></span></label>';
    };
    var valid = function () { return sc.types.length && sc.packages.length; };
    return {
      html: frame(4, '<h2>What should be analysed?</h2><div class="grid two"><section class="card"><h3>Object types</h3>' +
        check('types', 'table', 'Database tables and fields', 'Custom tables, data elements, lengths, precision', sc.types.indexOf('table') > -1) +
        check('types', 'abap', 'ABAP code', 'Programs, function modules, classes, exits', sc.types.indexOf('abap') > -1) +
        check('types', 'cds', 'CDS views', 'Definitions and underlying tables', sc.types.indexOf('cds') > -1) +
        '<label class="radio"><input type="checkbox" id="modified"' + (sc.modified ? ' checked' : '') + '><span><strong>Include modified SAP code</strong><small>User exits changed inside SAP programs</small></span></label></section>' +
        '<section class="card"><h3>Custom packages</h3>' + Object.keys(PACKAGES).map(function (k) {
          return check('packages', k, k, PACKAGES[k], sc.packages.indexOf(k) > -1);
        }).join('') + '</section></div><p class="error" id="err">' + (valid() ? '' : 'Select at least one object type and one package.') + '</p>',
        'Start scan', valid()),
      mount: function (root) {
        M.on(root, 'change', 'input[data-group]', function (el) {
          var list = sc[el.dataset.group], i = list.indexOf(el.value);
          if (el.checked && i < 0) list.push(el.value);
          if (!el.checked && i > -1) list.splice(i, 1);
          M.$('#next').disabled = !valid();
          M.$('#err').textContent = valid() ? '' : 'Select at least one object type and one package.';
        });
        M.on(root, 'change', '#modified', function (el) { sc.modified = el.checked; });
        M.on(root, 'click', '#next', function () { advance(4); });
      }
    };
  }

  function stepScan() {
    var d = M.draft;
    var phases = ['Reading data dictionary', 'Reading ABAP source', 'Reading CDS definitions', 'Comparing with ' + d.release, 'Mapping dependencies', 'Ranking findings'];
    return {
      html: frame(5, '<h2>Scanning ' + esc(d.source) + '</h2><div class="progress"><span id="bar"></span></div><p id="pct" class="muted">0%</p>' +
        '<ul class="log" id="log"></ul><div class="actions" id="after"><button class="btn" id="cancel">Cancel scan</button></div>'),
      mount: function (root) {
        var i = 0;
        M.stopScan();
        timer = setInterval(function () {
          var li = document.createElement('li');
          li.textContent = '✓ ' + phases[i];
          M.$('#log').appendChild(li);
          i++;
          var pct = Math.round(i / phases.length * 100);
          M.$('#bar').style.width = pct + '%'; M.$('#pct').textContent = pct + '%';
          if (i < phases.length) return;
          M.stopScan();
          var cfg = { name: d.name.trim(), source: d.source, target: d.target, release: d.release, scope: JSON.parse(JSON.stringify(d.scope)) };
          M.createProject(cfg);
          var s = M.stats();
          var skipped = s.list.filter(function (x) { return !x.before && x.disposition === 'manual'; }).length;
          M.$('#after').innerHTML = '<div class="callout good"><strong>Scan complete.</strong> ' + s.scanned + ' custom objects analysed, ' + s.actionable.length + ' findings need action.' +
            (skipped ? ' ' + skipped + ' protected object could not be read and is listed for manual review.' : '') + '</div><a class="btn primary" href="#/overview">View results</a>';
        }, 450);
        M.on(root, 'click', '#cancel', function () { M.stopScan(); M.toast('Scan cancelled. Nothing was saved.'); M.go('#/setup/4'); });
      }
    };
  }

  M.views.setup = function (arg) {
    var step = Number(arg) || 1;
    if (step < 1 || step > 5 || step > M.draft.done) { location.replace('#/setup/' + Math.min(M.draft.done, 5)); return null; }
    return [stepType, stepConnect, stepChecks, stepScope, stepScan][step - 1]();
  };
})();
