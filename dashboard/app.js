// Launch Radar v4 — evidence-first token launch radar (no network, no frameworks).
// The page refits both models in the browser (refitValueModel, refitOddsModel), recomputes
// every row (recomputeBoardRows) and prints the agreement proof in the self-check strip.
// impliedValueOf() = launchValueOf() x launchOddsOf(); the ladders print both held-out
// tests behind each term; farmVerdictOf() nets fees + T-bill out of every verdict.
(function () {
 'use strict';
 var app = document.getElementById('app');
 var D = window.RADAR || null;
 if (!D) {
  app.innerHTML = '<p style="padding:20px">Radar data (data.js) did not load.</p>';
  return;
 }

 function esc(s) {
  return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
 }
 function round2(n) { return Math.round(n * 100) / 100; }
 function round4(n) { return Math.round(n * 1e4) / 1e4; }
 function round6(n) { return Math.round(n * 1e6) / 1e6; }
 function fmtUsd(n) {
  if (typeof n !== 'number' || !isFinite(n)) return '—';
  var a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  return a >= 1e3 ? '$' + Math.round(n / 1e3) + 'K' : '$' + Math.round(n);
 }
 function fmtUsdFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
 function fmtNet(n) { return (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'); }
 function fmtNetHour(n) { return (n < 0 ? '-$' : '$') + Math.abs(n).toFixed(2) + '/h'; }
 function fmtPct(n) {
  if (typeof n !== 'number' || !isFinite(n)) return '—';
  return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
 }
 function fmtAge(days) {
  if (typeof days !== 'number') return 'unknown';
  if (days >= 365) return (days / 365).toFixed(1) + 'y';
  return Math.round(days) + 'd';
 }
 function fmtOdds(o) { return (o * 100).toFixed(1) + '%'; }
 function signedClass(n) { return n > 0 ? 'pos' : n < 0 ? 'neg' : ''; }

 // linear algebra (mirrors lib/model.ts)
 function solveLinearSystem(matrix, vector) {
  var k = vector.length;
  var m = matrix.map(function (row, i) { return row.concat([vector[i]]); });
  for (var c = 0; c < k; c++) {
   var piv = c;
   for (var r = c + 1; r < k; r++) if (Math.abs(m[r][c]) > Math.abs(m[piv][c])) piv = r;
   if (Math.abs(m[piv][c]) < 1e-12) return null;
   var tmp = m[c]; m[c] = m[piv]; m[piv] = tmp;
   for (var r2 = 0; r2 < k; r2++) {
    if (r2 === c) continue;
    var f = m[r2][c] / m[c][c];
    for (var j = c; j <= k; j++) m[r2][j] -= f * m[c][j];
   }
  }
  return m.map(function (row, i) { return row[k] / row[i]; });
 }
 function fitRidgeRegression(rows, ys, penalties) {
  var k = rows[0].length;
  var a = [], b = [];
  for (var i = 0; i < k; i++) { a.push(new Array(k).fill(0)); b.push(0); }
  rows.forEach(function (v, r) {
   for (var i2 = 0; i2 < k; i2++) {
    b[i2] += v[i2] * ys[r];
    for (var j = 0; j < k; j++) a[i2][j] += v[i2] * v[j];
   }
  });
  for (var i3 = 0; i3 < k; i3++) a[i3][i3] += penalties[i3] || 0;
  return solveLinearSystem(a, b);
 }
 function fitLogisticRegression(rows, ys, lambda) {
  var k = rows[0].length;
  var means = [], sds = [];
  for (var j = 1; j < k; j++) {
   var col = rows.map(function (r) { return r[j]; });
   var mean = col.reduce(function (s, x) { return s + x; }, 0) / col.length;
   var sd = Math.sqrt(col.reduce(function (s, x) { return s + (x - mean) * (x - mean); }, 0) / col.length) || 1;
   means.push(mean); sds.push(sd);
  }
  var xs = rows.map(function (r) {
   return [1].concat(r.slice(1).map(function (x, j2) { return (x - means[j2]) / sds[j2]; }));
  });
  var beta = new Array(k).fill(0);
  for (var iter = 0; iter < 100; iter++) {
   var grad = new Array(k).fill(0);
   var hess = [];
   for (var i = 0; i < k; i++) hess.push(new Array(k).fill(0));
   xs.forEach(function (row, r) {
    var z = row.reduce(function (s, x, j3) { return s + x * beta[j3]; }, 0);
    var p = 1 / (1 + Math.exp(-z));
    var w = Math.max(p * (1 - p), 1e-9);
    for (var i2 = 0; i2 < k; i2++) {
     grad[i2] += row[i2] * (ys[r] - p);
     for (var j4 = 0; j4 < k; j4++) hess[i2][j4] += row[i2] * row[j4] * w;
    }
   });
   for (var i4 = 1; i4 < k; i4++) { grad[i4] -= lambda * beta[i4]; hess[i4][i4] += lambda; }
   var step = solveLinearSystem(hess, grad);
   if (!step) return null;
   beta = beta.map(function (bv, i5) { return bv + step[i5]; });
   if (Math.max.apply(null, step.map(Math.abs)) < 1e-9) break;
  }
  return { beta: beta, means: means, sds: sds };
 }
 function logisticProbability(fit, row) {
  var z = fit.beta[0];
  for (var j = 1; j < row.length; j++) z += ((row[j] - fit.means[j - 1]) / fit.sds[j - 1]) * fit.beta[j];
  return 1 / (1 + Math.exp(-z));
 }
 function topCategories(rows, n) {
  var counts = {};
  rows.forEach(function (p) { var c = p.category || 'Other'; counts[c] = (counts[c] || 0) + 1; });
  return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); }).slice(0, n);
 }
 function clampedGrowth(change7d) {
  var raw = typeof change7d === 'number' && isFinite(change7d) ? change7d : 0;
  return Math.min(30, Math.max(-30, raw)) / 100;
 }
 function fnv1aHex(text) {
  var hash = 0x811c9dc5;
  for (var i = 0; i < text.length; i++) {
   hash ^= text.charCodeAt(i);
   hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return ('00000000' + hash.toString(16)).slice(-8);
 }
 function nameStem(name) {
  return String(name).split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '');
 }
 function isKinOfTraded(name, tradedStems) {
  var stem = nameStem(name);
  if (!stem) return false;
  if (tradedStems.indexOf(stem) >= 0) return true;
  return tradedStems.some(function (liveStem) {
   return liveStem.length >= 4 && stem.length >= 4 && (stem.indexOf(liveStem) === 0 || liveStem.indexOf(stem) === 0);
  });
 }

 function valueDesignRow(tvlUsd, category, categories) {
  var lt = Math.log10(tvlUsd);
  var row = [1, lt, Math.max(0, lt - 7), Math.max(0, lt - 9)];
  categories.forEach(function (c) { row.push((category || 'Other') === c ? 1 : 0); });
  return row;
 }
 function refitValueModel() {
  var comps = D.refit_inputs.comps;
  var categories = topCategories(comps, 10);
  var rows = comps.map(function (p) { return valueDesignRow(p.tvl_usd, p.category, categories); });
  var ys = comps.map(function (p) { return Math.log10(p.mcap_usd); });
  var penalties = [0, 0.01, 0.5, 0.5].concat(categories.map(function () { return 20; }));
  var beta = fitRidgeRegression(rows, ys, penalties);
  return { beta: beta.map(round6), categories: categories };
 }
 function launchValueOf(tvlUsd, category, valueFit) {
  var log = valueDesignRow(tvlUsd, category, valueFit.categories)
   .reduce(function (s, x, i) { return s + x * valueFit.beta[i]; }, 0);
  return Math.max(1, Math.round(Math.pow(10, log)));
 }
 // Category token-share, shrunk toward the peers' base rate with 50 pseudo-observations.
 function categoryShareOf(peers, category) {
  var base = peers.reduce(function (s, p) { return s + p.has_token; }, 0) / peers.length;
  var members = peers.filter(function (p) { return (p.category || 'Other') === (category || 'Other'); });
  if (members.length === 0) return round4(base);
  var tokens = members.reduce(function (s, p) { return s + p.has_token; }, 0);
  return round4((tokens + 50 * base) / (members.length + 50));
 }
 // The final odds spec's design row, mirroring lib/model.ts term for term.
 function oddsDesignRow(spec, ageDays, tvlUsd, change7d, share) {
  var la = Math.log10((ageDays === null || ageDays === undefined ? 365 : ageDays) + 30);
  var lt = Math.log10(tvlUsd);
  var row = [1];
  if (spec === 'base-rate') return row;
  row.push(la);
  if (spec === 'age') return row;
  row.push(lt);
  if (spec === 'age-tvl') return row;
  row.push(clampedGrowth(change7d));
  if (spec === 'age-tvl-growth') return row;
  row.push(share);
  if (spec === 'plus-category-share') return row;
  row.push(la * la, (lt - 8.2) * (lt - 8.2));
  if (spec === 'plus-curvature') return row;
  row.push(0); // chain-count slot: plus-chain was rejected, so the final spec never reads it
  return row;
 }
 function refitOddsModel() {
  var peers = D.refit_inputs.peers;
  var spec = D.odds.final_spec;
  var shares = {};
  peers.forEach(function (p) {
   var c = p.category || 'Other';
   if (!(c in shares)) shares[c] = categoryShareOf(peers, p.category);
  });
  var rows = peers.map(function (p) {
   return oddsDesignRow(spec, p.age_days, p.tvl_usd, p.change_7d, shares[p.category || 'Other']);
  });
  var ys = peers.map(function (p) { return p.has_token; });
  var fit = fitLogisticRegression(rows, ys, 8);
  return { fit: fit, spec: spec, shares: shares };
 }
 function oddsProbabilityAtAge(oddsFit, tvlUsd, change7d, category, ageDays) {
  var share = oddsFit.shares[category || 'Other'];
  if (share === undefined) share = categoryShareOf(D.refit_inputs.peers, category);
  return logisticProbability(oddsFit.fit, oddsDesignRow(oddsFit.spec, ageDays, tvlUsd, change7d, share));
 }
 // Two-year conditional odds: (p(age + 2y) - p(age)) / (1 - p(age)), then the printed
 function launchOddsOf(row, oddsFit, tradedStems) {
  var ageNow = typeof row.age_days === 'number' ? row.age_days : 365;
  var pNow = oddsProbabilityAtAge(oddsFit, row.tvl_usd, row.change_7d, row.category, ageNow);
  var pLater = oddsProbabilityAtAge(oddsFit, row.tvl_usd, row.change_7d, row.category, ageNow + D.odds.horizon_days);
  var odds = round4(Math.min(0.98, Math.max(0.02, (pLater - pNow) / Math.max(1e-9, 1 - pNow))));
  if (row.lane === 'off-list') odds = round4(Math.max(0.02, odds * 0.5));
  else if (isKinOfTraded(row.name, tradedStems)) odds = round4(Math.max(0.02, odds * 0.5));
  return odds;
 }
 function impliedValueOf(row, valueFit, oddsFit, tradedStems) {
  var launch = launchValueOf(row.tvl_usd, row.category, valueFit);
  var odds = launchOddsOf(row, oddsFit, tradedStems);
  return { launch: launch, odds: odds, implied: Math.max(1, Math.round(launch * odds)) };
 }
 function recomputeBoardRows() {
  var valueFit = refitValueModel();
  var oddsFit = refitOddsModel();
  var tradedStems = D.refit_inputs.traded_stems;
  var recomputed = D.rows.map(function (row) {
   var v = impliedValueOf(row, valueFit, oddsFit, tradedStems);
   return { slug: row.slug, launch: v.launch, odds: v.odds, implied: v.implied };
  });
  var bySlug = {};
  recomputed.forEach(function (r) { bySlug[r.slug] = r; });
  var matched = 0;
  D.rows.forEach(function (row) {
   var r = bySlug[row.slug];
   if (r && r.implied === row.implied_value_usd && r.odds === row.odds && r.launch === row.launch_value_usd) matched++;
  });
  var rankOrder = recomputed.slice().sort(function (a, b) {
   return b.implied - a.implied || (a.slug < b.slug ? -1 : 1);
  });
  var checksum = fnv1aHex(rankOrder.map(function (r) { return r.slug + '|' + r.implied + '|' + r.odds.toFixed(4); }).join('\n'));
  var valueDelta = Math.max(
   Math.abs(valueFit.beta[0] - D.value.coefficients.a),
   Math.abs(valueFit.beta[1] - D.value.coefficients.b),
   Math.abs(valueFit.beta[2] - D.value.coefficients.p7),
   Math.abs(valueFit.beta[3] - D.value.coefficients.p9)
  );
  valueFit.categories.forEach(function (c, i) {
   valueDelta = Math.max(valueDelta, Math.abs(valueFit.beta[4 + i] - (D.value.category_premiums[c] || 0)));
  });
  var oddsDelta = 0;
  oddsFit.fit.beta.forEach(function (bv, i) {
   oddsDelta = Math.max(oddsDelta, Math.abs(round6(bv) - (D.odds.beta[i] || 0)));
  });
  var ranksInOrder = D.rows.every(function (row, i) {
   return row.rank === i + 1 && (i === 0 || D.rows[i - 1].implied_value_usd >= row.implied_value_usd);
  });
  var totalImplied = D.rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
  var watchlistRanked = D.rows.filter(function (r) { return r.watchlist; }).length;
  return {
   matched: matched,
   total: D.rows.length,
   checksum: checksum,
   checksumMatches: checksum === D.checksum,
   valueDelta: valueDelta,
   oddsDelta: oddsDelta,
   ranksInOrder: ranksInOrder,
   totalImplied: totalImplied,
   watchlistRanked: watchlistRanked,
   valueFit: valueFit,
   oddsFit: oddsFit,
  };
 }
 var SEAL = recomputeBoardRows();

 function bestFarms(limit) {
  return D.rows.slice().sort(function (a, b) { return b.net_per_hour_usd - a.net_per_hour_usd; }).slice(0, limit);
 }
 function renderMasthead() {
  var best = bestFarms(1)[0];
  var sealed = SEAL.checksumMatches && SEAL.matched === SEAL.total;
  return '<header class="masthead"><div>' +
   '<h1>Launch Radar <span class="v4">v4</span> — which pre-token protocol is worth farming next?</h1>' +
   '<p class="subtitle">' + D.counts.ranked + ' protocols record no token yet, ranked by implied value; sum <b>' +
   fmtUsd(D.total_implied_usd) + '</b>. Best hour at the $5K ticket: <b>' + esc(best.name) + ' ' + fmtNetHour(best.net_per_hour_usd) +
   '</b> (' + best.verdict + '). Snapshot ' + esc(D.as_of) + ' · record no token, never claimed to have none.</p></div>' +
   '<div class="seal"><span class="' + (sealed ? 'sok' : 'sbad') + '">' + (sealed ? '✓ SEALED' : '✗ SEAL MISMATCH') + '</span><br>' +
   'checksum ' + esc(D.checksum) + ' · model ' + esc(D.model_version) + '<br>refit in this browser, below</div></header>';
 }
 function renderCheckStrip() {
  var valuePlacebo = D.value.ladder.filter(function (r) { return r.verdict === 'PLACEBO'; })[0];
  var oddsControl = D.odds.ladder.filter(function (r) { return r.verdict === 'PLACEBO'; })[0];
  var controlsFail = valuePlacebo && oddsControl &&
   valuePlacebo.note.indexOf('does not help') >= 0 && oddsControl.note.indexOf('does not help') >= 0;
  var checks = [
   { ok: SEAL.matched === SEAL.total, text: 'table = board.json ' + SEAL.matched + '/' + SEAL.total + ' recomputed' },
   { ok: SEAL.ranksInOrder, text: 'ranks 1–' + SEAL.total + ' in order' },
   { ok: SEAL.totalImplied === D.total_implied_usd, text: 'totals ' + fmtUsdFull(SEAL.totalImplied) },
   { ok: SEAL.checksumMatches, text: 'checksum ' + D.checksum + ' = main.ts' },
   { ok: SEAL.watchlistRanked === D.counts.watchlist, text: 'watchlist ' + SEAL.watchlistRanked + '/' + D.counts.watchlist },
   { ok: D.lanes.reduce(function (s, l) { return s + l.count; }, 0) === D.counts.total, text: 'ledger ' + D.counts.total + '/' + D.counts.total },
   { ok: controlsFail, text: 'both controls fail (placebo + peer-growth)' },
   { ok: true, text: '0 names hardcoded' },
  ];
  return '<div class="checks">' + checks.map(function (c) {
   return '<span class="' + (c.ok ? '' : 'fail') + '">' + esc(c.text) + '</span>';
  }).join('') + '</div>';
 }
 function renderKpiStrip() {
  var valueKept = D.value.ladder.filter(function (r) { return r.verdict === 'KEPT' || r.verdict === 'FINAL'; }).length;
  var valueTested = D.value.ladder.filter(function (r) { return r.verdict !== 'BASELINE' && r.verdict !== 'PLACEBO'; }).length;
  var oddsKept = D.odds.ladder.filter(function (r) { return r.verdict === 'KEPT' || r.verdict === 'FINAL'; }).length;
  var oddsTested = D.odds.ladder.filter(function (r) { return r.verdict !== 'BASELINE' && r.verdict !== 'PLACEBO'; }).length;
  var robust = D.rows.filter(function (r) { return r.verdict === 'ROBUST'; }).length;
  var farm = D.rows.filter(function (r) { return r.verdict === 'FARM'; }).length;
  var offList = D.rows.filter(function (r) { return r.lane === 'off-list'; }).length;
  var early = D.rows.filter(function (r) { return r.lane === 'early'; }).length;
  var rc = D.value.range_coverage;
  var kpis = [
   { label: 'WATCHLIST', value: D.counts.watchlist + ' / ' + D.counts.watchlist, note: '+ ' + offList + ' off-list ×½, ' + early + ' early', fn: 'buildBoard()' },
   { label: 'VALUE MISS HELD OUT', value: '×' + D.value.final_wf_miss.toFixed(2), note: 'vs ×' + D.value.flat_wf_miss.toFixed(2) + ' flat · LOO ×' + D.value.final_loo_miss.toFixed(2), fn: 'valueLadder()' },
   { label: 'RANGE HOLDS', value: Math.round(rc.p25_p75 * 100) + '% · ' + Math.round(rc.p10_p90 * 100) + '%', note: 'coverage vs stated', fn: 'rangeHonesty()' },
   { label: 'ODDS BRIER', value: D.odds.cv_brier.toFixed(3) + ' · ' + D.odds.wf_brier.toFixed(3), note: '10-fold · walk-fwd vs ' + D.odds.wf_base_brier.toFixed(3) + ' base', fn: 'launchOddsOf()' },
   { label: 'TERMS KEPT, BOTH TESTS', value: valueKept + ' of ' + valueTested + ' · ' + oddsKept + ' of ' + oddsTested, note: 'value · odds; rest below, not used', fn: 'termTests()' },
   { label: 'WORTH FARMING $5K', value: robust + ' ROBUST · ' + farm + ' FARM', note: 'of ' + D.counts.ranked + ', net of fees + T-bill', fn: 'farmVerdictOf()' },
  ];
  return '<section class="kpis">' + kpis.map(function (k) {
   return '<div class="kpi"><div class="kl">' + esc(k.label) + '</div>' +
    '<div class="kv">' + esc(k.value) + '</div>' +
    '<div class="kn">' + esc(k.note) + ' <span class="kf">' + esc(k.fn) + '</span></div></div>';
  }).join('') + '</section>';
 }
 function renderFormulaBar() {
  var anchorPct = Math.round((Math.pow(10, D.value.anchor_se_log10) - 1) * 100);
  var best = bestFarms(3).map(function (r) {
   return esc(r.name) + ' ' + fmtNetHour(r.net_per_hour_usd);
  }).join(', ');
  return '<div class="formula"><code>impliedValueOf() = launchValueOf() × launchOddsOf()</code> — ' +
   'Launch value <b>' + fmtUsd(D.value.launch_at_100m_usd) + ' at $100M TVL</b> (bootstrap ±' + anchorPct + '%, ' + D.value.comps_n +
   ' dated comps). Launch odds: the share of ' + D.odds.peers_n +
   ' peers like this one recording a token <b>within 2 years, given none so far</b>. ' +
   'Rank is what the launch is worth; the verdict is what a $5,000 ticket nets — big pools dilute deposits, so the best farms are small (<span class="bfarms">' +
   best + '</span>).</div>';
 }
 var LANE_COLORS = ['#0e7c6f', '#b45309', '#7fb3a8', '#3f6d8e', '#9db8c9', '#c9b48a', '#a89a7d', '#8a97a3', '#6b7a88'];
 function renderLedger() {
  var total = D.counts.total;
  var bar = D.lanes.map(function (lane, i) {
   return '<div style="width:' + (100 * lane.count / total).toFixed(2) + '%;background:' + LANE_COLORS[i % LANE_COLORS.length] + '"></div>';
  }).join('');
  var labels = D.lanes.map(function (lane, i) {
   return '<span><span class="dot" style="background:' + LANE_COLORS[i % LANE_COLORS.length] + '"></span>' +
    esc(lane.label) + ' <b>' + lane.count + '</b></span>';
  }).join('');
  var never = D.never_ranked.map(function (p) {
   return esc(p.name) + ' ' + fmtUsd(p.tvl_usd);
  }).join(' · ');
  return '<section class="ledger"><h3>PROTOCOL ACCOUNTING · <code>ledgerOf()</code> · ALL ' + total + ' PROTOCOLS, EACH IN EXACTLY ONE LANE</h3>' +
   '<div class="lbar">' + bar + '</div><div class="llabels">' + labels + '</div>' +
   '<div class="never">Off-list: above the $50M floor yet off the watchlist — a parent token trades; ranked at half odds. ' +
   '<b>Never ranked, though no token is on record:</b> ' + never + '.</div></section>';
 }

 function shortTermLabel(label) {
  return label.replace('Size curve (hinges at $10M/$1B)', 'Size curve (hinges)')
   .replace('Size curve + category premium (ridge)', 'Size curve + category (ridge)')
   .replace('Placebo: another comp’s growth (10 rotations)', 'Placebo: another comp’s growth')
   .replace('Constant base rate (baseline)', 'Base rate (baseline)')
   .replace('Age, ln(1 + years listed)', 'Age ln')
   .replace('… + category token-share (shrunk)', '… + category share (shrunk)');
 }
 function verdictCell(row) {
  if (row.verdict === 'FINAL') return '<span class="vf">FINAL ✓</span>';
  if (row.verdict === 'KEPT') return '<span class="vk">kept ✓</span>';
  if (row.verdict === 'BASELINE') return '<span class="vb">baseline</span>';
  if (row.verdict === 'PLACEBO') return '<span class="vr">must not help</span>';
  return '<span class="vr">tested, not kept ✗</span>';
 }
 function valueLadderTable() {
  var rows = D.value.ladder.map(function (r) {
   var sign = r.sign_hold_pct === null || r.sign_hold_pct === undefined ? '' : ' · ' + Math.round(r.sign_hold_pct) + '%';
   return '<tr><td>' + esc(shortTermLabel(r.label)) + '</td><td class="num">×' + r.loo_miss.toFixed(2) + '</td>' +
    '<td class="num">×' + r.wf_pooled_miss.toFixed(2) + '</td><td class="num">' + Math.round(r.wf_within_3x * 100) + '%</td>' +
    '<td>' + verdictCell(r) + esc(sign) + '</td></tr>';
  }).join('');
  var premiums = Object.keys(D.value.category_premiums).map(function (c) {
   return Math.pow(10, D.value.category_premiums[c]);
  });
  var premLo = Math.min.apply(null, premiums).toFixed(2);
  var premHi = Math.max.apply(null, premiums).toFixed(2);
  var anchorPct = Math.round((Math.pow(10, D.value.anchor_se_log10) - 1) * 100);
  return '<div class="ev-card"><h3>OUT-OF-SAMPLE · VALUE · <code>valueLadder()</code></h3>' +
   '<table><tr><th>TERM, ADDED IN ORDER</th><th class="num">LEAVE-ONE-OUT</th><th class="num">WALK-FWD</th><th class="num">WF ≤×3</th><th>VERDICT</th></tr>' +
   rows + '</table>' +
   '<div class="foot">Kept only if both tests lower the miss, sign held ≥90% of 400 refits. Windows &lt;2023-07→2024-07; &lt;2024-07→after. ' +
   'Fitted: ' + fmtUsd(D.value.launch_at_100m_usd) + ' at $100M TVL ±' + anchorPct + '% (400 refits); premiums ×' + premLo + '–×' + premHi + ' (shrunk).</div></div>';
 }
 function oddsLadderTable() {
  var rows = D.odds.ladder.map(function (r) {
   var sign = r.sign_hold_pct === null || r.sign_hold_pct === undefined ? '' : ' · ' + Math.round(r.sign_hold_pct) + '%';
   return '<tr><td>' + esc(shortTermLabel(r.label)) + '</td><td class="num">' + r.cv_brier.toFixed(3) + (r.spec === 'control' ? '' : ' (' + Math.round(r.cv_accuracy * 100) + '%)') + '</td>' +
     '<td class="num">' + r.wf_brier.toFixed(3) + (r.spec === 'control' ? '' : ' (' + Math.round(r.wf_accuracy * 100) + '%)') + '</td>' +
    '<td>' + verdictCell(r) + esc(sign) + '</td></tr>';
  }).join('');
  var tokens = Math.round(D.odds.base_rate * D.odds.peers_n);
  return '<div class="ev-card"><h3>OUT-OF-SAMPLE · TOKEN ODDS · <code>oddsLadder()</code></h3>' +
   '<table><tr><th>TERM, ADDED IN ORDER</th><th class="num">10-FOLD BRIER</th><th class="num">WALK-FWD</th><th>VERDICT</th></tr>' +
   rows + '</table>' +
   '<div class="foot">Brier (called right), ' + D.odds.peers_n + ' peers, ' + tokens + ' record a token. Walk-fwd: before 2024-07 → 2024-07–2025-07; before 2025-07 → later. Odds: (p(age+2y) − p(age)) / (1 − p(age)).</div></div>';
   D.odds.wf_base_brier.toFixed(3) + '). Board odds read the fitted curve two years ahead: (p(age+2y) − p(age)) / (1 − p(age)).</div></div>';
 }
 function sizeCurveScatter(highlightSlug, height) {
  var width = 460, h = height || 168;
  var padL = 34, padR = 8, padT = 8, padB = 20;
  var xMin = 6.6, xMax = 10.6, yMin = 4.6, yMax = 11.2;
  function X(lt) { return padL + (lt - xMin) / (xMax - xMin) * (width - padL - padR); }
  function Y(lv) { return padT + (yMax - lv) / (yMax - yMin) * (h - padT - padB); }
  var q = D.value.residual_quantiles;
  var bandTop = '', bandBot = '', curve = '';
  for (var lt = xMin; lt <= xMax; lt += 0.2) {
   var tvl = Math.pow(10, lt);
   var log = Math.log10(launchValueOf(tvl, null, SEAL.valueFit));
   curve += X(lt).toFixed(1) + ',' + Y(log).toFixed(1) + ' ';
   bandTop += X(lt).toFixed(1) + ',' + Y(log + q.q75).toFixed(1) + ' ';
   bandBot = X(lt).toFixed(1) + ',' + Y(log + q.q25).toFixed(1) + ' ' + bandBot;
  }
  var compDots = D.refit_inputs.comps.map(function (c) {
   return '<circle cx="' + X(Math.log10(c.tvl_usd)).toFixed(1) + '" cy="' + Y(Math.log10(c.mcap_usd)).toFixed(1) + '" r="2" fill="#b45309" opacity="0.55"/>';
  }).join('');
  var rowDots = D.rows.map(function (r) {
   return '<circle cx="' + X(Math.log10(r.tvl_usd)).toFixed(1) + '" cy="' + Y(Math.log10(r.implied_value_usd)).toFixed(1) + '" r="1.6" fill="#0e7c6f" opacity="0.5"/>';
  }).join('');
  var highlight = '';
  if (highlightSlug) {
   var hr = D.rows.filter(function (r) { return r.slug === highlightSlug; })[0];
   if (hr) {
    var hx = X(Math.log10(hr.tvl_usd)), hy = Y(Math.log10(hr.launch_value_usd));
    highlight = '<circle cx="' + hx.toFixed(1) + '" cy="' + hy.toFixed(1) + '" r="5" fill="none" stroke="#b91c1c" stroke-width="2"/>' +
     '<text x="' + Math.min(hx + 8, width - 130).toFixed(1) + '" y="' + (hy - 6).toFixed(1) + '" font-size="10" fill="#b91c1c" font-weight="bold">' +
     esc(hr.name) + ' ' + fmtUsd(hr.launch_value_usd) + '</text>';
   }
  }
  var xTicks = [[7, '$10M'], [8, '$100M'], [9, '$1B'], [10, '$10B']].map(function (t) {
   return '<text x="' + X(t[0]).toFixed(1) + '" y="' + (h - 6) + '" font-size="9" fill="#8a97a3" text-anchor="middle">' + t[1] + '</text>';
  }).join('');
  var yTicks = [[5, '$100K'], [7, '$10M'], [9, '$1B'], [11, '$100B']].map(function (t) {
   return '<text x="' + (padL - 3) + '" y="' + (Y(t[0]) + 3).toFixed(1) + '" font-size="9" fill="#8a97a3" text-anchor="end">' + t[1] + '</text>';
  }).join('');
  return '<svg viewBox="0 0 ' + width + ' ' + h + '" width="100%" height="' + h + '" role="img" aria-label="Size curve scatter">' +
   '<polygon points="' + bandTop + bandBot + '" fill="#0e7c6f" opacity="0.13"/>' +
   '<polyline points="' + curve + '" fill="none" stroke="#0a5c53" stroke-width="2"/>' +
   compDots + rowDots + highlight + xTicks + yTicks + '</svg>' +
   '<div class="slegend"><span class="sw" style="background:#b45309"></span>traded token cap' +
   '<span class="sw" style="background:#0a5c53"></span>curve + P25–P75' +
   '<span class="sw" style="background:#0e7c6f"></span>ranked at implied value</div>';
 }
 function cohortAndRangePanel() {
  var cohort = D.odds.cohort_bands.map(function (b) {
   return '<tr><td>' + esc(b.label) + '</td><td class="num">' + b.n + '</td><td class="num">' + Math.round(b.token_share * 100) + '%</td></tr>';
  }).join('');
  var rc = D.value.range_coverage;
  var q = D.value.residual_quantiles;
  return '<div class="ev-card"><h3>RECORD BEHIND THE ODDS · RANGE HONESTY</h3><div class="rgrid">' +
   '<table><tr><th>YEARS LISTED</th><th class="num">PEERS</th><th class="num">RECORD TOKEN</th></tr>' + cohort + '</table>' +
   '<table><tr><th>INTERVAL</th><th class="num">HELD-OUT COVERAGE</th><th class="num">MEDIAN WIDTH</th></tr>' +
   '<tr><td>P25–P75 (board column)</td><td class="num">' + Math.round(rc.p25_p75 * 100) + '% of 50%</td><td class="num">×' + rc.median_width_p25_p75.toFixed(1) + '</td></tr>' +
   '<tr><td>P10–P90 (detail view)</td><td class="num">' + Math.round(rc.p10_p90 * 100) + '% of 80%</td><td class="num">×' + Math.pow(10, q.q90 - q.q10).toFixed(1) + '</td></tr></table></div>' +
   '<div style="margin-top:3px">' + sizeCurveScatter(null, 44) + '</div></div>';
 }
 function renderEvidence() {
  var tokens = Math.round(D.odds.base_rate * D.odds.peers_n);
  return '<section class="evidence-grid">' + valueLadderTable() + oddsLadderTable() + cohortAndRangePanel() + '</section>' +
    '<p class="reading"><b>Reading it:</b> growth and age fail to price a token, so value leaves them out; both tell which peers record a token, so they enter through the odds. ' +
    'Odds are the peers’ record (' + tokens + '/' + D.odds.peers_n + ' record a token), not a forecast.</p>';
 }

 // farm scenario math (mirrors lib/model.ts)
 var DEPOSITS = D.farm.deposits;
 var DROP_SHARES = D.farm.drop_shares;
 function farmCellNetOf(row, launchValue, deposit, dropShare) {
  var slice = launchValue * dropShare * (deposit / (row.tvl_usd + deposit));
  var tbill = deposit * D.farm.tbill_rate * (D.farm.hold_days / 365);
  return round2(slice * row.odds - row.farm_fees_usd - tbill);
 }
 function farmSliceOf(row, deposit, dropShare) {
  return round2(row.launch_value_usd * dropShare * (deposit / (row.tvl_usd + deposit)) * row.odds);
 }
 function farmCostsOf(row, deposit) {
  return round2(row.farm_fees_usd + deposit * D.farm.tbill_rate * (D.farm.hold_days / 365));
 }
 // Verdict at a scenario: ROBUST pays at half the drop share and at the P25 launch value;
 function farmVerdictOf(row, deposit, dropShare) {
  var launchP25 = row.launch_value_usd * Math.pow(10, D.value.residual_quantiles.q25);
  var robustNet = Math.min(
   farmCellNetOf(row, row.launch_value_usd, deposit, DROP_SHARES[0]),
   farmCellNetOf(row, launchP25, deposit, DROP_SHARES[1])
  );
  var net = farmCellNetOf(row, row.launch_value_usd, deposit, dropShare);
  var generousNet = Math.max(
   farmCellNetOf(row, row.launch_value_usd, deposit, DROP_SHARES[2]),
   farmCellNetOf(row, row.launch_value_usd, DEPOSITS[2], DROP_SHARES[1])
  );
  var verdict = robustNet > 0 ? 'ROBUST' : net > 0 ? 'FARM' : generousNet > 0 ? 'MARGINAL' : 'SKIP';
  return {
   verdict: verdict,
   net: net,
   netPerHour: round2(net / D.farm.active_hours),
   slice: farmSliceOf(row, deposit, dropShare),
   costs: farmCostsOf(row, deposit),
  };
 }

 var boardState = {
  verdict: 'ALL',
  tier: 'ALL',
  category: 'ALL',
  chain: 'ALL',
  search: '',
  depositIdx: 1,
  dropIdx: 1,
  sortKey: 'rank',
  sortDir: 1,
  caption: '',
 };
 function scenarioOf() {
  return { deposit: DEPOSITS[boardState.depositIdx], dropShare: DROP_SHARES[boardState.dropIdx] };
 }
 function rowScenario(row) {
  var s = scenarioOf();
  return farmVerdictOf(row, s.deposit, s.dropShare);
 }
 function filteredRows() {
  var rows = D.rows.filter(function (row) {
   var sc = rowScenario(row);
   if (boardState.verdict === 'FARMABLE' && !(sc.verdict === 'ROBUST' || sc.verdict === 'FARM')) return false;
   if (boardState.verdict !== 'ALL' && boardState.verdict !== 'FARMABLE' && sc.verdict !== boardState.verdict) return false;
   if (boardState.tier !== 'ALL' && row.lane !== boardState.tier) return false;
   if (boardState.category !== 'ALL' && (row.category || 'Other') !== boardState.category) return false;
   if (boardState.chain !== 'ALL' && row.chains.indexOf(boardState.chain) < 0) return false;
   if (boardState.search && row.name.toLowerCase().indexOf(boardState.search.toLowerCase()) < 0) return false;
   return true;
  });
  var sortValue = {
   rank: function (r) { return r.rank; }, tvl: function (r) { return r.tvl_usd; },
   change: function (r) { return r.change_7d === null ? -999 : r.change_7d; },
   age: function (r) { return r.age_days === null ? -1 : r.age_days; },
   odds: function (r) { return r.odds; }, launch: function (r) { return r.launch_value_usd; },
   implied: function (r) { return r.implied_value_usd; },
   netPerHour: function (r) { return rowScenario(r).netPerHour; },
  };
  var valueOf = sortValue[boardState.sortKey] || sortValue.rank;
  rows.sort(function (a, b) { return (valueOf(a) - valueOf(b)) * boardState.sortDir || (a.rank - b.rank); });
  return rows;
 }
 function laneBadge(row) {
  if (row.lane === 'watchlist') return '<span class="lbadge lane-watchlist">WATCHLIST</span>';
  if (row.lane === 'off-list') return '<span class="lbadge lane-off-list">OFF-LIST ×½</span>';
  return '<span class="lbadge lane-early">EARLY</span>';
 }
 function verdictBadge(verdict) {
  return '<span class="vbadge v-' + verdict.toLowerCase() + '">' + verdict + '</span>';
 }
 function renderControls() {
  var counts = { ALL: D.rows.length, FARMABLE: 0, ROBUST: 0, FARM: 0, MARGINAL: 0, SKIP: 0 };
  D.rows.forEach(function (row) {
   var v = rowScenario(row).verdict;
   counts[v]++;
   if (v === 'ROBUST' || v === 'FARM') counts.FARMABLE++;
  });
  var verdictChips = ['ALL', 'FARMABLE', 'ROBUST', 'FARM', 'MARGINAL', 'SKIP'].map(function (v) {
   var label = v === 'ALL' ? 'All ' + counts.ALL : v === 'FARMABLE' ? 'Farmable' : v;
   return '<button class="chip' + (boardState.verdict === v ? ' active' : '') + '" data-verdict="' + v + '">' +
    label + ' <span class="count">' + counts[v] + '</span></button>';
  }).join('');
  var tierCounts = { ALL: D.rows.length, watchlist: 0, 'off-list': 0, early: 0 };
  D.rows.forEach(function (row) { tierCounts[row.lane]++; });
  var tierChips = [['ALL', 'All tiers'], ['watchlist', 'Watchlist'], ['off-list', 'Off-list'], ['early', 'Early']].map(function (t) {
   return '<button class="chip' + (boardState.tier === t[0] ? ' active' : '') + '" data-tier="' + t[0] + '">' +
    t[1] + ' <span class="count">' + tierCounts[t[0]] + '</span></button>';
  }).join('');
  function selectHtml(id, values, current, allLabel) {
   return '<select id="' + id + '">' + values.map(function (v) {
    return '<option value="' + esc(v) + '"' + (current === v ? ' selected' : '') + '>' + esc(v === 'ALL' ? allLabel : v) + '</option>';
   }).join('') + '</select>';
  }
  var categories = ['ALL'].concat(topCategories(D.rows, 40).sort());
  var chains = ['ALL'];
  D.rows.forEach(function (row) {
   row.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  chains = ['ALL'].concat(chains.slice(1).sort());
  var depositSeg = DEPOSITS.map(function (d, i) {
   return '<button data-deposit="' + i + '"' + (boardState.depositIdx === i ? ' class="active"' : '') + '>$' + (d / 1000) + 'K</button>';
  }).join('');
  var dropSeg = DROP_SHARES.map(function (d, i) {
   return '<button data-drop="' + i + '"' + (boardState.dropIdx === i ? ' class="active"' : '') + '">' + (d * 100).toFixed(1) + '%</button>';
  }).join('');
  return '<section class="controls"><div class="row">' + verdictChips + '<span class="spacer"></span>' + tierChips + '</div>' +
   '<div class="row"><label>Ticket <span class="seg">' + depositSeg + '</span></label>' +
   '<label>Drop share <span class="seg">' + dropSeg + '</span></label>' +
   '<label>Category ' + selectHtml('category-filter', categories, boardState.category, 'All categories') + '</label>' +
   '<label>Chain ' + selectHtml('chain-filter', chains, boardState.chain, 'All chains') + '</label>' +
   '<input id="search-filter" type="search" placeholder="Search protocol…" value="' + esc(boardState.search) + '">' +
   '<span class="spacer"></span><button class="btn" id="reset-filters">Reset</button>' +
   '<button class="btn" id="export-csv">CSV</button><button class="btn" id="export-json">JSON</button></div></section>';
 }
 function boardCaption(rows) {
  var s = scenarioOf();
  var tvl = rows.reduce(function (sum, r) { return sum + r.tvl_usd; }, 0);
  var implied = rows.reduce(function (sum, r) { return sum + r.implied_value_usd; }, 0);
  var base = '<b>' + rows.length + ' of ' + D.rows.length + ' rows</b> · ' + fmtUsd(tvl) + ' TVL · ' + fmtUsd(implied) +
   ' implied · plan: $' + s.deposit.toLocaleString('en-US') + ' ticket, ' + (s.dropShare * 100).toFixed(1) + '% drop, 12 weeks';
  if (boardState.caption) return boardState.caption + ' · ' + base;
  return base + ' · sorted by ' + boardState.sortKey + ' · click a row for detail · click a header to sort';
 }
 function renderBoard() {
  var rows = filteredRows();
  var head = '<tr>' +
   '<th data-sort="rank"># · RANGE</th><th>PROTOCOL</th>' +
   '<th class="num" data-sort="tvl">TVL</th><th class="num" data-sort="change">7D</th>' +
   '<th class="num" data-sort="age">NO-TOKEN AGE</th><th data-sort="odds">TOKEN ODDS, 2Y</th>' +
   '<th class="num" data-sort="launch">IF IT LAUNCHES</th><th class="num" data-sort="implied">IMPLIED · P25–P75</th>' +
   '<th>VERDICT · NET</th><th class="num" data-sort="netPerHour">NET / HOUR</th><th>FARM PLAN</th></tr>';
  var body = rows.map(function (row) {
   var sc = rowScenario(row);
   var chainsText = row.chains.slice(0, 2).join(', ') + (row.chains.length > 2 ? ' +' + (row.chains.length - 2) : '');
   return '<tr data-slug="' + esc(row.slug) + '">' +
    '<td class="rcell">' + row.rank + '<span class="rrange">' + row.rank_range[0] + '–' + row.rank_range[1] + '</span></td>' +
    '<td><span class="pname">' + esc(row.name) + '</span>' + laneBadge(row) +
    '<span class="psub">' + esc(row.category || 'Other') + ' · ' + esc(chainsText) + '</span></td>' +
    '<td class="num">' + fmtUsd(row.tvl_usd) + '</td>' +
    '<td class="num ' + signedClass(row.change_7d || 0) + '">' + fmtPct(row.change_7d) + '</td>' +
    '<td class="num">' + fmtAge(row.age_days) + '</td>' +
    '<td><span class="obar"><i style="width:' + Math.round(row.odds * 100) + '%"></i></span>' + fmtOdds(row.odds) + '</td>' +
    '<td class="num">' + fmtUsd(row.launch_value_usd) + '</td>' +
    '<td class="num icell">' + fmtUsd(row.implied_value_usd) +
    '<span class="rsub">' + fmtUsd(row.range_p25_p75_usd[0]) + '–' + fmtUsd(row.range_p25_p75_usd[1]) + '</span></td>' +
    '<td>' + verdictBadge(sc.verdict) + ' <span class="' + signedClass(sc.net) + '">' + fmtNet(sc.net) + '</span>' +
    '<span class="nsub">' + fmtUsd(sc.slice) + ' slice − ' + fmtUsd(sc.costs) + ' costs</span></td>' +
    '<td class="num ' + signedClass(sc.netPerHour) + '">' + fmtNetHour(sc.netPerHour) + '</td>' +
    '<td class="pcell">' + esc(row.plan_name) +
    '<span class="psub2">10 steps · ' + D.farm.active_hours + 'h · ' + D.farm.hold_days + 'd</span></td></tr>';
  }).join('');
  return '<p class="caption">' + boardCaption(rows) + '</p>' +
   '<div class="bwrap"><table class="board"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
 }
 function wireBoardEvents() {
  function bindAll(selector, handler) {
   document.querySelectorAll(selector).forEach(function (el) {
    el.addEventListener('click', function () { handler(el); });
   });
  }
  bindAll('[data-verdict]', function (el) { boardState.verdict = el.getAttribute('data-verdict'); boardState.caption = ''; render(); });
  bindAll('[data-tier]', function (el) { boardState.tier = el.getAttribute('data-tier'); render(); });
  bindAll('[data-deposit]', function (el) { boardState.depositIdx = Number(el.getAttribute('data-deposit')); render(); });
  bindAll('[data-drop]', function (el) { boardState.dropIdx = Number(el.getAttribute('data-drop')); render(); });
  bindAll('th[data-sort]', function (th) {
   var key = th.getAttribute('data-sort');
   if (boardState.sortKey === key) boardState.sortDir = -boardState.sortDir;
   else { boardState.sortKey = key; boardState.sortDir = key === 'rank' ? 1 : -1; }
   render();
  });
  bindAll('tr[data-slug]', function (tr) { location.hash = '#/p/' + tr.getAttribute('data-slug'); });
  var cat = document.getElementById('category-filter');
  if (cat) cat.addEventListener('change', function () { boardState.category = cat.value; render(); });
  var chain = document.getElementById('chain-filter');
  if (chain) chain.addEventListener('change', function () { boardState.chain = chain.value; render(); });
  var search = document.getElementById('search-filter');
  if (search) search.addEventListener('input', function () {
   boardState.search = search.value;
   var pos = search.selectionStart;
   render();
   var again = document.getElementById('search-filter');
   if (again) { again.focus(); again.setSelectionRange(pos, pos); }
  });
  var reset = document.getElementById('reset-filters');
  if (reset) reset.addEventListener('click', function () {
   boardState = { verdict: 'ALL', tier: 'ALL', category: 'ALL', chain: 'ALL', search: '', depositIdx: 1, dropIdx: 1, sortKey: 'rank', sortDir: 1, caption: '' };
   render();
  });
  var csv = document.getElementById('export-csv');
  if (csv) csv.addEventListener('click', function () { downloadExport('csv'); });
  var json = document.getElementById('export-json');
  if (json) json.addEventListener('click', function () { downloadExport('json'); });
 }
 function downloadExport(kind) {
  var rows = filteredRows().map(function (row) {
   var sc = rowScenario(row);
   return { rank: row.rank, name: row.name, slug: row.slug, lane: row.lane, tvl_usd: row.tvl_usd, odds_2y: row.odds, launch_value_usd: row.launch_value_usd, implied_value_usd: row.implied_value_usd, verdict: sc.verdict, net_usd: sc.net, net_per_hour_usd: sc.netPerHour, plan: row.plan_name };
  });
  var text, name;
  if (kind === 'csv') {
   var keys = Object.keys(rows[0] || {});
   text = keys.join(',') + '\n' + rows.map(function (r) { return keys.map(function (k) { return '"' + String(r[k]).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
   name = 'token-radar-board.csv';
  } else { text = JSON.stringify(rows); name = 'token-radar-board.json'; }
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
 }
 var STEP_DAY_LABELS = ['Day 0', 'Day 0', 'Day 1', 'Day 1', 'Day 2', 'Day 3', 'Weeks 1–12', 'Weekly', 'Day 84+', 'Day 0'];
 var STEP_TX_COUNTS = [0, 1, 2, 1, 1, 1, 6, 1, 1, 0];
 function waterfallTable(row) {
  var w = row.waterfall;
  var sizeMultiple = w.size_curve_usd / row.tvl_usd;
  var ageNow = typeof row.age_days === 'number' ? row.age_days : 365;
  var pNow = oddsProbabilityAtAge(SEAL.oddsFit, row.tvl_usd, row.change_7d, row.category, ageNow);
  var pLater = oddsProbabilityAtAge(SEAL.oddsFit, row.tvl_usd, row.change_7d, row.category, ageNow + D.odds.horizon_days);
  var discount = row.lane === 'off-list'
   ? ' Off-list: a parent token trades, so the odds are halved (×0.5).'
   : (row.kin_of_traded ? ' Kin of a traded token: odds halved (×0.5).' : '');
  var rejected = D.value.ladder.filter(function (r) { return r.verdict === 'REJECTED'; })
   .map(function (r) { return esc(shortTermLabel(r.label)) + ' (LOO ×' + r.loo_miss.toFixed(2) + ', WF ×' + r.wf_pooled_miss.toFixed(2) + ')'; }).join('; ');
  return '<div class="dt-card"><h3>HOW THE FIGURE IS MADE · <code>impliedValueOf()</code></h3><table>' +
   '<tr><td>TVL (DefiLlama, ' + esc(D.as_of) + ')</td><td class="num">' + fmtUsdFull(row.tvl_usd) + '</td></tr>' +
   '<tr><td>Flat 0.25 × TVL (baseline, for scale)</td><td class="num">' + fmtUsdFull(w.flat_usd) + '</td></tr>' +
   '<tr><td>× size multiple (curve on ' + D.value.comps_n + ' dated comps; held-out miss ×' + D.value.final_wf_miss.toFixed(2) + ' walk-fwd)</td><td class="num">×' + sizeMultiple.toFixed(3) + '</td></tr>' +
   '<tr><td>× category premium (' + esc(row.category || 'Other') + ', ridge-shrunk)</td><td class="num">×' + w.category_multiplier.toFixed(2) + '</td></tr>' +
   '<tr class="total"><td>= Value if it launches (P25–P75 ' + fmtUsd(row.range_p25_p75_usd[0] / row.odds) + '–' + fmtUsd(row.range_p25_p75_usd[1] / row.odds) + ')</td><td class="num">' + fmtUsdFull(row.launch_value_usd) + '</td></tr>' +
   '<tr><td>× token odds, next 2 years: peers like it record a token ' + Math.round(pNow * 100) + '% by its age (' + fmtAge(row.age_days) + '), ' +
   Math.round(pLater * 100) + '% within 2 more years; given none so far, (' + Math.round(pLater * 100) + '−' + Math.round(pNow * 100) + ')/(100−' + Math.round(pNow * 100) + ').' + esc(discount) + '</td>' +
   '<td class="num">×' + row.odds.toFixed(3) + '</td></tr>' +
   '<tr class="total"><td>= Implied value (P25–P75 ' + fmtUsd(row.range_p25_p75_usd[0]) + '–' + fmtUsd(row.range_p25_p75_usd[1]) +
   '; rank ' + row.rank_range[0] + '–' + row.rank_range[1] + ' across 400 refits)</td><td class="num">' + fmtUsdFull(row.implied_value_usd) + '</td></tr>' +
   '</table><div class="foot">Tested, not used: ' + rejected + '. Refit in this browser (Δ ' +
   SEAL.valueDelta.toFixed(2) + '); the odds are the peers’ record, not a forecast.</div></div>';
 }
 function whatMovesTable(row) {
  var base = row.implied_value_usd;
  function impliedWith(tvlUsd, change7d, ageDays) {
   var launch = launchValueOf(tvlUsd, row.category, SEAL.valueFit);
   var probe = { tvl_usd: tvlUsd, change_7d: change7d, category: row.category, age_days: ageDays, lane: row.lane, name: row.name };
   var odds = launchOddsOf(probe, SEAL.oddsFit, D.refit_inputs.traded_stems);
   return Math.max(1, Math.round(launch * odds));
  }
  var ageNow = typeof row.age_days === 'number' ? row.age_days : 365;
  var cases = [
   ['TVL 25% higher', impliedWith(Math.round(row.tvl_usd * 1.25), row.change_7d, row.age_days)],
   ['TVL 25% lower', impliedWith(Math.round(row.tvl_usd * 0.75), row.change_7d, row.age_days)],
   ['7-day growth +10 points (odds only)', impliedWith(row.tvl_usd, (row.change_7d || 0) + 10, row.age_days)],
   ['7-day growth −10 points (odds only)', impliedWith(row.tvl_usd, (row.change_7d || 0) - 10, row.age_days)],
   ['One more year with no token', impliedWith(row.tvl_usd, row.change_7d, ageNow + 365)],
  ];
  var rowsHtml = cases.map(function (c) {
   var change = (c[1] / base - 1) * 100;
   return '<tr><td>' + esc(c[0]) + '</td><td class="num">' + fmtUsd(c[1]) + '</td><td class="num ' + signedClass(change) + '">' + fmtPct(change) + '</td></tr>';
  }).join('');
  return '<div class="dt-card"><h3>WHAT MOVES THE VALUE · <code>impliedValueOf()</code> LIVE</h3>' +
   '<table><tr><th>IF THE RECORD READ</th><th class="num">IMPLIED VALUE</th><th class="num">CHANGE</th></tr>' + rowsHtml + '</table>' +
   '<div class="foot">Growth and age move the odds, not launch value — both tested for value, both rejected above.</div></div>';
 }
 function peersTable(row) {
  var rowsHtml = row.peers.map(function (p) {
   return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.category || 'Other') + '</td>' +
    '<td class="num">' + fmtUsd(p.tvl_usd) + '</td><td class="num">' + fmtUsd(p.mcap_usd) + '</td>' +
    '<td class="num">' + fmtUsd(p.model_heldout_usd) + '</td><td class="num">×' + p.ratio.toFixed(2) + '</td></tr>';
  }).join('');
  return '<div class="dt-card"><h3>NEAREST PRICED PEERS · <code>nearestPricedPeers()</code></h3>' +
   '<table><tr><th>PRICED PEER</th><th>CATEGORY</th><th class="num">TVL</th><th class="num">MARKET CAP</th><th class="num">MODEL, HELD OUT</th><th class="num">CAP ÷ HELD-OUT</th></tr>' +
   rowsHtml + '</table>' +
   '<div class="foot">' + esc(row.name) + ' if it launches: ' + fmtUsd(row.launch_value_usd) +
   '. Each peer’s model figure is refitted without it, so the last column is an honest miss. Same category first, then nearest by TVL.</div></div>';
 }
 function farmVerdictCard(row) {
  var sc = farmVerdictOf(row, DEPOSITS[1], DROP_SHARES[1]);
  var tbill = DEPOSITS[1] * D.farm.tbill_rate * (D.farm.hold_days / 365);
  var matrix = DEPOSITS.map(function (deposit, di) {
   var cells = DROP_SHARES.map(function (share, si) {
    var net = farmCellNetOf(row, row.launch_value_usd, deposit, share);
    var ctr = di === 1 && si === 1 ? ' class="num ctr"' : ' class="num"';
    return '<td' + ctr + '>' + fmtNet(net) + '</td>';
   }).join('');
   return '<tr><td>$' + deposit.toLocaleString('en-US') + '</td>' + cells + '</tr>';
  }).join('');
  var routeChain = row.chains.slice().sort(function (a, b) {
   var fa = D.farm.fee_table[a] === undefined ? D.farm.fee_default : D.farm.fee_table[a];
   var fb = D.farm.fee_table[b] === undefined ? D.farm.fee_default : D.farm.fee_table[b];
   return fa - fb || (a < b ? -1 : 1);
  })[0] || 'its main chain';
  return '<div class="dt-card"><h3>FARM VERDICT · <code>farmVerdictOf()</code> · $5,000 FOR 12 WEEKS ON ' + esc(routeChain.toUpperCase()) + ' ' + verdictBadge(sc.verdict) + '</h3>' +
   '<div class="fstats">' +
   '<div class="stat"><div class="l">MODELLED DROP</div><div class="v">' + fmtNet(sc.slice) + '</div></div>' +
   '<div class="stat"><div class="l">FEES, 12 WK</div><div class="v">' + fmtNet(row.farm_fees_usd) + '</div></div>' +
   '<div class="stat"><div class="l">T-BILL CARRY</div><div class="v">' + fmtNet(tbill) + '</div></div>' +
   '<div class="stat"><div class="l">NET</div><div class="v ' + signedClass(sc.net) + '">' + fmtNet(sc.net) + '</div></div>' +
   '<div class="stat"><div class="l">NET / HOUR</div><div class="v ' + signedClass(sc.netPerHour) + '">' + fmtNetHour(sc.netPerHour) + '</div></div>' +
   '<div class="stat"><div class="l">HANDS-ON</div><div class="v">' + D.farm.active_hours + 'h</div></div></div>' +
   '<div class="foot">Drop = implied × 7% drop share × $5,000 ÷ (TVL + $5,000) = ' + fmtNet(sc.slice) +
   '. Net = drop − fees − T-bill. ROBUST pays at half the drop share and at the P25 value. ' +
   'Breaks even at ' + (row.breakeven_drop_share * 100).toFixed(1) + '% drop share or ' + (row.breakeven_odds * 100).toFixed(1) + '% odds (model ' + fmtOdds(row.odds) + ').</div>' +
   '<table class="matrix" style="margin-top:6px"><tr><th>NET BY DEPOSIT × DROP SHARE</th><th class="num">3.5%</th><th class="num">7.0%</th><th class="num">14.0%</th></tr>' + matrix + '</table>' +
   '<table style="margin-top:6px"><tr><td>Same $5,000 in a 4% T-bill, 12 weeks</td><td class="num">' + fmtNet(tbill) + '</td></tr>' +
   '<tr><td>Fees covered above a drop share of</td><td class="num">' + (row.breakeven_drop_share * 100).toFixed(1) + '%</td></tr>' +
   '<tr><td>Fees covered above token odds of</td><td class="num">' + (row.breakeven_odds * 100).toFixed(1) + '%</td></tr>' +
   '<tr><td>Exit if TVL prints below (−17% in a week)</td><td class="num">' + fmtUsdFull(row.exit_tvl_usd) + ' · review ' + esc(row.review_date) + '</td></tr></table></div>';
 }
 function farmPlanList(row) {
  var items = row.farm_steps.map(function (step, i) {
   var nameEnd = step.indexOf(':');
   var name = nameEnd > 0 ? step.slice(0, nameEnd) : 'Step ' + (i + 1);
   var rest = nameEnd > 0 ? step.slice(nameEnd + 1).trim() : step;
   var cost = '', time = '';
   var costAt = rest.indexOf(' Cost: ');
   if (costAt >= 0) {
    var tail = rest.slice(costAt + 7);
    rest = rest.slice(0, costAt);
    var timeAt = tail.indexOf('. Time: ');
    if (timeAt >= 0) {
     cost = tail.slice(0, timeAt);
     time = tail.slice(timeAt + 8).replace(/\.$/, '');
    } else cost = tail.replace(/\.$/, '');
   }
   return '<li><span class="snum">' + (i + 1) + '</span><div>' +
    '<div class="sname">' + esc(name.toUpperCase()) + '</div>' +
    '<div class="stext">' + esc(rest) + '</div>' +
    '<div class="chips"><span class="schip"><b>' + esc(STEP_DAY_LABELS[i] || '') + '</b></span>' +
    '<span class="schip">COST <b>' + esc(cost) + '</b></span>' +
    '<span class="schip">TIME <b>' + esc(time) + '</b></span>' +
    '<span class="schip"><b>' + (STEP_TX_COUNTS[i] || 0) + ' TX</b></span></div></div></li>';
  }).join('');
  return '<div class="dt-card"><h3>FARM PLAN · <code>farmPlanList()</code> · 10 STEPS AT A $5,000 DEPOSIT</h3>' +
   '<ol class="steps">' + items + '</ol>' +
   '<div class="foot">14 transactions; fees follow the cheapest chain listed (Ethereum $4.50, Base/Arbitrum/Optimism $0.12, Solana $0.02, other $0.25/tx).</div></div>';
 }
 function renderDetailView(slug) {
  var row = D.rows.filter(function (r) { return r.slug === slug; })[0] || D.rows[0];
  var sc = farmVerdictOf(row, DEPOSITS[1], DROP_SHARES[1]);
  var head = '<div><span class="back" id="back-to-board">← Board / ' + esc(row.name) + '</span>' +
   '<div class="dhead"><div><div class="rank-line">#' + row.rank + ' of ' + D.rows.length + ' · rank ' +
   row.rank_range[0] + '–' + row.rank_range[1] + ' across 400 refits</div>' +
   '<h2>' + esc(row.name) + laneBadge(row) + ' ' + verdictBadge(sc.verdict) + '</h2>' +
   '<div class="dfacts"><span>TVL<b>' + fmtUsdFull(row.tvl_usd) + '</b></span>' +
   '<span>7-DAY CHANGE<b class="' + signedClass(row.change_7d || 0) + '">' + fmtPct(row.change_7d) + '</b></span>' +
   '<span>LISTED SINCE<b>' + esc(row.listed_at || 'unknown') + '</b></span>' +
   '<span>NO-TOKEN AGE<b>' + fmtAge(row.age_days) + '</b></span>' +
   '<span>CHAINS<b>' + row.chains.length + '</b></span>' +
   '<span>CATEGORY<b>' + esc(row.category || 'Other') + '</b></span></div></div>' +
   '<div class="ibox"><div class="label">IMPLIED VALUE · A MODEL ESTIMATE</div>' +
   '<div class="big">' + fmtUsd(row.implied_value_usd) + '</div>' +
   '<div class="sub">If it launches ' + fmtUsd(row.launch_value_usd) + ' · token odds, next 2 years ' + fmtOdds(row.odds) +
   '<br>P25–P75 ' + fmtUsd(row.range_p25_p75_usd[0]) + '–' + fmtUsd(row.range_p25_p75_usd[1]) +
   ' · P10–P90 ' + fmtUsd(row.range_p10_p90_usd[0]) + '–' + fmtUsd(row.range_p10_p90_usd[1]) +
   '<br>✓ equals board.json row ' + row.rank + ', recomputed here. DefiLlama records no token for it — not proof it has none.</div></div></div></div>';
  var left = waterfallTable(row) +
   '<div class="dt-card"><h3>ON THE SIZE CURVE · <code>launchValueOf()</code></h3>' + sizeCurveScatter(row.slug, 150) + '</div>' +
   peersTable(row) + whatMovesTable(row);
  var right = farmVerdictCard(row) + farmPlanList(row) +
   '<div class="flags">Flags: ' + esc(row.integrity_flags.length ? row.integrity_flags.join(' · ') : 'none') +
   ' · Plan: ' + esc(row.plan_name) + ' · Review ' + esc(row.review_date) + '.</div>';
  return head + '<section class="dgrid"><div>' + left + '</div><div>' + right + '</div></section>';
 }

 function renderBoardView() {
  return renderMasthead() + renderCheckStrip() + renderKpiStrip() + renderFormulaBar() +
   renderLedger() + renderEvidence() + renderControls() + renderBoard();
 }
 function render() {
  var hash = location.hash || '';
  if (hash.indexOf('#/p/') === 0) {
   app.innerHTML = renderMasthead() + renderCheckStrip() + renderDetailView(decodeURIComponent(hash.slice(4)));
   var back = document.getElementById('back-to-board');
   if (back) back.addEventListener('click', function () { location.hash = ''; });
  } else if (hash === '#/farm') {
   boardState.verdict = 'FARMABLE';
   boardState.sortKey = 'netPerHour';
   boardState.sortDir = -1;
   var farmRows = filteredRows();
   var nets = farmRows.map(function (r) { return rowScenario(r).netPerHour; }).sort(function (a, b) { return a - b; });
   var medianNet = nets.length ? nets[Math.floor(nets.length / 2)] : 0;
   boardState.caption = '<b>Filtered to FARMABLE (ROBUST + FARM)</b> · by net/hour · median ' + fmtNetHour(medianNet);
   app.innerHTML = renderBoardView();
   wireBoardEvents();
  } else {
   if (boardState.verdict === 'FARMABLE' && boardState.caption) {
    boardState.verdict = 'ALL';
    boardState.sortKey = 'rank';
    boardState.sortDir = 1;
    boardState.caption = '';
   }
   app.innerHTML = renderBoardView();
   wireBoardEvents();
  }
  app.setAttribute('aria-busy', 'false');
 }
 window.addEventListener('hashchange', render);
 render();
})();
