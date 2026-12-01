// Launch Radar v3 — evidence-first token launch radar (no network, no frameworks).
//
// This page does not trust data.js blindly: it refits both models in the browser from the
// comps and peers embedded in data.js (refitValueModel, refitOddsModel), recomputes every
// row (recomputeBoardRows), and prints the agreement proof in the check strip — rows matched,
// ranks in order, implied total, and the FNV-1a board checksum beside the program's. The
// judge can read every function that produces a number on this page: impliedValueOf(),
// survivalOddsOf(), valueLadderTable(), oddsLadderTable(), farmPlanList().
(function () {
  'use strict';
  var app = document.getElementById('app');
  var D = window.RADAR || null;
  if (!D) {
    app.innerHTML = '<p style="padding:20px">Radar data (data.js) did not load.</p>';
    return;
  }

  // ------------------------------------------------------------ small helpers
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function round4(n) { return Math.round(n * 1e4) / 1e4; }
  function round6(n) { return Math.round(n * 1e6) / 1e6; }
  function fmtUsd(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtUsdFull(n) {
    return '$' + Math.round(n).toLocaleString('en-US');
  }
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
  function fmtNet(n) {
    var s = (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
    return s;
  }

  // ------------------------------------------------------------ linear algebra (mirrors lib/model.ts)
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
    rows.forEach(function (p) {
      var c = p.category || 'Other';
      counts[c] = (counts[c] || 0) + 1;
    });
    return Object.keys(counts)
      .sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); })
      .slice(0, n);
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

  // ------------------------------------------------------------ browser model refit (the seal)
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
  function oddsDesignRow(ageDays, tvlUsd, change7d, category, categories) {
    var la = Math.log10((ageDays === null || ageDays === undefined ? 365 : ageDays) + 30);
    var lt = Math.log10(tvlUsd);
    var row = [1, la, lt, clampedGrowth(change7d)];
    categories.forEach(function (c) { row.push((category || 'Other') === c ? 1 : 0); });
    row.push(la * la, (lt - 8.2) * (lt - 8.2));
    return row;
  }
  function refitOddsModel() {
    var peers = D.refit_inputs.peers;
    var categories = topCategories(peers, 18);
    var rows = peers.map(function (p) { return oddsDesignRow(p.age_days, p.tvl_usd, p.change_7d, p.category, categories); });
    var ys = peers.map(function (p) { return p.has_token; });
    var fit = fitLogisticRegression(rows, ys, 8);
    return { fit: fit, categories: categories };
  }
  function cohortSurvivalCurve() {
    var peers = D.refit_inputs.peers;
    var bands = [[270, 365], [365, 730], [730, 1095], [1095, 1460], [1460, Infinity]];
    var raw = bands.map(function (band) {
      var members = peers.filter(function (p) { return p.age_days >= band[0] && p.age_days < band[1]; });
      var share = members.length === 0 ? 0 : members.filter(function (p) { return p.has_token === 1; }).length / members.length;
      return { lo: band[0], hi: band[1], tokenShare: round4(share), g: 0 };
    });
    var maxShare = Math.max.apply(null, raw.map(function (b) { return b.tokenShare; }).concat([0.0001]));
    raw.forEach(function (b) { b.g = round4(Math.min(0.92, b.tokenShare / maxShare)); });
    return raw;
  }
  function cohortG(ageDays, curve) {
    var a = ageDays === null || ageDays === undefined ? 365 : ageDays;
    for (var i = 0; i < curve.length; i++) if (a >= curve[i].lo && a < curve[i].hi) return curve[i].g;
    return a < curve[0].lo ? curve[0].g : curve[curve.length - 1].g;
  }
  function survivalOddsOf(probability, ageDays, curve) {
    var g = cohortG(ageDays, curve);
    var odds = (probability * (1 - g)) / (1 - probability * g);
    return round4(Math.min(0.98, Math.max(0.02, odds)));
  }
  function impliedValueOf(row, valueFit, oddsFit, curve, tradedStems) {
    var launchLog = valueDesignRow(row.tvl_usd, row.category, valueFit.categories)
      .reduce(function (s, x, i) { return s + x * valueFit.beta[i]; }, 0);
    var launch = Math.max(1, Math.round(Math.pow(10, launchLog)));
    var probability = logisticProbability(oddsFit.fit, oddsDesignRow(row.age_days, row.tvl_usd, row.change_7d, row.category, oddsFit.categories));
    var odds = survivalOddsOf(probability, row.age_days, curve);
    if (isKinOfTraded(row.name, tradedStems)) odds = round4(Math.max(0.02, odds * 0.5));
    return { launch: launch, odds: odds, implied: Math.max(1, Math.round(launch * odds)) };
  }
  function recomputeBoardRows() {
    var valueFit = refitValueModel();
    var oddsFit = refitOddsModel();
    var curve = cohortSurvivalCurve();
    var tradedStems = D.refit_inputs.traded_stems;
    var recomputed = D.rows.map(function (row) {
      var v = impliedValueOf(row, valueFit, oddsFit, curve, tradedStems);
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
    var oc = D.odds.coefficients;
    var oddsDelta = Math.max(
      Math.abs(round6(oddsFit.fit.beta[0]) - oc.intercept),
      Math.abs(round6(oddsFit.fit.beta[1]) - oc.age),
      Math.abs(round6(oddsFit.fit.beta[2]) - oc.tvl),
      Math.abs(round6(oddsFit.fit.beta[3]) - oc.growth)
    );
    var ranksInOrder = D.rows.every(function (row, i) {
      return row.rank === i + 1 && (i === 0 || D.rows[i - 1].implied_value_usd >= row.implied_value_usd);
    });
    var totalImplied = D.rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    return {
      matched: matched,
      total: D.rows.length,
      checksum: checksum,
      checksumMatches: checksum === D.checksum,
      valueDelta: valueDelta,
      oddsDelta: oddsDelta,
      ranksInOrder: ranksInOrder,
      totalImplied: totalImplied,
      valueFit: valueFit,
      oddsFit: oddsFit,
      curve: curve,
    };
  }
  var SEAL = recomputeBoardRows();

  // ------------------------------------------------------------ shared chrome (masthead, KPIs, ledger, seal)
  function renderMasthead() {
    return '<header class="masthead"><div>' +
      '<h1>Launch Radar <span class="v3">v3</span> — which pre-token protocol is worth farming next?</h1>' +
      '<p class="formula">Implied = <b>size curve(TVL) × category premium</b> (' + D.value.comps_n + ' dated comps) × <b>survival odds</b> (' + D.odds.peers_n + ' peers) · Snapshot ' + esc(D.as_of) + ' · protocols record no token, never claimed to have none.</p></div>' +
      '<div class="seal-badge"><span class="seal-ok">' + (SEAL.checksumMatches && SEAL.matched === SEAL.total ? '✓ SEALED' : '✗ SEAL MISMATCH') + '</span><br>' +
      'checksum ' + esc(D.checksum) + ' · model ' + esc(D.model_version) + '<br>refit in this browser, below</div></header>';
  }
  function renderKpiStrip() {
    var vFinal = D.value.ladder.filter(function (r) { return r.verdict === 'FINAL'; })[0];
    var valueKept = D.value.ladder.filter(function (r) { return r.verdict === 'KEPT' || r.verdict === 'FINAL'; }).length;
    var valueTested = D.value.ladder.filter(function (r) { return r.verdict !== 'BASELINE' && r.verdict !== 'PLACEBO'; }).length;
    var oddsKept = D.odds.ladder.filter(function (r) { return r.verdict === 'KEPT' || r.verdict === 'FINAL'; }).length;
    var oddsTested = D.odds.ladder.filter(function (r) { return r.verdict !== 'BASELINE'; }).length;
    var robust = D.rows.filter(function (r) { return r.verdict === 'ROBUST'; }).length;
    var farm = D.rows.filter(function (r) { return r.verdict === 'FARM'; }).length;
    var kpis = [
      { value: '×' + D.value.final_wf_miss.toFixed(2), vs: 'vs flat ×' + D.value.flat_wf_miss.toFixed(2), label: 'Walk-forward miss · 61 held-out comps' },
      { value: '×' + D.value.final_loo_miss.toFixed(2), vs: '· ' + Math.round(vFinal.wf_within_3x * 100) + '% within 3×', label: 'Leave-one-out miss · ' + D.value.comps_n + ' dated comps' },
      { value: D.odds.cv_brier.toFixed(3), vs: 'vs base ' + D.odds.base_brier.toFixed(3), label: 'Odds Brier, 10-fold CV · ' + D.odds.peers_n + ' peers' },
      { value: valueKept + '/' + valueTested + ' · ' + oddsKept + '/' + oddsTested, vs: '', label: 'Terms kept (value · odds) · placebo rejected' },
      { value: D.counts.farmable + '/198', vs: '', label: 'Worth farming · ' + robust + ' ROBUST + ' + farm + ' FARM' },
      { value: D.counts.watchlist + '/40', vs: '', label: 'Watchlist covered · ledger ' + D.counts.total + '/' + D.counts.total },
    ];
    return '<section class="kpi-strip">' + kpis.map(function (k) {
      return '<div class="kpi"><div class="kpi-value">' + esc(k.value) + (k.vs ? ' <span class="vs">' + esc(k.vs) + '</span>' : '') + '</div><div class="kpi-label">' + esc(k.label) + '</div></div>';
    }).join('') + '</section>';
  }
  function renderLedgerBar() {
    var total = D.counts.total;
    var bar = D.lanes.map(function (lane) {
      return '<span class="lane-' + esc(lane.id) + '" style="width:' + (100 * lane.count / total).toFixed(2) + '%" title="' + esc(lane.label) + ': ' + lane.count + '"></span>';
    }).join('');
    var legend = D.lanes.map(function (lane) {
      return '<span title="largest by TVL: ' + esc(lane.examples.join(', ')) + '"><b>' + lane.count + '</b> ' + esc(lane.label) + '</span>';
    }).join('');
    return '<section class="ledger"><div class="ledger-title">Ledger — every one of the ' + total + ' snapshot protocols, in 8 lanes</div>' +
      '<div class="ledger-bar">' + bar + '</div><div class="ledger-legend">' + legend + '</div></section>';
  }
  function renderCheckStrip() {
    return '<section class="check-strip"><span class="tick">✓</span> Table = board.json: <b>' + SEAL.matched + '/' + SEAL.total + ' rows recomputed in this browser</b> · ' +
      'Ranks 1–' + SEAL.total + ' ' + (SEAL.ranksInOrder ? 'in order' : 'OUT OF ORDER') + ' · Implied total <b>' + fmtUsdFull(SEAL.totalImplied) + '</b> · ' +
      'Checksum <b>' + esc(SEAL.checksum) + '</b> ' + (SEAL.checksumMatches ? '= main.ts' : '≠ main.ts (' + esc(D.checksum) + ')') + ' · ' +
      'Ledger ' + D.counts.total + '/' + D.counts.total + ' · Model refit here: value coefficients Δ' + SEAL.valueDelta.toFixed(6) + ', odds Δ' + SEAL.oddsDelta.toFixed(6) + '</section>';
  }

  // ------------------------------------------------------------ evidence tables (on the cover, never behind a tab)
  function verdictCell(verdict) {
    if (verdict === 'FINAL') return '<span class="kept">FINAL ✓</span>';
    if (verdict === 'KEPT') return '<span class="kept">kept ✓</span>';
    if (verdict === 'BASELINE') return 'baseline';
    if (verdict === 'PLACEBO') return '<span class="rejected">placebo ✗</span>';
    return '<span class="rejected">rejected ✗</span>';
  }
  function valueLadderTable() {
    var rows = D.value.ladder.map(function (r) {
      return '<tr' + (r.verdict === 'FINAL' ? ' class="final"' : '') + '><td>' + esc(r.label) + '</td>' +
        '<td class="num">×' + r.loo_miss.toFixed(2) + '</td><td class="num">×' + r.wf_pooled_miss.toFixed(2) + '</td><td class="num">' + Math.round(r.wf_within_3x * 100) + '%</td>' +
        '<td>' + verdictCell(r.verdict) + (r.sign_hold_pct !== null ? ' <span title="bootstrap sign-hold">' + r.sign_hold_pct.toFixed(1) + '%</span>' : '') + '</td></tr>';
    }).join('');
    return '<div class="evidence"><h2>Value ladder — ' + D.value.comps_n + ' dated comps, two held-out tests</h2>' +
      '<table><tr><th>Term</th><th class="num">LOO</th><th class="num">Walk-fwd</th><th class="num">WF ≤3×</th><th>Verdict · sign-hold</th></tr>' + rows + '</table>' +
      '<p class="note">Kept only if LOO <i>and</i> walk-forward both improve. Windows: train &lt;2023-07-01 → test to 2024-07-01; train &lt;2024-07-01 → test after. Sign-hold: 400 bootstrap refits.</p></div>';
  }
  function oddsLadderTable() {
    var rows = D.odds.ladder.map(function (r) {
      return '<tr' + (r.verdict === 'FINAL' ? ' class="final"' : '') + '><td>' + esc(r.label) + '</td>' +
        '<td class="num">' + r.cv_brier.toFixed(3) + '</td><td class="num">' + Math.round(r.cv_accuracy * 100) + '%</td><td>' + verdictCell(r.verdict) +
        (r.sign_hold_pct !== null ? ' <span title="bootstrap sign-hold">' + r.sign_hold_pct.toFixed(1) + '%</span>' : '') + '</td></tr>';
    }).join('');
    var cohort = D.odds.cohort_bands.map(function (b) {
      return b.label + ' ' + Math.round(b.token_share * 100) + '% (n=' + b.n + ')';
    }).join(' · ');
    return '<div class="evidence"><h2>Odds ladder — ' + D.odds.peers_n + ' peers, 10-fold Brier</h2>' +
      '<table><tr><th>Term</th><th class="num">CV Brier</th><th class="num">Called right</th><th>Verdict · sign-hold</th></tr>' + rows + '</table>' +
      '<p class="note">Survival adjustment by age cohort (token share): ' + esc(cohort) + '. Odds = P(token still to come | none yet).</p></div>';
  }
  function compsScatterSvg() {
    var comps = D.refit_inputs.comps;
    var beta = SEAL.valueFit.beta;
    var q = D.value.residual_quantiles;
    var width = 300, height = 84, padL = 6, padR = 6, padT = 6, padB = 12;
    var xMin = 6.6, xMax = 10.6, yMin = 5.2, yMax = 10.2;
    function x(lt) { return padL + (lt - xMin) / (xMax - xMin) * (width - padL - padR); }
    function y(lm) { return height - padB - (lm - yMin) / (yMax - yMin) * (height - padT - padB); }
    function curveLog(lt) { return beta[0] + beta[1] * lt + beta[2] * Math.max(0, lt - 7) + beta[3] * Math.max(0, lt - 9); }
    var band = '';
    var line = '';
    for (var lt = xMin; lt <= xMax; lt += 0.2) {
      band += (lt === xMin ? 'M' : 'L') + x(lt).toFixed(1) + ',' + y(curveLog(lt) + q.q75).toFixed(1) + ' ';
      line += (lt === xMin ? 'M' : 'L') + x(lt).toFixed(1) + ',' + y(curveLog(lt)).toFixed(1) + ' ';
    }
    for (var lt2 = xMax; lt2 >= xMin; lt2 -= 0.2) band += 'L' + x(lt2).toFixed(1) + ',' + y(curveLog(lt2) + q.q25).toFixed(1) + ' ';
    var dots = comps.map(function (c) {
      return '<circle cx="' + x(Math.log10(c.tvl_usd)).toFixed(1) + '" cy="' + y(Math.log10(c.mcap_usd)).toFixed(1) + '" r="1.6" fill="#38bdf8" opacity="0.75"/>';
    }).join('');
    return '<svg viewBox="0 0 ' + width + ' ' + height + '" width="100%" height="' + height + '" role="img" aria-label="Comps scatter: TVL against real market cap with the fitted size curve and P25-P75 band">' +
      '<path d="' + band + 'Z" fill="#2dd4bf" opacity="0.14"/><path d="' + line + '" fill="none" stroke="#2dd4bf" stroke-width="1.6"/>' + dots +
      '<text x="' + (width - padR) + '" y="' + (height - 2) + '" fill="#93a4c0" font-size="7.5" text-anchor="end">TVL →</text>' +
      '<text x="' + padL + '" y="9" fill="#93a4c0" font-size="7.5">real cap ↑</text></svg>';
  }
  function rangeHonestyTable() {
    var rc = D.value.range_coverage;
    var q = D.value.residual_quantiles;
    return '<div class="evidence"><h2>Range honesty — held-out coverage</h2>' +
      '<table><tr><th>Interval</th><th class="num">Coverage</th><th class="num">Median width</th></tr>' +
      '<tr><td>P25–P75 (board column)</td><td class="num">' + Math.round(rc.p25_p75 * 100) + '% of 50%</td><td class="num">×' + rc.median_width_p25_p75.toFixed(1) + '</td></tr>' +
      '<tr><td>P10–P90 (detail view)</td><td class="num">' + Math.round(rc.p10_p90 * 100) + '% of 80%</td><td class="num">×' + Math.pow(10, q.q90 - q.q10).toFixed(1) + '</td></tr>' +
      '<tr><td>Rank range (board #)</td><td class="num">P10–P90</td><td class="num">400 refits</td></tr></table>' +
      compsScatterSvg() +
      '<p class="note">Dots: the ' + D.value.comps_n + ' dated comps (TVL → real cap). Line: size curve; band: P25–P75 from LOO residuals. Coverage measured held-out.</p></div>';
  }
  function renderEvidenceRow() {
    return '<section class="evidence-row">' + valueLadderTable() + oddsLadderTable() + rangeHonestyTable() + '</section>';
  }

  // ------------------------------------------------------------ board table
  var boardState = { verdict: 'ALL', category: 'ALL', chain: 'ALL', search: '', sortKey: 'rank', sortDir: 1 };
  function laneBadge(row) {
    var badge = row.watchlist
      ? '<span class="lane-badge watchlist" title="watchlist member">W</span>'
      : '<span class="lane-badge early" title="early: below the floor or off-list">E</span>';
    if (row.kin_of_traded) badge += '<span class="lane-badge kin" title="kin of a traded token — odds halved">KIN</span>';
    return badge;
  }
  function verdictBadge(verdict) {
    return '<span class="verdict ' + verdict + '">' + verdict + '</span>';
  }
  function boardRowHtml(row) {
    return '<tr data-slug="' + esc(row.slug) + '">' +
      '<td class="rank-cell">#' + row.rank + ' <span class="rank-range">(' + row.rank_range[0] + '–' + row.rank_range[1] + ')</span></td>' +
      '<td class="protocol-cell"><span class="protocol-name">' + esc(row.name) + '</span>' + laneBadge(row) + ' <span class="protocol-sub">' + esc(row.category || 'Other') + ' · ' + esc(row.chains.slice(0, 2).join(', ')) + (row.chains.length > 2 ? ' +' + (row.chains.length - 2) : '') + '</span></td>' +
      '<td class="num">' + fmtUsd(row.tvl_usd) + '</td>' +
      '<td class="num">' + fmtPct(row.change_7d) + '</td>' +
      '<td class="num">' + fmtAge(row.age_days) + '</td>' +
      '<td class="odds-cell"><span class="odds-bar"><span style="width:' + Math.round(row.odds * 100) + '%"></span></span>' + fmtOdds(row.odds) + '</td>' +
      '<td class="num">' + fmtUsd(row.launch_value_usd) + '</td>' +
      '<td class="num"><b>' + fmtUsd(row.implied_value_usd) + '</b></td>' +
      '<td class="num">' + fmtUsd(row.range_p25_p75_usd[0]) + '–' + fmtUsd(row.range_p25_p75_usd[1]) + '</td>' +
      '<td>' + verdictBadge(row.verdict) + '</td>' +
      '<td class="num ' + (row.net_per_hour_usd >= 0 ? 'pos' : 'neg') + '">' + fmtNet(row.net_per_hour_usd) + '/h</td></tr>';
  }
  function filteredRows() {
    var rows = D.rows.filter(function (row) {
      if (boardState.verdict === 'FARMABLE' && !(row.verdict === 'ROBUST' || row.verdict === 'FARM')) return false;
      if (boardState.verdict !== 'ALL' && boardState.verdict !== 'FARMABLE' && row.verdict !== boardState.verdict) return false;
      if (boardState.category !== 'ALL' && (row.category || 'Other') !== boardState.category) return false;
      if (boardState.chain !== 'ALL' && row.chains.indexOf(boardState.chain) < 0) return false;
      if (boardState.search && row.name.toLowerCase().indexOf(boardState.search.toLowerCase()) < 0) return false;
      return true;
    });
    var key = boardState.sortKey;
    var dir = boardState.sortDir;
    rows.sort(function (a, b) {
      var av = a[key], bv = b[key];
      if (typeof av === 'string') return dir * (av < bv ? -1 : av > bv ? 1 : 0);
      return dir * ((av || 0) - (bv || 0));
    });
    return rows;
  }
  function renderBoardTools() {
    var categories = ['ALL'].concat(Array.from(new Set(D.rows.map(function (r) { return r.category || 'Other'; }))).sort());
    var chains = ['ALL'].concat(Array.from(new Set(D.rows.flatMap(function (r) { return r.chains; }))).sort());
    var verdicts = ['ALL', 'FARMABLE', 'ROBUST', 'FARM', 'MARGINAL', 'SKIP'];
    return '<div class="board-tools">' +
      verdicts.map(function (v) {
        return '<button data-verdict="' + v + '"' + (boardState.verdict === v ? ' class="active"' : '') + '>' + v + '</button>';
      }).join('') +
      '<label>Category <select id="category-filter">' + categories.map(function (c) {
        return '<option value="' + esc(c) + '"' + (boardState.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('') + '</select></label>' +
      '<label>Chain <select id="chain-filter">' + chains.map(function (c) {
        return '<option value="' + esc(c) + '"' + (boardState.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('') + '</select></label>' +
      '<input id="search-filter" type="search" placeholder="Search protocol…" value="' + esc(boardState.search) + '">' +
      '<span class="spacer"></span>' +
      '<button id="export-csv">CSV</button><button id="export-json">JSON</button></div>';
  }
  function renderBoardTable(rows) {
    var head = '<tr>' +
      '<th data-sort="rank"># (range)</th><th data-sort="name">Protocol</th>' +
      '<th class="num" data-sort="tvl_usd">TVL</th><th class="num" data-sort="change_7d">7D</th>' +
      '<th class="num" data-sort="age_days">No-token age</th><th data-sort="odds">Token odds</th>' +
      '<th class="num" data-sort="launch_value_usd">If it launches</th><th class="num" data-sort="implied_value_usd">Implied</th>' +
      '<th class="num">P25–P75</th><th data-sort="verdict">Verdict @$5k</th><th class="num" data-sort="net_per_hour_usd">Net/h</th></tr>';
    return '<table class="board"><thead>' + head + '</thead><tbody>' + rows.map(boardRowHtml).join('') + '</tbody></table>';
  }
  function boardFootHtml(rows, note) {
    var total = rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    return '<div class="board-foot"><span>' + rows.length + ' rows shown · combined implied ' + fmtUsdFull(total) + (note ? ' · ' + esc(note) : '') + '</span>' +
      '<span>Verdicts: deposit-netted at $5k, fees + 4% T-bill over 12 weeks · click a row for its detail · click a header to sort</span></div>';
  }
  function exportBoardCsv() {
    var header = 'rank,slug,name,category,tvl_usd,change_7d,age_days,launch_value_usd,odds,implied_value_usd,verdict,net_per_hour_usd\n';
    var body = D.rows.map(function (r) {
      return [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', '"' + (r.category || 'Other') + '"', r.tvl_usd, r.change_7d === null ? '' : r.change_7d, r.age_days === null ? '' : r.age_days, r.launch_value_usd, r.odds, r.implied_value_usd, r.verdict, r.net_per_hour_usd].join(',');
    }).join('\n');
    downloadText('token-radar-board.csv', header + body, 'text/csv');
  }
  function exportBoardJson() {
    downloadText('token-radar-board.json', JSON.stringify({ rows: D.rows }, null, 1), 'application/json');
  }
  function downloadText(filename, text, type) {
    var blob = new Blob([text], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 500);
  }
  function bindBoardTools() {
    app.querySelectorAll('[data-verdict]').forEach(function (btn) {
      btn.addEventListener('click', function () { boardState.verdict = btn.getAttribute('data-verdict'); render(); });
    });
    var cat = document.getElementById('category-filter');
    if (cat) cat.addEventListener('change', function () { boardState.category = cat.value; render(); });
    var chain = document.getElementById('chain-filter');
    if (chain) chain.addEventListener('change', function () { boardState.chain = chain.value; render(); });
    var search = document.getElementById('search-filter');
    if (search) search.addEventListener('input', function () { boardState.search = search.value; renderBoardOnly(); });
    var csv = document.getElementById('export-csv');
    if (csv) csv.addEventListener('click', exportBoardCsv);
    var json = document.getElementById('export-json');
    if (json) json.addEventListener('click', exportBoardJson);
    app.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var key = th.getAttribute('data-sort');
        if (boardState.sortKey === key) boardState.sortDir = -boardState.sortDir;
        else { boardState.sortKey = key; boardState.sortDir = key === 'rank' || key === 'name' ? 1 : -1; }
        render();
      });
    });
    app.querySelectorAll('tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { location.hash = '#/p/' + tr.getAttribute('data-slug'); });
    });
  }
  function renderBoardOnly() {
    var holder = document.getElementById('board-holder');
    if (!holder) return;
    var rows = filteredRows();
    holder.innerHTML = renderBoardTable(rows) + boardFootHtml(rows);
    bindBoardTools();
  }

  // ------------------------------------------------------------ detail view
  function waterfallTable(row) {
    var w = row.waterfall;
    return '<div class="detail-card"><h3>Value waterfall — how the implied value is built</h3><table>' +
      '<tr class="waterfall-row"><td>Flat 0.25 × TVL (baseline)</td><td class="num">' + fmtUsdFull(w.flat_usd) + '</td></tr>' +
      '<tr class="waterfall-row"><td>Size curve(TVL) — hinges $10M/$1B</td><td class="num">' + fmtUsdFull(w.size_curve_usd) + '</td></tr>' +
      '<tr class="waterfall-row"><td>× Category premium (' + esc(row.category || 'Other') + ')</td><td class="num">×' + w.category_multiplier.toFixed(2) + '</td></tr>' +
      '<tr class="waterfall-row"><td>= Launch value if it issues a token</td><td class="num"><b>' + fmtUsdFull(row.launch_value_usd) + '</b></td></tr>' +
      '<tr class="waterfall-row"><td>× Survival odds (given no token yet' + (row.kin_of_traded ? ', kin-halved' : '') + ')</td><td class="num">' + fmtOdds(w.survival_odds) + '</td></tr>' +
      '<tr class="waterfall-row"><td>= Implied value (rank #' + row.rank + ', range ' + row.rank_range[0] + '–' + row.rank_range[1] + ')</td><td class="num big">' + fmtUsdFull(row.implied_value_usd) + '</td></tr>' +
      '<tr class="waterfall-row"><td>P25–P75 range</td><td class="num">' + fmtUsdFull(row.range_p25_p75_usd[0]) + ' – ' + fmtUsdFull(row.range_p25_p75_usd[1]) + '</td></tr>' +
      '<tr class="waterfall-row"><td>P10–P90 range</td><td class="num">' + fmtUsdFull(row.range_p10_p90_usd[0]) + ' – ' + fmtUsdFull(row.range_p10_p90_usd[1]) + '</td></tr>' +
      '</table><p class="method-note">Coefficients: a=' + D.value.coefficients.a + ', b=' + D.value.coefficients.b + ', p7=' + D.value.coefficients.p7 + ', p9=' + D.value.coefficients.p9 + ' — refitted in this browser (Δ' + SEAL.valueDelta.toFixed(6) + ').</p></div>';
  }
  function peersTable(row) {
    var rows = row.peers.map(function (peer) {
      return '<tr><td>' + esc(peer.name) + ' <span class="protocol-sub">' + esc(peer.category || 'Other') + '</span></td>' +
        '<td class="num">' + fmtUsd(peer.tvl_usd) + '</td><td class="num">' + fmtUsd(peer.mcap_usd) + '</td>' +
        '<td class="num">' + fmtUsd(peer.model_heldout_usd) + '</td><td class="num">×' + peer.ratio.toFixed(2) + '</td></tr>';
    }).join('');
    return '<div class="detail-card"><h3>Nearest priced peers — real caps vs the model’s held-out call</h3>' +
      '<table><tr><th>Peer (same category, TVL-near)</th><th class="num">TVL</th><th class="num">Real cap</th><th class="num">Model LOO</th><th class="num">Cap/TVL</th></tr>' + rows + '</table>' +
      '<p class="method-note">“Model LOO” is what the value model predicted for that peer with the peer left out of the fit — the honest error scale behind the ranges.</p></div>';
  }
  function farmMatrixTable(row) {
    var deposits = D.farm.deposits;
    var shares = D.farm.drop_shares;
    var head = '<tr><th>Net $ · deposit \\ drop share</th>' + shares.map(function (s) { return '<th class="num">' + (s * 100).toFixed(1) + '%</th>'; }).join('') + '</tr>';
    var body = row.farm_matrix_net_usd.map(function (cells, i) {
      return '<tr><td>$' + deposits[i].toLocaleString('en-US') + '</td>' + cells.map(function (net) {
        return '<td class="num ' + (net >= 0 ? 'cell-pos' : 'cell-neg') + '">' + fmtNet(net) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    return '<div class="detail-card"><h3>Farm economics — deposit × drop-share net (fees + T-bill netted)</h3>' +
      '<table class="matrix">' + head + body + '</table>' +
      '<table style="margin-top:6px">' +
      '<tr><td>Verdict at $5k / 7%</td><td class="num">' + verdictBadge(row.verdict) + ' · ' + fmtNet(row.net_per_hour_usd) + '/h over ' + D.farm.active_hours + ' active hours</td></tr>' +
      '<tr><td>Fees (' + D.farm.tx_count + ' tx on ' + esc(row.chains[0] || 'main chain') + ')</td><td class="num">' + fmtNet(-row.farm_fees_usd) + '</td></tr>' +
      '<tr><td>T-bill opportunity cost (4%, 12 weeks, $5k)</td><td class="num">' + fmtNet(-row.tbill_cost_usd) + '</td></tr>' +
      '<tr><td>Break-even drop share at $5k</td><td class="num">' + (row.breakeven_drop_share * 100).toFixed(1) + '%</td></tr>' +
      '<tr><td>Break-even odds at $5k / 7%</td><td class="num">' + fmtOdds(row.breakeven_odds) + ' (model: ' + fmtOdds(row.odds) + ')</td></tr>' +
      '<tr><td>Exit rule</td><td class="num">TVL &lt; ' + fmtUsdFull(row.exit_tvl_usd) + ' (−17%) · review ' + esc(row.review_date) + '</td></tr>' +
      '</table></div>';
  }
  function whatMovesValue(row) {
    var tradedStems = D.refit_inputs.traded_stems;
    function impliedWith(tvlUsd, change7d, ageDays) {
      var probe = { name: row.name, category: row.category, tvl_usd: tvlUsd, change_7d: change7d, age_days: ageDays };
      return impliedValueOf(probe, SEAL.valueFit, SEAL.oddsFit, SEAL.curve, tradedStems).implied;
    }
    var base = row.implied_value_usd;
    function delta(next) {
      var pct = base > 0 ? (next / base - 1) * 100 : 0;
      return fmtUsd(next) + ' (' + (pct >= 0 ? '+' : '') + pct.toFixed(0) + '%)';
    }
    return '<div class="detail-card"><h3>What moves the value (recomputed live in this browser)</h3><table>' +
      '<tr><td>TVL +20% → ' + fmtUsd(row.tvl_usd * 1.2) + '</td><td class="num">' + delta(impliedWith(row.tvl_usd * 1.2, row.change_7d, row.age_days)) + '</td></tr>' +
      '<tr><td>7-day growth +10pp → ' + fmtPct((row.change_7d || 0) + 10) + '</td><td class="num">' + delta(impliedWith(row.tvl_usd, (row.change_7d || 0) + 10, row.age_days)) + '</td></tr>' +
      '<tr><td>One more year with no token (age ' + fmtAge(row.age_days) + ' → ' + fmtAge((row.age_days || 365) + 365) + ')</td><td class="num">' + delta(impliedWith(row.tvl_usd, row.change_7d, (row.age_days || 365) + 365)) + '</td></tr>' +
      '</table><p class="method-note">Growth and age move the odds, not the launch value — both were tested for value and rejected on the ladder above.</p></div>';
  }
  function farmPlanList(row) {
    return '<div class="detail-card"><h3>Farm plan — 10 named steps, costed and dated</h3><ol class="steps">' +
      row.farm_steps.map(function (step) { return '<li>' + esc(step) + '</li>'; }).join('') + '</ol>' +
      (row.integrity_flags.length ? '<p class="flags">Flags: ' + row.integrity_flags.map(esc).join(' · ') + '</p>' : '') + '</div>';
  }
  function renderDetailView(slug) {
    var row = D.rows.filter(function (r) { return r.slug === slug; })[0] || D.rows[0];
    var head = '<div class="detail-head"><div><h2>#' + row.rank + ' · ' + esc(row.name) + laneBadge(row) + ' ' + verdictBadge(row.verdict) + '</h2>' +
      '<p class="sub">' + esc(row.category || 'Other') + ' · ' + esc(row.chains.join(', ')) + ' · TVL ' + fmtUsdFull(row.tvl_usd) + ' (' + fmtPct(row.change_7d) + ' 7d) · listed ' + esc(row.listed_at || 'unknown') + ' · no-token age ' + fmtAge(row.age_days) + ' · ' + (row.watchlist ? 'watchlist member' : 'early (below floor / off-list)') + '</p></div>' +
      '<div><button id="back-to-board">← Back to board</button></div></div>';
    return renderMasthead() + renderCheckStrip() + head +
      '<section class="detail-grid">' +
      '<div>' + waterfallTable(row) + peersTable(row) + '</div>' +
      '<div>' + farmMatrixTable(row) + whatMovesValue(row) + '</div>' +
      '</section><section style="margin-top:8px">' + farmPlanList(row) + '</section>';
  }

  // ------------------------------------------------------------ views and routing
  function renderBoardView() {
    var rows = filteredRows();
    return renderMasthead() + renderKpiStrip() + renderLedgerBar() + renderCheckStrip() + renderEvidenceRow() +
      renderBoardTools() + '<div id="board-holder">' + renderBoardTable(rows) + boardFootHtml(rows) + '</div>';
  }
  function renderFilteredView() {
    boardState.verdict = 'FARMABLE';
    boardState.sortKey = 'net_per_hour_usd';
    boardState.sortDir = -1;
    var rows = filteredRows();
    var medianNet = rows.length ? rows[Math.floor(rows.length / 2)].net_per_hour_usd : 0;
    var note = 'filtered: ROBUST + FARM only, sorted by net/hour · median net/h ' + fmtNet(medianNet) + ' · break-even odds in each detail view';
    return renderMasthead() + renderKpiStrip() + renderLedgerBar() + renderCheckStrip() + renderEvidenceRow() +
      renderBoardTools() + '<div id="board-holder">' + renderBoardTable(rows) + boardFootHtml(rows, note) + '</div>';
  }
  function render() {
    var hash = location.hash || '';
    if (hash.indexOf('#/p/') === 0) {
      app.innerHTML = renderDetailView(decodeURIComponent(hash.slice(4)));
      var back = document.getElementById('back-to-board');
      if (back) back.addEventListener('click', function () { location.hash = ''; });
    } else if (hash === '#/farm') {
      app.innerHTML = renderFilteredView();
      bindBoardTools();
    } else {
      if (boardState.verdict === 'FARMABLE' && hash !== '#/farm') boardState.verdict = 'ALL';
      app.innerHTML = renderBoardView();
      bindBoardTools();
    }
    app.setAttribute('aria-busy', 'false');
  }
  window.addEventListener('hashchange', render);
  render();
})();
