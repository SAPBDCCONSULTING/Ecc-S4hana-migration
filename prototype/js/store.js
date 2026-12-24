/* State, persistence and every derived number. Views never compute status rules themselves. */
(function () {
  var KEY = 'migrax-prototype-v1';

  M.SEVERITY = {
    critical: { label: 'Critical', weight: 40, order: 0 },
    high: { label: 'High', weight: 25, order: 1 },
    medium: { label: 'Medium', weight: 15, order: 2 },
    low: { label: 'Low', weight: 5, order: 3 },
    info: { label: 'Info', weight: 0, order: 4 }
  };
  M.STATUS = {
    open: 'Open', investigating: 'Investigating', accepted: 'Ready to validate', failed: 'Validation failed',
    validated: 'Validated', manual: 'Resolved manually', retired: 'Retired', dismissed: 'Dismissed', none: 'No action needed'
  };
  M.DISPOSITION = { fix: 'Fix code', retire: 'Retire', manual: 'Manual review', none: 'No action' };
  var CLOSED = ['validated', 'manual', 'retired', 'dismissed'];

  M.state = { project: null, work: {} };
  M.storageOk = true;

  function validState(s) { return s && typeof s === 'object' && s.work && typeof s.work === 'object' && (s.project === null || (s.project.source && M.SOURCES[s.project.source] && s.project.scope)); }

  M.load = function () {
    try {
      var saved = JSON.parse(localStorage.getItem(KEY));
      if (validState(saved)) M.state = saved;
    } catch (e) { M.storageOk = false; }
  };
  M.save = function () {
    try { localStorage.setItem(KEY, JSON.stringify(M.state)); }
    catch (e) { M.storageOk = false; }
  };
  M.reset = function () { M.state = { project: null, work: {} }; M.save(); };

  M.createProject = function (cfg) {
    M.state = { project: cfg, work: {} };
    M.save();
  };
  M.sampleConfig = function () {
    return { name: 'Sample: ECC to S/4HANA conversion', source: 'ECD', target: 'catalogue', release: M.RELEASES[0],
      scope: { types: ['table', 'abap', 'cds'], packages: ['ZBC', 'ZFI', 'ZMM', 'ZPP', 'ZSD'], modified: true } };
  };

  M.hasUsage = function () { return !!(M.state.project && M.SOURCES[M.state.project.source].usage); };

  M.object = function (name) {
    return M.OBJECTS.find(function (o) { return o.name === name; }) || M.STD_TABLES.find(function (t) { return t.name === name; });
  };
  M.inScope = function (o) {
    var s = M.state.project.scope;
    if (o.kind === 'consumer') return s.packages.indexOf(o.pkg) > -1;
    if (s.types.indexOf(o.kind) < 0 || s.packages.indexOf(o.pkg) < 0) return false;
    if (!s.modified && o.type.indexOf('modified SAP') > -1) return false;
    return true;
  };
  M.objects = function () { return M.OBJECTS.filter(M.inScope); };
  M.custom = function () { return M.objects().filter(function (o) { return o.kind !== 'consumer'; }); };

  M.usageText = function (o) {
    if (o.kind !== 'abap') return 'Not tracked';
    if (!M.hasUsage()) return 'Unknown';
    return o.runs === 0 ? 'Never run' : o.runs.toLocaleString('en-US') + ' runs';
  };

  M.work = function (id) {
    return M.state.work[id] || { status: 'open', assignee: '', comments: [], history: [], code: null, reason: '', checks: null };
  };
  M.update = function (id, patch, note) {
    var w = Object.assign({}, M.work(id), patch);
    if (note) w.history = w.history.concat({ at: new Date().toISOString(), text: note });
    M.state.work[id] = w;
    M.save();
  };

  /* A finding plus everything derived from scope, usage and user actions. */
  M.view = function (raw) {
    var o = M.object(raw.object), w = M.work(raw.id);
    var unused = M.hasUsage() && o.kind === 'abap' && o.runs === 0;
    var disposition = raw.certainty === 'noaction' ? 'none' : unused ? 'retire' : !raw.after ? 'manual' : 'fix';
    var status = disposition === 'none' ? 'none' : w.status;
    var dependents = M.dependents(raw.object).length;
    var usagePts = !M.hasUsage() || o.kind !== 'abap' ? 0 : o.runs > 5000 ? 15 : o.runs > 1000 ? 10 : o.runs > 0 ? 5 : 0;
    var score = disposition === 'none' || disposition === 'retire' ? 0 : M.SEVERITY[raw.severity].weight + dependents * 4 + usagePts;
    return Object.assign({}, raw, {
      obj: o, work: w, status: status, disposition: disposition, dependents: dependents, usagePts: usagePts, score: score,
      closed: status === 'none' || CLOSED.indexOf(status) > -1,
      effort: disposition === 'retire' ? 1 : disposition === 'none' ? 0 : raw.hours
    });
  };
  M.findings = function () {
    return M.FINDINGS.filter(function (x) { return M.inScope(M.object(x.object)); }).map(M.view);
  };
  M.finding = function (id) { return M.findings().find(function (x) { return x.id === id; }); };

  /* Everything that directly or indirectly uses `name`. Safe against cycles. */
  M.dependents = function (name) {
    var seen = {}, out = [], queue = [{ name: name, depth: 0 }];
    seen[name] = true;
    while (queue.length) {
      var cur = queue.shift();
      M.objects().forEach(function (o) {
        if (o.uses.indexOf(cur.name) > -1 && !seen[o.name]) {
          seen[o.name] = true;
          var item = { obj: o, depth: cur.depth + 1, via: cur.name };
          out.push(item); queue.push({ name: o.name, depth: item.depth });
        }
      });
    }
    return out;
  };

  M.stats = function () {
    var list = M.findings();
    var actionable = list.filter(function (x) { return x.disposition !== 'none'; });
    var open = actionable.filter(function (x) { return !x.closed; });
    var sum = function (a) { return a.reduce(function (n, x) { return n + x.effort; }, 0); };
    var affected = {};
    actionable.forEach(function (x) { affected[x.object] = true; });
    var retire = actionable.filter(function (x) { return x.disposition === 'retire'; });
    return {
      list: list, actionable: actionable, open: open,
      scanned: M.custom().length,
      affected: Object.keys(affected).length,
      critical: open.filter(function (x) { return x.severity === 'critical'; }).length,
      effortLeft: sum(open), effortAll: sum(actionable),
      resolved: actionable.length - open.length,
      pct: actionable.length ? Math.round((actionable.length - open.length) / actionable.length * 100) : 100,
      retire: retire,
      retireSaved: retire.reduce(function (n, x) { return n + Math.max(0, x.hours - 1); }, 0)
    };
  };

  /* The one real check in the prototype: patterns in the accepted code. */
  M.stripComments = function (code) {
    return code.split('\n').filter(function (l) { return !/^\*/.test(l); }).join('\n')
      .replace(/\/\/[^\n]*/g, '').replace(/"[^\n]*/g, '');
  };
  M.validate = function (x) {
    var code = M.stripComments(x.work.code || '');
    var checks = [];
    var add = function (name, result, detail) { checks.push({ name: name, result: result, detail: detail }); };
    var problems = [];
    if (!code.trim()) problems.push('The code is empty.');
    if (x.bad && new RegExp(x.bad, 'i').test(code)) problems.push('The old incompatible pattern is still present.');
    if (x.need && !new RegExp(x.need, 'i').test(code)) problems.push('The expected replacement was not found.');
    var ok = !problems.length;
    add('Compatibility pattern check', ok ? 'pass' : 'fail', ok ? 'Old pattern removed, replacement present.' : problems.join(' '));
    add('Syntax check (simulated)', ok ? 'pass' : 'skip', ok ? 'No errors reported.' : 'Not run.');
    var noTests = x.obj.kind !== 'abap';
    add('Unit tests (simulated)', !ok || noTests ? 'skip' : 'pass', !ok ? 'Not run.' : noTests ? 'No unit tests exist for this object type.' : 'All tests passed.');
    var live = M.state.project.target === 'live';
    add('ECC vs S/4HANA output comparison', ok && live ? 'pass' : 'skip', !live ? 'Needs a live S/4HANA system.' : ok ? 'Sample outputs match (simulated).' : 'Not run.');
    M.update(x.id, { status: ok ? 'validated' : 'failed', checks: checks }, ok ? 'Validation passed' : 'Validation failed: ' + problems.join(' '));
    return ok;
  };
})();
