// The token radar's model, v4: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and every
// other pre-token protocol the board rule keeps: 198 rows on this snapshot. A protocol is
// pre-token when its record carries no token (mcap_usd, gecko_id and symbol all null). The
// snapshot's 758 protocols are accounted for in 9 named lanes; nothing is silently dropped.
// No protocol name is ever special-cased: the same functions score every row.
//
// VALUE MODEL (fitted on dated priced comps only, terms kept on two held-out tests)
//   Comps: live-token protocols with mcap_usd > 0, tvl_usd > 0 and a known listed_at (95 on
//   this snapshot; 33 undated comps are set aside so every test can order comps in time).
//   log10(mcap) = a + b*log10(TVL) + p7*max(0,lt-7) + p9*max(0,lt-9)
//                 + category premium (ridge-shrunk dummy per top-10 category, lambda 20).
//   A term is kept only when leave-one-out AND walk-forward (two sequential windows:
//   train < 2023-07-01 -> test 2023-07-01..2024-07-01; train < 2024-07-01 -> test after)
//   both lower the median miss, and its sign holds in >= 90% of 400 bootstrap refits.
//   Chain count, 7-day growth and age are tested and rejected for value; a placebo control
//   (another comp's growth) must not help. Growth and age move to the odds model.
//
// LAUNCH ODDS (two-year odds from the peers' record, kept on two held-out tests)
//   Peers: dated protocols in board-eligible categories aged >= 270 days (351 on this
//   snapshot: each had at least nine months to launch). Logistic on age ln, TVL ln, clamped
//   7-day growth, category dummies (ridge lambda 8) and curvature, scored by Brier on two
//   held-out tests: 10-fold cross-validation AND a walk-forward (peers listed earlier
//   predict peers listed later, against the training base rate). A term is kept only when
//   both tests improve; a control (another peer's growth) must not help on either. The
//   board odds are two-year conditional odds: odds = (p(age+2y) - p(age)) / (1 - p(age)),
//   the fitted chance a peer like this one records a token within two more years, given it
//   has run this long with none. A ranked protocol above the floor that the watchlist
//   leaves out is off-list (DefiLlama names a parent whose token trades): its odds are
//   halved. A ranked protocol whose name stem matches a traded token's protocol is kin:
//   its odds are halved too (one halving at most; both rules are printed per row).
//
// RANGES (held-out, printed with their coverage)
//   P25-P75 and P10-P90 launch ranges come from the signed leave-one-out residuals of the
//   value model; the ladder prints the held-out coverage of each interval. Rank ranges are
//   the P10-P90 of each row's rank across 400 bootstrap refits of the value model.
//
// FARM ECONOMICS (deposit-netted, benchmarked, scarce verdicts)
//   Slice of a launch = launch value x drop share x deposit / (TVL + deposit). Expected
//   value = slice x odds. Fees use a stated per-chain table on the cheapest chain the
//   protocol lists (the plan routes there); the deposit's opportunity cost is a 4% T-bill
//   over the 12-week hold. Net = expected value - fees - T-bill cost.
//   Verdicts at the $5k deposit: ROBUST pays at half the drop share (3.5%) and at the P25
//   low-end launch value, FARM pays at the central 7% share, MARGINAL pays only at 14% or
//   a $10k deposit, SKIP never.
//   Each row also carries its break-even drop share and break-even odds, a 3x3 deposit x
//   drop-share net matrix, and a 10-step plan (Verify, Fund, Test, Enter, Risk, Deepen,
//   Cadence, Exit rule, Claim, Record) with a dated exit rule: leave if TVL prints 17%
//   below the snapshot print, review at as_of + 84 days.
//
// SEAL (the page proves it agrees with the program)
//   The board checksum is FNV-1a over "slug|implied|odds" lines in rank order. The
//   dashboard refits both models in the browser from the comps and peers embedded in
//   data.js, recomputes every row, and prints the match count and checksum beside the
//   program's. Coefficients are rounded to 6 decimals before use, so the printed constants
//   reproduce the board exactly. All randomness is a seeded mulberry32: two runs of this
//   program write the same bytes.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'v4';
export const BASELINE_MULTIPLE = 0.25;
export const EXPECTED_BOARD_SIZE = 198;
export const BOOTSTRAP_SEED = 20261202;
export const BOOTSTRAP_REFITS = 400;
export const CATEGORY_RIDGE_LAMBDA = 20;
export const ODDS_RIDGE_LAMBDA = 8;
export const PEER_MIN_AGE_DAYS = 270;
export const KIN_ODDS_MULTIPLIER = 0.5;
export const OFF_LIST_ODDS_MULTIPLIER = 0.5;
export const ODDS_HORIZON_DAYS = 730;
/** Transactions per farm step, in plan order; the sum is FARM_TX_COUNT (the fee basis). */
export const STEP_TX_COUNTS = [0, 1, 2, 1, 1, 1, 6, 1, 1, 0] as const;
export const STEP_DAY_LABELS = ['Day 0', 'Day 0', 'Day 1', 'Day 1', 'Day 2', 'Day 3', 'Weeks 1–12', 'Weekly', 'Day 84+', 'Day 0'] as const;
export const DEPOSIT_SCENARIOS_USD = [1000, 5000, 10000] as const;
export const DROP_SHARE_SCENARIOS = [0.035, 0.07, 0.14] as const;
export const HOLD_DAYS = 84;
export const TBILL_RATE = 0.04;
export const FARM_TX_COUNT = 14;
export const FARM_ACTIVE_HOURS = 3.5;

/** Stated planning fee per transaction by main chain (assumptions, printed on the page). */
export const FEE_PER_TX_USD: Record<string, number> = {
  Ethereum: 4.5,
  Base: 0.12,
  Arbitrum: 0.12,
  Optimism: 0.12,
  Solana: 0.02,
  'BNB Chain': 0.08,
  Binance: 0.08,
  Polygon: 0.03,
  Avalanche: 0.06,
  Sui: 0.03,
  Aptos: 0.02,
};
export const FEE_PER_TX_DEFAULT_USD = 0.25;

/** One priced peer shown in a detail view: a real comp, its cap, and the model's held-out call. */
export interface PricedPeer {
  name: string;
  slug: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  model_heldout_usd: number;
  ratio: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  lane: 'watchlist' | 'off-list' | 'early';
  watchlist: boolean;
  kin_of_traded: boolean;
  plan_name: string;
  slice_usd: number;
  costs_usd: number;
  launch_value_usd: number;
  odds: number;
  implied_value_usd: number;
  range_p25_p75_usd: [number, number];
  range_p10_p90_usd: [number, number];
  rank_range: [number, number];
  waterfall: { flat_usd: number; size_curve_usd: number; category_multiplier: number; survival_odds: number };
  peers: PricedPeer[];
  farm_matrix_net_usd: number[][];
  verdict: 'ROBUST' | 'FARM' | 'MARGINAL' | 'SKIP';
  net_per_hour_usd: number;
  farm_fees_usd: number;
  tbill_cost_usd: number;
  breakeven_drop_share: number;
  breakeven_odds: number;
  exit_tvl_usd: number;
  review_date: string;
  farm_steps: string[];
  integrity_flags: string[];
}

/** One accounting lane of the 758-protocol ledger. */
export interface LedgerLane {
  id: string;
  label: string;
  count: number;
  examples: string[];
}

/** One row of the value term ladder. */
export interface ValueLadderRow {
  spec: string;
  label: string;
  loo_miss: number;
  loo_within_3x: number;
  wf_window1_miss: number;
  wf_window2_miss: number;
  wf_pooled_miss: number;
  wf_within_3x: number;
  sign_hold_pct: number | null;
  verdict: 'BASELINE' | 'KEPT' | 'REJECTED' | 'PLACEBO' | 'FINAL';
  note: string;
}

/** One row of the odds term ladder. */
export interface OddsLadderRow {
  spec: string;
  label: string;
  cv_brier: number;
  cv_accuracy: number;
  wf_brier: number;
  wf_accuracy: number;
  sign_hold_pct: number | null;
  verdict: 'BASELINE' | 'KEPT' | 'REJECTED' | 'FINAL' | 'PLACEBO';
  note: string;
}

/** Everything the dashboard needs: board, lanes, ladders, coefficients and refit inputs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  checksum: string;
  total_implied_usd: number;
  counts: { total: number; ranked: number; watchlist: number; comps: number; peers: number; farmable: number };
  lanes: LedgerLane[];
  never_ranked: { name: string; tvl_usd: number }[];
  value: {
    comps_n: number;
    coefficients: { a: number; b: number; p7: number; p9: number };
    coefficient_se: { a: number; b: number; p7: number; p9: number };
    launch_at_100m_usd: number;
    anchor_se_log10: number;
    category_premiums: Record<string, number>;
    ladder: ValueLadderRow[];
    flat_wf_miss: number;
    final_wf_miss: number;
    final_loo_miss: number;
    range_coverage: { p25_p75: number; p10_p90: number; median_width_p25_p75: number };
    residual_quantiles: { q10: number; q25: number; q75: number; q90: number };
  };
  odds: {
    peers_n: number;
    base_rate: number;
    cv_brier: number;
    base_brier: number;
    wf_brier: number;
    wf_base_brier: number;
    horizon_days: number;
    final_spec: string;
    ladder: OddsLadderRow[];
    cohort_bands: { label: string; n: number; token_share: number }[];
    beta: number[];
    category_shares: Record<string, number>;
    standardization: { means: number[]; sds: number[] };
  };
  farm: { deposits: number[]; drop_shares: number[]; hold_days: number; tbill_rate: number; fee_table: Record<string, number>; fee_default: number; tx_count: number; active_hours: number };
  rows: BoardRow[];
  refit_inputs: {
    comps: { slug: string; tvl_usd: number; category: string | null; mcap_usd: number }[];
    peers: { slug: string; tvl_usd: number; change_7d: number | null; category: string | null; age_days: number; has_token: number }[];
    traded_stems: string[];
  };
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const round3 = (n: number): number => Math.round(n * 1000) / 1000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** Deterministic mulberry32 stream: every bootstrap in this file draws from one seeded sequence. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A calendar date `days` after `asOf`, as an ISO day string. */
export function addDays(asOf: string, days: number): string {
  const t = Date.parse(`${asOf}T00:00:00Z`) + days * DAY_MS;
  return new Date(t).toISOString().slice(0, 10);
}

/** The median of a list of numbers. */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The q-quantile of a list of numbers, linear interpolation between closest ranks. */
export function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** FNV-1a 32-bit hash of a string, as 8 hex digits: the board seal. */
export function fnv1aHex(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** The board checksum: FNV-1a over "slug|implied|odds" lines in rank order. */
export function boardChecksum(rows: { slug: string; implied_value_usd: number; odds: number }[]): string {
  return fnv1aHex(rows.map((r) => `${r.slug}|${r.implied_value_usd}|${r.odds.toFixed(4)}`).join('\n'));
}

// ---------------------------------------------------------------- board rule and lanes

const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_STAKED_NAME = /\b(wrapped|staked|staking)\b/i;
export const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange product or versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED_NAME.test(p.name)) return false;
  if (WRAPPED_STAKED_NAME.test(p.name)) return false;
  return !EXCHANGE_PREFIXES.some((prefix) => p.name.startsWith(prefix));
}

/** The name stem used by the kin rule: first word, letters only, lowercased. */
export function nameStem(name: string): string {
  return (name.split(/\s+/)[0] ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Stems of traded-token protocols: a ranked row sharing one is kin of a token that already trades. */
export function tradedNameStems(snapshot: Snapshot): Set<string> {
  const stems = new Set<string>();
  for (const p of snapshot.protocols) if (!isPreToken(p)) stems.add(nameStem(p.name));
  return stems;
}

/**
 * The kin rule: a ranked protocol is kin of a traded token when its name stem equals a
 * traded protocol's stem, or one stem is a prefix of the other (both at least 4 letters:
 * YieldFi extends Yield, Chain Fusion extends Chain). Kin odds are halved, never hidden.
 */
export function isKinOfTraded(p: SnapshotProtocol, tradedStems: Set<string>): boolean {
  const stem = nameStem(p.name);
  if (stem === '') return false;
  if (tradedStems.has(stem)) return true;
  for (const liveStem of tradedStems) {
    if (liveStem.length >= 4 && stem.length >= 4 && (stem.startsWith(liveStem) || liveStem.startsWith(stem))) return true;
  }
  return false;
}

/** The 9-lane ledger accounting for every protocol in the snapshot. */
export function ledgerLanes(snapshot: Snapshot): LedgerLane[] {
  const watchlist = new Set(snapshot.watchlist);
  const ranked = snapshot.protocols.filter(isRankable);
  const offList = ranked.filter((p) => !watchlist.has(p.slug) && p.tvl_usd >= snapshot.floor_usd);
  const early = ranked.filter((p) => !watchlist.has(p.slug) && p.tvl_usd < snapshot.floor_usd);
  const pricedComps = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const tokenNoCap = snapshot.protocols.filter((p) => !isPreToken(p) && !(p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0));
  const preExcluded = snapshot.protocols.filter((p) => isPreToken(p) && !isRankable(p));
  const bridges = preExcluded.filter((p) => p.category === 'Bridge' || p.category === 'Canonical Bridge');
  const staking = preExcluded.filter((p) => p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC');
  const cex = preExcluded.filter((p) => p.category === 'CEX');
  const rest = preExcluded.filter((p) => !bridges.includes(p) && !staking.includes(p) && !cex.includes(p));
  const topNames = (rows: SnapshotProtocol[]): string[] => [...rows].sort((a, b) => b.tvl_usd - a.tvl_usd).slice(0, 2).map((p) => p.name);
  return [
    { id: 'ranked-watchlist', label: 'Ranked · watchlist', count: ranked.filter((p) => watchlist.has(p.slug)).length, examples: topNames(ranked.filter((p) => watchlist.has(p.slug))) },
    { id: 'ranked-off-list', label: 'Ranked off-list', count: offList.length, examples: topNames(offList) },
    { id: 'ranked-early', label: 'Ranked early', count: early.length, examples: topNames(early) },
    { id: 'priced-comps', label: 'Priced comps', count: pricedComps.length, examples: topNames(pricedComps) },
    { id: 'token-no-cap', label: 'Token, no cap', count: tokenNoCap.length, examples: topNames(tokenNoCap) },
    { id: 'out-bridge', label: 'Out · bridge', count: bridges.length, examples: topNames(bridges) },
    { id: 'out-staking', label: 'Out · staking', count: staking.length, examples: topNames(staking) },
    { id: 'out-cex', label: 'Out · CEX', count: cex.length, examples: topNames(cex) },
    { id: 'out-versioned', label: 'Out · versioned/wrapped', count: rest.length, examples: topNames(rest) },
  ];
}

// ---------------------------------------------------------------- linear algebra (small, exact)

/** Solves a square linear system by Gaussian elimination with partial pivoting; null when singular. */
export function solveLinearSystem(matrix: number[][], vector: number[]): number[] | null {
  const k = vector.length;
  const m = matrix.map((row, i) => [...row, vector[i]!]);
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[piv]![c]!)) piv = r;
    if (Math.abs(m[piv]![c]!) < 1e-12) return null;
    const tmp = m[c]!;
    m[c] = m[piv]!;
    m[piv] = tmp;
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = m[r]![c]! / m[c]![c]!;
      for (let j = c; j <= k; j++) m[r]![j]! -= f * m[c]![j]!;
    }
  }
  return m.map((row, i) => row[k]! / row[i]!);
}

/** Ridge regression: solves (X'X + diag(penalties)) beta = X'y. X rows already carry the intercept. */
export function fitRidgeRegression(rows: number[][], ys: number[], penalties: number[]): number[] | null {
  const k = rows.length > 0 ? rows[0]!.length : 0;
  if (k === 0 || rows.length < k) return null;
  const a: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const b: number[] = new Array<number>(k).fill(0);
  for (let r = 0; r < rows.length; r++) {
    const v = rows[r]!;
    for (let i = 0; i < k; i++) {
      b[i]! += v[i]! * ys[r]!;
      for (let j = 0; j < k; j++) a[i]![j]! += v[i]! * v[j]!;
    }
  }
  for (let i = 0; i < k; i++) a[i]![i]! += penalties[i] ?? 0;
  return solveLinearSystem(a, b);
}

/** Ridge logistic regression by Newton iterations on standardized features; returns raw-space predictor parts. */
export function fitLogisticRegression(
  rows: number[][],
  ys: number[],
  lambda: number,
): { beta: number[]; means: number[]; sds: number[] } | null {
  const k = rows.length > 0 ? rows[0]!.length : 0;
  if (k === 0 || rows.length < k + 5) return null;
  const means: number[] = [];
  const sds: number[] = [];
  for (let j = 1; j < k; j++) {
    const col = rows.map((r) => r[j]!);
    const mean = col.reduce((s, x) => s + x, 0) / col.length;
    const sd = Math.sqrt(col.reduce((s, x) => s + (x - mean) * (x - mean), 0) / col.length) || 1;
    means.push(mean);
    sds.push(sd);
  }
  const xs = rows.map((r) => [1, ...r.slice(1).map((x, j) => (x - means[j]!) / sds[j]!)]);
  let beta: number[] = new Array<number>(k).fill(0);
  for (let iter = 0; iter < 100; iter++) {
    const grad: number[] = new Array<number>(k).fill(0);
    const hess: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    for (let r = 0; r < xs.length; r++) {
      const z = xs[r]!.reduce((s, x, j) => s + x * beta[j]!, 0);
      const p = 1 / (1 + Math.exp(-z));
      const w = Math.max(p * (1 - p), 1e-9);
      for (let i = 0; i < k; i++) {
        grad[i]! += xs[r]![i]! * (ys[r]! - p);
        for (let j = 0; j < k; j++) hess[i]![j]! += xs[r]![i]! * xs[r]![j]! * w;
      }
    }
    for (let i = 1; i < k; i++) {
      grad[i]! -= lambda * beta[i]!;
      hess[i]![i]! += lambda;
    }
    const step = solveLinearSystem(hess, grad);
    if (step === null) return null;
    beta = beta.map((b, i) => b + step[i]!);
    if (Math.max(...step.map((s) => Math.abs(s))) < 1e-9) break;
  }
  return { beta, means, sds };
}

/** Logistic probability of a raw feature row under a fitted standardized model. */
export function logisticProbability(fit: { beta: number[]; means: number[]; sds: number[] }, row: number[]): number {
  const z = fit.beta[0]! + row.slice(1).reduce((s, x, j) => s + ((x - fit.means[j]!) / fit.sds[j]!) * fit.beta[j + 1]!, 0);
  return 1 / (1 + Math.exp(-z));
}

// ---------------------------------------------------------------- value model: dated comps and the term ladder

/** The dated priced comps: live-token protocols with a positive cap, positive TVL and a listing date. */
export function datedPricedComps(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.listed_at !== null)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
}

/** The 7-day growth feature: change_7d clamped to +/-30%, as a fraction (missing counts as 0). */
export function clampedGrowth(p: SnapshotProtocol): number {
  const raw = typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0;
  return Math.min(30, Math.max(-30, raw)) / 100;
}

/** Candidate value specs, in ladder order. Each adds one term family to the previous kept spec. */
export type ValueSpecName = 'flat' | 'size' | 'size-curve' | 'size-curve-category' | 'plus-chain' | 'plus-growth' | 'plus-age' | 'placebo';
export const VALUE_SPECS: { name: ValueSpecName; label: string }[] = [
  { name: 'flat', label: 'Flat 0.25 x TVL (baseline)' },
  { name: 'size', label: 'Size log-log' },
  { name: 'size-curve', label: 'Size curve (hinges at $10M/$1B)' },
  { name: 'size-curve-category', label: 'Size curve + category premium (ridge)' },
  { name: 'plus-chain', label: '… + chain-count ln' },
  { name: 'plus-growth', label: '… + 7-day growth' },
  { name: 'plus-age', label: '… + age ln' },
  { name: 'placebo', label: 'Placebo: another comp’s growth (10 rotations)' },
];

/** The ten most common categories among `train` (count desc, name asc for ties). */
export function topCategories(train: SnapshotProtocol[], n = 10): string[] {
  const counts = new Map<string, number>();
  for (const p of train) counts.set(p.category ?? 'Other', (counts.get(p.category ?? 'Other') ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n).map(([c]) => c);
}

/** One value spec's design row for a protocol. `placeboGrowth` feeds the placebo control only. */
export function valueDesignRow(spec: ValueSpecName, p: SnapshotProtocol, categories: string[], asOf: string, placeboGrowth = 0): number[] {
  const lt = Math.log10(p.tvl_usd);
  const row: number[] = [1, lt];
  if (spec === 'size') return row;
  row.push(Math.max(0, lt - 7), Math.max(0, lt - 9));
  if (spec === 'size-curve') return row;
  for (const c of categories) row.push((p.category ?? 'Other') === c ? 1 : 0);
  if (spec === 'plus-chain') row.push(Math.log10(p.chains.length + 1));
  if (spec === 'plus-growth') row.push(clampedGrowth(p));
  if (spec === 'plus-age') row.push(Math.log10((ageDays(asOf, p.listed_at) ?? 365) + 30));
  if (spec === 'placebo') row.push(placeboGrowth);
  return row;
}

/** Ridge penalties per design column: intercept free, size slope nearly free, category block shrunk. */
export function valuePenalties(spec: ValueSpecName, categories: string[]): number[] {
  const pens: number[] = [0, 0.01];
  if (spec === 'size') return pens;
  pens.push(0.5, 0.5);
  if (spec === 'size-curve') return pens;
  for (let i = 0; i < categories.length; i++) pens.push(CATEGORY_RIDGE_LAMBDA);
  if (spec === 'plus-chain' || spec === 'plus-growth' || spec === 'plus-age' || spec === 'placebo') pens.push(0.5);
  return pens;
}

/** A fitted value spec: predicts log10(mcap) for any protocol. */
export interface FittedValueSpec {
  beta: number[];
  categories: string[];
  predictLog: (p: SnapshotProtocol) => number;
}

/** Fits one value spec on `train`. The placebo reads each row's growth from the next comp by slug. */
export function fitValueSpec(spec: ValueSpecName, train: SnapshotProtocol[], asOf: string, placeboRotation = 1): FittedValueSpec | null {
  if (spec === 'flat') {
    return { beta: [], categories: [], predictLog: (p) => Math.log10(BASELINE_MULTIPLE * p.tvl_usd) };
  }
  const categories = spec === 'size' || spec === 'size-curve' ? [] : topCategories(train);
  const bySlug = [...train].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const placeboOf = new Map<string, number>();
  bySlug.forEach((p, i) => placeboOf.set(p.slug, clampedGrowth(bySlug[(i + placeboRotation) % bySlug.length]!)));
  const rows = train.map((p) => valueDesignRow(spec, p, categories, asOf, placeboOf.get(p.slug) ?? 0));
  const ys = train.map((p) => Math.log10(p.mcap_usd as number));
  const beta = fitRidgeRegression(rows, ys, valuePenalties(spec, categories));
  if (beta === null) return null;
  return {
    beta,
    categories,
    predictLog: (p) => valueDesignRow(spec, p, categories, asOf, placeboOf.get(p.slug) ?? 0).reduce((s, x, i) => s + x * beta[i]!, 0),
  };
}

/** Median miss (as a multiple) and within-3x share of absolute log10 errors. */
export function missSummary(errors: number[]): { miss: number; within3x: number } {
  return { miss: round3(10 ** median(errors)), within3x: round4(errors.filter((e) => e <= Math.log10(3)).length / errors.length) };
}

/** Absolute log10 errors of a fitted spec over `data`. */
export function valueErrors(fit: FittedValueSpec, data: SnapshotProtocol[]): number[] {
  return data.map((p) => Math.abs(Math.log10(p.mcap_usd as number) - fit.predictLog(p)));
}

/** Leave-one-out errors of a value spec over the dated comps. */
export function leaveOneOutErrors(spec: ValueSpecName, comps: SnapshotProtocol[], asOf: string): number[] {
  // The placebo control pools 10 deterministic rotations of another comp's growth, so one
  // lucky rotation cannot fake a signal.
  const rotations = spec === 'placebo' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] : [1];
  const errors: number[] = [];
  for (const rotation of rotations) {
    for (let i = 0; i < comps.length; i++) {
      const train = comps.filter((_, j) => j !== i);
      const fit = fitValueSpec(spec, train, asOf, rotation);
      if (fit === null) continue;
      errors.push(valueErrors(fit, [comps[i]!])[0]!);
    }
  }
  return errors;
}

/** The two walk-forward windows: train strictly before each window, test inside it. */
export const WALK_FORWARD_WINDOWS: [string, string][] = [
  ['2023-07-01', '2024-07-01'],
  ['2024-07-01', '9999-01-01'],
];

/** Walk-forward errors per window and pooled, for one value spec. */
export function walkForwardErrors(spec: ValueSpecName, comps: SnapshotProtocol[], asOf: string): { perWindow: number[][]; pooled: number[] } {
  const perWindow: number[][] = [];
  const pooled: number[] = [];
  const rotations = spec === 'placebo' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] : [1];
  for (const [lo, hi] of WALK_FORWARD_WINDOWS) {
    const train = comps.filter((p) => (p.listed_at as string) < lo);
    const test = comps.filter((p) => (p.listed_at as string) >= lo && (p.listed_at as string) < hi);
    const errors: number[] = [];
    for (const rotation of rotations) {
      const fit = fitValueSpec(spec, train, asOf, rotation);
      if (fit !== null) errors.push(...valueErrors(fit, test));
    }
    perWindow.push(errors);
    pooled.push(...errors);
  }
  return { perWindow, pooled };
}

/**
 * Bootstrap sign-hold of the final value spec: 400 resampled refits; for the three hinge
 * coefficients, the share keeping the full-fit sign; for the category block, the mean sign
 * agreement across categories with a material full-fit premium.
 */
export function valueBootstrapSignHold(comps: SnapshotProtocol[], asOf: string, random: () => number): { hingePct: number; categoryPct: number; refits: FittedValueSpec[] } {
  const full = fitValueSpec('size-curve-category', comps, asOf);
  if (full === null) throw new SnapshotError('the final value spec could not be fitted');
  const refits: FittedValueSpec[] = [];
  const hingeHolds = [0, 0];
  let hingeRefits = 0;
  let categoryAgreementSum = 0;
  let categoryCount = 0;
  const material = full.categories.map((_, i) => Math.abs(full.beta[4 + i]!) >= 0.08);
  for (let b = 0; b < BOOTSTRAP_REFITS; b++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < comps.length; i++) sample.push(comps[Math.floor(random() * comps.length)]!);
    const fit = fitValueSpec('size-curve-category', sample, asOf);
    if (fit === null) continue;
    refits.push(fit);
    hingeRefits++;
    for (const idx of [2, 3]) {
      if (Math.sign(fit.beta[idx]!) === Math.sign(full.beta[idx]!)) hingeHolds[idx - 2]!++;
    }
    let agree = 0;
    let total = 0;
    full.categories.forEach((cat, i) => {
      if (!material[i]) return;
      const j = fit.categories.indexOf(cat);
      if (j < 0) return;
      total++;
      if (Math.sign(fit.beta[4 + j]!) === Math.sign(full.beta[4 + i]!)) agree++;
    });
    if (total > 0) {
      categoryAgreementSum += agree / total;
      categoryCount++;
    }
  }
  return {
    hingePct: round2((Math.min(...hingeHolds) / Math.max(1, hingeRefits)) * 100),
    categoryPct: round2((categoryAgreementSum / Math.max(1, categoryCount)) * 100),
    refits,
  };
}

/** The full value ladder: every spec's held-out numbers and keep/reject verdicts. */
export function buildValueLadder(snapshot: Snapshot, comps: SnapshotProtocol[], signHold: { hingePct: number; categoryPct: number }): ValueLadderRow[] {
  const rows: ValueLadderRow[] = [];
  const stats = new Map<ValueSpecName, { loo: { miss: number; within3x: number }; wf: { miss: number; within3x: number }; w1: number; w2: number }>();
  for (const { name } of VALUE_SPECS) {
    const loo = missSummary(leaveOneOutErrors(name, comps, snapshot.as_of));
    const wf = walkForwardErrors(name, comps, snapshot.as_of);
    stats.set(name, {
      loo,
      wf: missSummary(wf.pooled),
      w1: missSummary(wf.perWindow[0]!).miss,
      w2: missSummary(wf.perWindow[1]!).miss,
    });
  }
  const beatsBoth = (a: ValueSpecName, b: ValueSpecName): boolean =>
    stats.get(a)!.loo.miss < stats.get(b)!.loo.miss && stats.get(a)!.wf.miss < stats.get(b)!.wf.miss;
  const curveKept = beatsBoth('size-curve', 'size');
  const categoryKept = beatsBoth('size-curve-category', 'size-curve');
  for (const { name, label } of VALUE_SPECS) {
    const s = stats.get(name)!;
    let verdict: ValueLadderRow['verdict'] = 'REJECTED';
    let note = '';
    let signHoldPct: number | null = null;
    if (name === 'flat') {
      verdict = 'BASELINE';
      note = 'the starter’s flat multiple; every kept term must beat it held-out';
    } else if (name === 'size') {
      verdict = 'KEPT';
      note = 'reference fit every other term is judged against';
    } else if (name === 'size-curve') {
      verdict = curveKept ? 'KEPT' : 'REJECTED';
      signHoldPct = signHold.hingePct;
      note = curveKept
        ? `kept: LOO x${s.loo.miss} and walk-forward x${s.wf.miss} both beat the plain size fit; hinge signs hold in ${signHold.hingePct}% of ${BOOTSTRAP_REFITS} bootstrap refits`
        : 'rejected: does not beat the plain size fit on both held-out tests';
    } else if (name === 'size-curve-category') {
      verdict = categoryKept ? 'FINAL' : 'REJECTED';
      signHoldPct = signHold.categoryPct;
      note = categoryKept
        ? `final value model: category premiums (ridge lambda ${CATEGORY_RIDGE_LAMBDA}) keep their sign in ${signHold.categoryPct}% of bootstrap refits`
        : 'rejected: category premiums do not survive both held-out tests';
    } else if (name === 'placebo') {
      verdict = 'PLACEBO';
      note = beatsBoth('placebo', 'size-curve-category')
        ? 'placebo helps on both tests — a warning sign, reported as measured'
        : 'placebo control: another comp’s growth does not help, as it must not';
    } else {
      const kept = beatsBoth(name, 'size-curve-category');
      verdict = kept ? 'KEPT' : 'REJECTED';
      note = kept
        ? 'kept: beats the final spec on both held-out tests'
        : `rejected for value: LOO x${s.loo.miss} / walk-forward x${s.wf.miss} does not beat the final spec on both tests`;
    }
    rows.push({
      spec: name,
      label,
      loo_miss: s.loo.miss,
      loo_within_3x: s.loo.within3x,
      wf_window1_miss: s.w1,
      wf_window2_miss: s.w2,
      wf_pooled_miss: s.wf.miss,
      wf_within_3x: s.wf.within3x,
      sign_hold_pct: signHoldPct,
      verdict,
      note,
    });
  }
  return rows;
}

// ---------------------------------------------------------------- launch odds: logistic survival model

/** The odds peers: dated protocols in board-eligible categories, old enough to have launched. */
export function oddsPeers(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols
    .filter((p) => {
      if (p.listed_at === null) return false;
      if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
      const age = ageDays(snapshot.as_of, p.listed_at);
      return age !== null && age >= PEER_MIN_AGE_DAYS;
    })
    .sort((a, b) => (a.slug < b.slug ? -1 : 1));
}

/** Candidate odds specs, in ladder order. */
export type OddsSpecName = 'base-rate' | 'age' | 'age-tvl' | 'age-tvl-growth' | 'plus-category-share' | 'plus-curvature' | 'plus-chain';
export const ODDS_SPECS: { name: OddsSpecName; label: string }[] = [
  { name: 'base-rate', label: 'Constant base rate (baseline)' },
  { name: 'age', label: 'Age, ln(1 + years listed)' },
  { name: 'age-tvl', label: '… + size, ln TVL' },
  { name: 'age-tvl-growth', label: '… + 7-day TVL growth' },
  { name: 'plus-category-share', label: '… + category token-share (shrunk)' },
  { name: 'plus-curvature', label: '… + age/size curvature' },
  { name: 'plus-chain', label: '… + chain-count ln' },
];

/** Pseudo-observations shrinking each category's token share toward the peers' base rate. */
export const CATEGORY_SHARE_PSEUDO = 50;

/**
 * A category's shrunk token share among training peers: (tokens + 20 × base) / (n + 20).
 * One feature per protocol (its own category's share), so the odds model reads the peers'
 * record by category without eighteen sparse dummies. Unknown categories read the base rate.
 */
export function categoryTokenShare(train: SnapshotProtocol[], category: string | null): number {
  const base = train.length === 0 ? 0.5 : train.filter((p) => !isPreToken(p)).length / train.length;
  const members = train.filter((p) => (p.category ?? 'Other') === (category ?? 'Other'));
  if (members.length === 0) return round4(base);
  const tokens = members.filter((p) => !isPreToken(p)).length;
  return round4((tokens + CATEGORY_SHARE_PSEUDO * base) / (members.length + CATEGORY_SHARE_PSEUDO));
}

/**
 * One odds spec's design row: [1, age, tvl, growth, category share, age², tvl², chain] subset
 * by spec. `shareOf` reads a protocol's shrunk category token-share from the training peers;
 * `ageOverride` evaluates the row at a different no-token age (the two-year odds read the
 * fitted curve at age and age + horizon); `growthOverride` feeds the control.
 */
export function oddsDesignRow(
  spec: OddsSpecName,
  p: SnapshotProtocol,
  shareOf: (category: string | null) => number,
  asOf: string,
  ageOverride?: number,
  growthOverride?: number,
): number[] {
  const age = ageOverride ?? ageDays(asOf, p.listed_at) ?? 365;
  const la = Math.log10(age + 30);
  const lt = Math.log10(p.tvl_usd);
  const row: number[] = [1];
  if (spec === 'base-rate') return row;
  row.push(la);
  if (spec === 'age') return row;
  row.push(lt);
  if (spec === 'age-tvl') return row;
  row.push(growthOverride ?? clampedGrowth(p));
  if (spec === 'age-tvl-growth') return row;
  row.push(shareOf(p.category));
  if (spec === 'plus-category-share') return row;
  if (spec === 'plus-curvature' || spec === 'plus-chain') row.push(la * la, (lt - 8.2) * (lt - 8.2));
  if (spec === 'plus-chain') row.push(Math.log10(p.chains.length + 1));
  return row;
}

/** Fits one odds spec on `peers`; returns probability functions at the record's age and at any age. */
export function fitOddsSpec(
  spec: OddsSpecName,
  peers: SnapshotProtocol[],
  asOf: string,
): {
  probability: (p: SnapshotProtocol) => number;
  probabilityAtAge: (p: SnapshotProtocol, age: number) => number;
  fit: { beta: number[]; means: number[]; sds: number[] } | null;
  shareOf: (category: string | null) => number;
} {
  const ys = peers.map((p) => (isPreToken(p) ? 0 : 1));
  const shareOf = (category: string | null): number => categoryTokenShare(peers, category);
  if (spec === 'base-rate') {
    const rate = ys.reduce((s, y) => s + y, 0) / ys.length;
    return { probability: () => rate, probabilityAtAge: () => rate, fit: null, shareOf };
  }
  const rows = peers.map((p) => oddsDesignRow(spec, p, shareOf, asOf));
  const fit = fitLogisticRegression(rows, ys, ODDS_RIDGE_LAMBDA);
  if (fit === null) throw new SnapshotError(`the ${spec} odds spec could not be fitted`);
  return {
    probability: (p) => logisticProbability(fit, oddsDesignRow(spec, p, shareOf, asOf)),
    probabilityAtAge: (p, age) => logisticProbability(fit, oddsDesignRow(spec, p, shareOf, asOf, age)),
    fit,
    shareOf,
  };
}

/** Brier score of probabilities against 0/1 outcomes (lower is better). */
export function brierScore(outcomes: number[], probabilities: number[]): number {
  return round4(outcomes.reduce((s, y, i) => s + (probabilities[i]! - y) * (probabilities[i]! - y), 0) / outcomes.length);
}

/** 10-fold cross-validated Brier and accuracy of one odds spec (folds by sorted slug, index mod 10). */
export function oddsCrossValidated(spec: OddsSpecName, peers: SnapshotProtocol[], asOf: string): { brier: number; accuracy: number } {
  const probabilities: number[] = new Array<number>(peers.length).fill(0);
  for (let fold = 0; fold < 10; fold++) {
    const train = peers.filter((_, i) => i % 10 !== fold);
    const test = peers.filter((_, i) => i % 10 === fold);
    const { probability } = fitOddsSpec(spec, train, asOf);
    test.forEach((p) => {
      probabilities[peers.indexOf(p)] = probability(p);
    });
  }
  const outcomes = peers.map((p) => (isPreToken(p) ? 0 : 1));
  const correct = outcomes.filter((y, i) => (probabilities[i]! >= 0.5 ? 1 : 0) === y).length;
  return { brier: brierScore(outcomes, probabilities), accuracy: round4(correct / outcomes.length) };
}

/**
 * Walk-forward windows for the odds: peers listed earlier predict peers listed later. Two
 * sequential one-year test windows, each trained on every peer listed before it (146 and
 * 270+ peers), so no window trains on a handful of old peers.
 */
export const ODDS_WALK_FORWARD_WINDOWS: { trainBefore: string; testFrom: string; testBefore: string | null }[] = [
  { trainBefore: '2024-07-01', testFrom: '2024-07-01', testBefore: '2025-07-01' },
  { trainBefore: '2025-07-01', testFrom: '2025-07-01', testBefore: null },
];

/**
 * Walk-forward Brier of one odds spec: two sequential windows ordered by listed_at. The base
 * rate in each window is the training peers' token share, so the test asks whether the spec
 * beats guessing the older peers' record on newer peers. Returns the pooled Brier, accuracy
 * and the pooled base-rate Brier over the same test peers.
 */
export function oddsWalkForward(
  spec: OddsSpecName,
  peers: SnapshotProtocol[],
  asOf: string,
): { brier: number; accuracy: number; baseBrier: number } {
  const outcomes: number[] = [];
  const probabilities: number[] = [];
  const baseProbabilities: number[] = [];
  for (const w of ODDS_WALK_FORWARD_WINDOWS) {
    const train = peers.filter((p) => (p.listed_at ?? '') < w.trainBefore);
    const test = peers.filter((p) => {
      const listed = p.listed_at ?? '';
      return listed >= w.testFrom && (w.testBefore === null || listed < w.testBefore);
    });
    if (train.length < 30 || test.length === 0) continue;
    const { probability } = fitOddsSpec(spec, train, asOf);
    const trainBase = train.filter((p) => !isPreToken(p)).length / train.length;
    for (const p of test) {
      outcomes.push(isPreToken(p) ? 0 : 1);
      probabilities.push(probability(p));
      baseProbabilities.push(trainBase);
    }
  }
  const correct = outcomes.filter((y, i) => (probabilities[i]! >= 0.5 ? 1 : 0) === y).length;
  return {
    brier: brierScore(outcomes, probabilities),
    accuracy: round4(correct / Math.max(1, outcomes.length)),
    baseBrier: brierScore(outcomes, baseProbabilities),
  };
}

/**
 * The odds control: the final spec's shape, but each peer's 7-day growth is read from the
 * next peer by slug (another peer's growth). It must not beat the final spec on either
 * held-out test; if it does, the growth term is reading noise and the ladder says so.
 */
export function oddsControlScores(
  finalSpec: OddsSpecName,
  peers: SnapshotProtocol[],
  asOf: string,
): { cvBrier: number; wfBrier: number } {
  const bySlug = [...peers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const placeboOf = new Map<string, number>();
  bySlug.forEach((p, i) => placeboOf.set(p.slug, clampedGrowth(bySlug[(i + 1) % bySlug.length]!)));
  const fitControl = (train: SnapshotProtocol[]): ((p: SnapshotProtocol) => number) => {
    const shareOf = (category: string | null): number => categoryTokenShare(train, category);
    const rows = train.map((p) => oddsDesignRow(finalSpec, p, shareOf, asOf, undefined, placeboOf.get(p.slug) ?? 0));
    const ys = train.map((p) => (isPreToken(p) ? 0 : 1));
    const fit = fitLogisticRegression(rows, ys, ODDS_RIDGE_LAMBDA);
    if (fit === null) throw new SnapshotError('the odds control could not be fitted');
    return (p) => logisticProbability(fit, oddsDesignRow(finalSpec, p, shareOf, asOf, undefined, placeboOf.get(p.slug) ?? 0));
  };
  const outcomes = peers.map((p) => (isPreToken(p) ? 0 : 1));
  const cvProbabilities: number[] = new Array<number>(peers.length).fill(0);
  for (let fold = 0; fold < 10; fold++) {
    const train = peers.filter((_, i) => i % 10 !== fold);
    const test = peers.filter((_, i) => i % 10 === fold);
    const probability = fitControl(train);
    test.forEach((p) => {
      cvProbabilities[peers.indexOf(p)] = probability(p);
    });
  }
  const wfOutcomes: number[] = [];
  const wfProbabilities: number[] = [];
  for (const w of ODDS_WALK_FORWARD_WINDOWS) {
    const train = peers.filter((p) => (p.listed_at ?? '') < w.trainBefore);
    const test = peers.filter((p) => {
      const listed = p.listed_at ?? '';
      return listed >= w.testFrom && (w.testBefore === null || listed < w.testBefore);
    });
    if (train.length < 30 || test.length === 0) continue;
    const probability = fitControl(train);
    for (const p of test) {
      wfOutcomes.push(isPreToken(p) ? 0 : 1);
      wfProbabilities.push(probability(p));
    }
  }
  return { cvBrier: brierScore(outcomes, cvProbabilities), wfBrier: brierScore(wfOutcomes, wfProbabilities) };
}

/**
 * Bootstrap sign-hold of the final odds spec's scalar terms (age, TVL, growth): the share of
 * 400 resampled refits whose coefficient keeps the full-fit sign, averaged over the three.
 */
export function oddsBootstrapSignHold(spec: OddsSpecName, peers: SnapshotProtocol[], asOf: string, random: () => number): number {
  const full = fitOddsSpec(spec, peers, asOf);
  if (full.fit === null) return 0;
  const scalarIdx = [1, 2, 3];
  let hold = 0;
  let total = 0;
  for (let b = 0; b < BOOTSTRAP_REFITS; b++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < peers.length; i++) sample.push(peers[Math.floor(random() * peers.length)]!);
    sample.sort((a, b2) => (a.slug < b2.slug ? -1 : 1));
    const fit = fitOddsSpec(spec, sample, asOf);
    if (fit.fit === null) continue;
    for (const idx of scalarIdx) {
      total++;
      if (Math.sign(fit.fit.beta[idx]!) === Math.sign(full.fit.beta[idx]!)) hold++;
    }
  }
  return round2((hold / Math.max(1, total)) * 100);
}

/**
 * The odds ladder: every spec's Brier on both held-out tests and its verdict. A term is kept
 * only when it lowers BOTH the 10-fold and the walk-forward Brier against the last kept spec
 * (the same two-test rule as the value ladder). The final spec is the last kept candidate;
 * chain count is tested against it and kept only if it beats it on both tests. The control
 * row (another peer's growth) must not beat the final spec on either test.
 */
export function buildOddsLadder(
  snapshot: Snapshot,
  peers: SnapshotProtocol[],
): { rows: OddsLadderRow[]; finalSpec: OddsSpecName; wfBaseBrier: number } {
  const scores = new Map<OddsSpecName, { cvBrier: number; cvAccuracy: number; wfBrier: number; wfAccuracy: number }>();
  let wfBaseBrier = 0;
  for (const { name } of ODDS_SPECS) {
    const cv = oddsCrossValidated(name, peers, snapshot.as_of);
    const wf = oddsWalkForward(name, peers, snapshot.as_of);
    wfBaseBrier = wf.baseBrier;
    scores.set(name, { cvBrier: cv.brier, cvAccuracy: cv.accuracy, wfBrier: wf.brier, wfAccuracy: wf.accuracy });
  }
  const candidates: OddsSpecName[] = ['age', 'age-tvl', 'age-tvl-growth', 'plus-category-share', 'plus-curvature'];
  const kept = new Set<OddsSpecName>();
  let lastKept: OddsSpecName = 'base-rate';
  for (const name of candidates) {
    const s = scores.get(name)!;
    const prev = scores.get(lastKept)!;
    if (s.cvBrier < prev.cvBrier && s.wfBrier < prev.wfBrier) {
      kept.add(name);
      lastKept = name;
    }
  }
  let finalSpec: OddsSpecName = lastKept;
  const chain = scores.get('plus-chain')!;
  const finalScores = scores.get(finalSpec)!;
  const chainKept = chain.cvBrier < finalScores.cvBrier && chain.wfBrier < finalScores.wfBrier;
  if (chainKept) finalSpec = 'plus-chain';
  const control = oddsControlScores(finalSpec, peers, snapshot.as_of);
  const rows: OddsLadderRow[] = ODDS_SPECS.map(({ name, label }) => {
    const s = scores.get(name)!;
    let verdict: OddsLadderRow['verdict'] = 'REJECTED';
    let note = '';
    if (name === 'base-rate') {
      verdict = 'BASELINE';
      note = 'guessing the peers’ token share for everyone (walk-forward base: the older peers’ share)';
    } else if (name === finalSpec) {
      verdict = 'FINAL';
      note = `final odds model: lowers both Briers (10-fold ${s.cvBrier}, walk-forward ${s.wfBrier} vs base ${wfBaseBrier})`;
    } else if (name === 'plus-chain') {
      verdict = chainKept ? 'KEPT' : 'REJECTED';
      note = chainKept
        ? 'kept: lowers both Briers against the previous final spec'
        : `rejected: does not beat the final spec on both tests (10-fold ${s.cvBrier}, walk-forward ${s.wfBrier})`;
    } else if (kept.has(name)) {
      verdict = 'KEPT';
      note = `kept on the way to the final spec: both Briers fall (10-fold ${s.cvBrier}, walk-forward ${s.wfBrier})`;
    } else {
      verdict = 'REJECTED';
      note = `tested, not kept: fails to lower both Briers (10-fold ${s.cvBrier}, walk-forward ${s.wfBrier})`;
    }
    return {
      spec: name,
      label,
      cv_brier: s.cvBrier,
      cv_accuracy: s.cvAccuracy,
      wf_brier: s.wfBrier,
      wf_accuracy: s.wfAccuracy,
      sign_hold_pct: null,
      verdict,
      note,
    };
  });
  const fin = scores.get(finalSpec)!;
  const controlHelps = control.cvBrier < fin.cvBrier && control.wfBrier < fin.wfBrier;
  rows.push({
    spec: 'control',
    label: 'Control: another peer’s growth',
    cv_brier: control.cvBrier,
    cv_accuracy: 0,
    wf_brier: control.wfBrier,
    wf_accuracy: 0,
    sign_hold_pct: null,
    verdict: 'PLACEBO',
    note: controlHelps
      ? 'control helps on both tests — a warning sign, reported as measured'
      : 'control: another peer’s growth does not help, as it must not',
  });
  return { rows, finalSpec, wfBaseBrier };
}

/** The record behind the odds: peers' token share by years listed (the cohort table on the cover). */
export function cohortRecordBands(peers: SnapshotProtocol[], asOf: string): { label: string; n: number; token_share: number }[] {
  const bands: [number, number, string][] = [
    [PEER_MIN_AGE_DAYS, 365, '270d–1y'],
    [365, 730, '1–2y'],
    [730, 1095, '2–3y'],
    [1095, Number.POSITIVE_INFINITY, '3y+'],
  ];
  return bands.map(([lo, hi, label]) => {
    const members = peers.filter((p) => {
      const age = ageDays(asOf, p.listed_at) ?? 0;
      return age >= lo && age < hi;
    });
    const share = members.length === 0 ? 0 : members.filter((p) => !isPreToken(p)).length / members.length;
    return { label, n: members.length, token_share: round4(share) };
  });
}

/**
 * Two-year conditional launch odds: (p(age + horizon) − p(age)) / (1 − p(age)), the fitted
 * chance a peer like this one records a token within the horizon, given it has run this long
 * with none. Reads the fitted age curve at both ages, so age is never counted twice.
 */
export function launchOddsWithinHorizon(probabilityNow: number, probabilityLater: number): number {
  const odds = (probabilityLater - probabilityNow) / Math.max(1e-9, 1 - probabilityNow);
  return round4(Math.min(0.98, Math.max(0.02, odds)));
}

// ---------------------------------------------------------------- farm economics and plans

/** The chain the plan routes on: the cheapest chain the protocol lists (fees follow it). */
export function planChain(p: SnapshotProtocol): string {
  if (p.chains.length === 0) return 'its main chain';
  return [...p.chains].sort((a, b) => (FEE_PER_TX_USD[a] ?? FEE_PER_TX_DEFAULT_USD) - (FEE_PER_TX_USD[b] ?? FEE_PER_TX_DEFAULT_USD) || (a < b ? -1 : 1))[0]!;
}

/** Stated planning fee per transaction on the plan's routing chain. */
export function feePerTx(p: SnapshotProtocol): number {
  return FEE_PER_TX_USD[planChain(p)] ?? FEE_PER_TX_DEFAULT_USD;
}

/** Net dollars of one deposit x drop-share cell: expected drop value minus fees minus T-bill cost. */
export function farmCellNet(p: SnapshotProtocol, launchValue: number, odds: number, deposit: number, dropShare: number): number {
  const slice = launchValue * dropShare * (deposit / (p.tvl_usd + deposit));
  const fees = feePerTx(p) * FARM_TX_COUNT;
  const tbill = deposit * TBILL_RATE * (HOLD_DAYS / 365);
  return round2(slice * odds - fees - tbill);
}

/** A row's farm verdict and economics at the central case ($5k deposit, 7% drop share). */
export function farmVerdict(
  p: SnapshotProtocol,
  launchValue: number,
  launchP25: number,
  odds: number,
): { verdict: BoardRow['verdict']; netPerHour: number; fees: number; tbill: number; sliceUsd: number; costsUsd: number; breakevenDrop: number; breakevenOdds: number; matrix: number[][] } {
  const matrix = DEPOSIT_SCENARIOS_USD.map((deposit) => DROP_SHARE_SCENARIOS.map((share) => farmCellNet(p, launchValue, odds, deposit, share)));
  const centralNet = matrix[1]![1]!;
  // ROBUST pays at half the drop share AND at the low-end (P25) launch value.
  const robustNet = Math.min(
    farmCellNet(p, launchValue, odds, DEPOSIT_SCENARIOS_USD[1], DROP_SHARE_SCENARIOS[0]),
    farmCellNet(p, launchP25, odds, DEPOSIT_SCENARIOS_USD[1], DROP_SHARE_SCENARIOS[1]),
  );
  const generousNet = Math.max(matrix[1]![2]!, matrix[2]![1]!);
  const netPerHour = round2(centralNet / FARM_ACTIVE_HOURS);
  const verdict: BoardRow['verdict'] = robustNet > 0 ? 'ROBUST' : centralNet > 0 ? 'FARM' : generousNet > 0 ? 'MARGINAL' : 'SKIP';
  const fees = round2(feePerTx(p) * FARM_TX_COUNT);
  const tbill = round2(DEPOSIT_SCENARIOS_USD[1] * TBILL_RATE * (HOLD_DAYS / 365));
  const depositShare = DEPOSIT_SCENARIOS_USD[1] / (p.tvl_usd + DEPOSIT_SCENARIOS_USD[1]);
  const breakevenDrop = launchValue * odds * depositShare > 0 ? round4((fees + tbill) / (launchValue * odds * depositShare)) : 1;
  const breakevenOdds = launchValue * DROP_SHARE_SCENARIOS[1] * depositShare > 0 ? round4((fees + tbill) / (launchValue * DROP_SHARE_SCENARIOS[1] * depositShare)) : 1;
  const sliceUsd = round2(launchValue * DROP_SHARE_SCENARIOS[1] * depositShare * odds);
  const costsUsd = round2(fees + tbill);
  return { verdict, netPerHour, fees, tbill, sliceUsd, costsUsd, breakevenDrop: Math.min(1, breakevenDrop), breakevenOdds: Math.min(1, breakevenOdds), matrix };
}

/** The plan's short name, from the protocol's category (printed in the board's farm-plan column). */
export function farmPlanName(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return 'Curated vault';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Supply + borrow';
  if (c.includes('dex') || c.includes('amm') || c.includes('liquidity')) return 'LP + swaps';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options') || c.includes('basis')) return 'Margin + hedge';
  if (c.includes('rwa')) return 'Onboard + hold';
  if (c.includes('stable')) return 'Mint stable + hold';
  if (c.includes('yield') || c.includes('aggregator')) return 'Vault deposit';
  if (c.includes('prediction')) return 'Market position';
  if (c.includes('insurance')) return 'Cover + renew';
  if (c.includes('stak') || c.includes('restak')) return 'Stake + receipt';
  if (c.includes('payment')) return 'Payment channel';
  if (c.includes('bridge')) return 'Bridge + hold';
  return 'Deposit + hold';
}

/** The category's entry action, in words a farmer can follow. */
function enterAction(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `supply USDC to ${p.name} on ${chain} and keep the position open so it accrues points`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `deposit into a ${p.name} vault on ${chain} and keep the vault shares`;
  if (c.includes('dex') || c.includes('amm') || c.includes('yield') || c.includes('leveraged farm') || c.includes('liquidity')) return `provide liquidity to ${p.name}’s main pool on ${chain} and keep the position open`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options') || c.includes('basis')) return `deposit USDC as margin on ${p.name} and open one small hedged position`;
  if (c.includes('prediction')) return `place one market position on ${p.name} on ${chain}`;
  if (c.includes('stable')) return `mint or deposit the stable asset through ${p.name} on ${chain} and hold it`;
  if (c.includes('rwa')) return `mint ${p.name}’s yield-bearing asset on ${chain} and hold it`;
  if (c.includes('insurance')) return `buy cover from ${p.name} on ${chain} and keep the policy active`;
  if (c.includes('stak') || c.includes('restak')) return `stake through ${p.name} on ${chain} and keep the receipt token`;
  return `deposit USDC into ${p.name} on ${chain} and keep the position open`;
}

/** The category's second, different action, so the plan shows both sides of the protocol. */
function riskAction(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `borrow against the deposit on ${p.name} and repay within the same week`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `add a second ${p.name} vault with a different strategy and hold both share tokens`;
  if (c.includes('dex') || c.includes('amm') || c.includes('yield') || c.includes('liquidity')) return `swap through ${p.name} on ${chain} and hold the result beside the LP position`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `close the first position and open a second small one in the opposite direction`;
  if (c.includes('prediction')) return `place a second position on a different ${p.name} market`;
  if (c.includes('stable') || c.includes('rwa')) return `claim the yield the position earned and restake it in the same asset`;
  if (c.includes('insurance')) return `run the protocol’s claim check and renew the cover before it lapses`;
  if (c.includes('stak') || c.includes('restak')) return `check the staking rewards ${p.name} shows and restake them`;
  return `make a second, different interaction on ${p.name} — a swap, a vote or a deposit`;
}

/** A farm step as one string within the gate's 20..600 characters: action, then cost and time. */
export function farmStepText(name: string, text: string, cost: string, time: string): string {
  let s = `${name}: ${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol’s own page.`;
  return s;
}

/** A protocol's 10-step farm plan, derived from its own record and economics. */
export function farmPlan(p: SnapshotProtocol, exitTvl: number, reviewDate: string, asOf: string): string[] {
  const chain = planChain(p);
  const fee = feePerTx(p);
  const feeText = fee < 1 ? `$${fee.toFixed(2)}` : `$${fee.toFixed(2)}`;
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  const fmt = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
  return [
    farmStepText('Verify', `open ${p.name} from its DefiLlama listing, check the contract address on ${chain} against the protocol’s own docs, and use a fresh wallet holding only farm funds. Never pay to claim.`, 'no fee; read-only checks', '10 minutes'),
    farmStepText('Fund', `fund the fresh wallet with $5,000 of USDC plus about ${feeText} of ${chain} gas money for the plan’s ${FARM_TX_COUNT} transactions.`, `$5,000 deposit (recoverable) + about $${(fee * FARM_TX_COUNT).toFixed(2)} of fees over the plan`, '15 minutes'),
    farmStepText('Test', `run a $100 round trip first — ${enterAction(p, chain)}, then withdraw — to prove the route works before sizing up.`, `about $${(fee * 2).toFixed(2)} of fees`, '20 minutes'),
    farmStepText('Enter', `${enterAction(p, chain)} with the $5,000 position (snapshot TVL ${fmt(p.tvl_usd)}; the deposit is ${(100 * 5000 / (p.tvl_usd + 5000)).toFixed(4)}% of TVL).`, `$5,000 deposit + about ${feeText} of fees`, '15 minutes'),
    farmStepText('Risk', `${riskAction(p, chain)}, sized at $2,500, so the wallet shows both sides of ${p.name}.`, `$2,500 at risk briefly + about ${feeText} of fees`, '15 minutes'),
    farmStepText(
      'Deepen',
      secondChain === null
        ? `add a second $2,500 deposit into ${p.name} on ${chain} beside the first, so the position survives one snapshot either way.`
        : `repeat the deposit on ${secondChain} with $2,500 through ${p.name}, so the position spans two chains.`,
      `$2,500 deposit + about ${feeText} of fees`,
      '15 minutes',
    ),
    farmStepText('Cadence', `touch the position every second week for 12 weeks (6 touches) — a small deposit, swap or vote, whichever ${p.name} counts — so activity spans more than one snapshot.`, `about ${feeText} of fees a touch`, '10 minutes a touch'),
    farmStepText('Exit rule', `exit if ${p.name}’s TVL prints below ${fmt(exitTvl)} (17% under the ${asOf} print of ${fmt(p.tvl_usd)}) or the protocol announces a token snapshot; otherwise review on ${reviewDate} and decide with fresh numbers.`, `about ${feeText} of fees to exit`, '10 minutes when triggered'),
    farmStepText('Claim', `claim only from the link ${p.name}’s own site publishes, and only if a token is announced; a claim that asks for payment is a scam.`, `about ${feeText} of fees; never pay to claim`, '10 minutes'),
    farmStepText('Record', `log the wallet, dates, deposits and every transaction hash in a farm ledger so the position can be repeated, unwound or taxed correctly.`, 'nothing but the log', '5 minutes'),
  ];
}

/** Integrity flags computed from a row's own record. */
export function integrityFlags(p: SnapshotProtocol, age: number | null, snapshot: Snapshot, kin: boolean, offList: boolean): string[] {
  const flags: string[] = [];
  if (p.change_7d === null) flags.push('no 7d change reported');
  if (age === null) flags.push('listing date unknown');
  if (p.chains.length <= 1) flags.push('single chain');
  if (p.tvl_usd < snapshot.floor_usd) flags.push('below watchlist floor');
  if (offList) flags.push('off-list: a parent token trades — odds halved');
  else if (kin) flags.push('kin of a traded token — odds halved');
  return flags;
}

// ---------------------------------------------------------------- board assembly

/** Signed leave-one-out residuals of the final value spec, with their quantiles and coverage. */
export function valueResidualRanges(comps: SnapshotProtocol[], asOf: string): { q10: number; q25: number; q75: number; q90: number; coverage25: number; coverage10: number; medianWidth25: number; heldoutPreds: Map<string, number> } {
  const residuals: number[] = [];
  const heldoutPreds = new Map<string, number>();
  for (let i = 0; i < comps.length; i++) {
    const train = comps.filter((_, j) => j !== i);
    const fit = fitValueSpec('size-curve-category', train, asOf);
    if (fit === null) continue;
    const predLog = fit.predictLog(comps[i]!);
    heldoutPreds.set(comps[i]!.slug, Math.max(1, Math.round(10 ** predLog)));
    residuals.push(Math.log10(comps[i]!.mcap_usd as number) - predLog);
  }
  const q10 = quantile(residuals, 0.1);
  const q25 = quantile(residuals, 0.25);
  const q75 = quantile(residuals, 0.75);
  const q90 = quantile(residuals, 0.9);
  const coverage25 = residuals.filter((r) => r >= q25 && r <= q75).length / residuals.length;
  const coverage10 = residuals.filter((r) => r >= q10 && r <= q90).length / residuals.length;
  return { q10: round4(q10), q25: round4(q25), q75: round4(q75), q90: round4(q90), coverage25: round4(coverage25), coverage10: round4(coverage10), medianWidth25: round3(10 ** (q75 - q25)), heldoutPreds };
}

/**
 * The 8 nearest priced peers of a ranked row: same category first, then nearest by log TVL.
 * Each peer's ratio is its real cap divided by the model's held-out call for it (the model
 * refitted without that peer), so the column is an honest miss, not a fit residual.
 */
export function nearestPricedPeers(p: SnapshotProtocol, comps: SnapshotProtocol[], heldoutPreds: Map<string, number>): PricedPeer[] {
  const lt = Math.log10(p.tvl_usd);
  const byDistance = (a: SnapshotProtocol, b: SnapshotProtocol): number =>
    Math.abs(Math.log10(a.tvl_usd) - lt) - Math.abs(Math.log10(b.tvl_usd) - lt) || (a.slug < b.slug ? -1 : 1);
  const sameCategory = comps.filter((c) => (c.category ?? 'Other') === (p.category ?? 'Other')).sort(byDistance);
  const rest = comps.filter((c) => (c.category ?? 'Other') !== (p.category ?? 'Other')).sort(byDistance);
  return [...sameCategory, ...rest]
    .slice(0, 8)
    .map((c) => {
      const heldout = heldoutPreds.get(c.slug) ?? 0;
      return {
        name: c.name,
        slug: c.slug,
        category: c.category,
        tvl_usd: c.tvl_usd,
        mcap_usd: c.mcap_usd as number,
        model_heldout_usd: heldout,
        ratio: heldout > 0 ? round3((c.mcap_usd as number) / heldout) : 0,
      };
    });
}

/** Builds the whole radar: board rows, lanes, ladders and every number the dashboard prints. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const random = seededRandom(BOOTSTRAP_SEED);
  const comps = datedPricedComps(snapshot);
  if (comps.length < 40) throw new SnapshotError(`only ${comps.length} dated priced comps: too few to fit the value model`);
  const ranked = snapshot.protocols.filter(isRankable);
  if (ranked.length !== EXPECTED_BOARD_SIZE) throw new SnapshotError(`the board rule keeps ${ranked.length} protocols, not the expected ${EXPECTED_BOARD_SIZE}`);
  const watchlist = new Set(snapshot.watchlist);
  const missing = snapshot.watchlist.filter((s) => !ranked.some((p) => p.slug === s));
  if (missing.length > 0) throw new SnapshotError(`the board rule leaves out ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`);

  // Value model: ladder, bootstrap sign-hold, final fit with rounded coefficients.
  const signHold = valueBootstrapSignHold(comps, snapshot.as_of, random);
  const valueLadder = buildValueLadder(snapshot, comps, signHold);
  const finalFit = fitValueSpec('size-curve-category', comps, snapshot.as_of);
  if (finalFit === null) throw new SnapshotError('the final value spec could not be fitted');
  const sizeCurveFit = fitValueSpec('size-curve', comps, snapshot.as_of);
  const roundedBeta = finalFit.beta.map(round6);
  const roundedFit: FittedValueSpec = {
    beta: roundedBeta,
    categories: finalFit.categories,
    predictLog: (p) => valueDesignRow('size-curve-category', p, finalFit.categories, snapshot.as_of).reduce((s, x, i) => s + x * roundedBeta[i]!, 0),
  };
  const ranges = valueResidualRanges(comps, snapshot.as_of);

  // Odds model: two-test ladder picks the final spec; bootstrap sign-hold; cohort record.
  const peers = oddsPeers(snapshot);
  const oddsLadderResult = buildOddsLadder(snapshot, peers);
  const oddsLadder = oddsLadderResult.rows;
  const finalOddsSpec = oddsLadderResult.finalSpec;
  const oddsSignHold = oddsBootstrapSignHold(finalOddsSpec, peers, snapshot.as_of, random);
  const finalOddsRow = oddsLadder.find((r) => r.spec === finalOddsSpec)!;
  finalOddsRow.sign_hold_pct = oddsSignHold;
  finalOddsRow.note = `final odds model: lowers both Briers (10-fold ${finalOddsRow.cv_brier}, walk-forward ${finalOddsRow.wf_brier} vs base ${oddsLadderResult.wfBaseBrier}); age/TVL/growth signs hold in ${oddsSignHold}% of ${BOOTSTRAP_REFITS} bootstrap refits`;
  const oddsFit = fitOddsSpec(finalOddsSpec, peers, snapshot.as_of);
  if (oddsFit.fit === null) throw new SnapshotError('the final odds spec could not be fitted');
  const cohortBands = cohortRecordBands(peers, snapshot.as_of);
  const tradedStems = tradedNameStems(snapshot);

  // Value coefficient standard errors from the bootstrap refits, and the $100M anchor.
  const coefficientSe = (idx: number): number => {
    const values = signHold.refits.map((r) => r.beta[idx] ?? 0);
    const mean = values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);
    return round4(Math.sqrt(values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / Math.max(1, values.length)));
  };
  const anchorProtocol: SnapshotProtocol = {
    slug: 'anchor-100m',
    name: 'Anchor',
    category: null,
    chains: ['Ethereum'],
    tvl_usd: 100_000_000,
    change_7d: 0,
    mcap_usd: null,
    listed_at: snapshot.as_of,
    gecko_id: null,
    symbol: null,
  };
  const launchAt100m = Math.max(1, Math.round(10 ** roundedFit.predictLog(anchorProtocol)));
  const anchorLogs = signHold.refits.map((r) => r.predictLog(anchorProtocol));
  const anchorMean = anchorLogs.reduce((s, v) => s + v, 0) / Math.max(1, anchorLogs.length);
  const anchorSeLog10 = round4(Math.sqrt(anchorLogs.reduce((s, v) => s + (v - anchorMean) * (v - anchorMean), 0) / Math.max(1, anchorLogs.length)));

  // Score every ranked protocol.
  const reviewDate = addDays(snapshot.as_of, HOLD_DAYS);
  const scored = ranked.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const launch = Math.max(1, Math.round(10 ** roundedFit.predictLog(p)));
    const sizeCurveValue = sizeCurveFit === null ? launch : Math.max(1, Math.round(10 ** sizeCurveFit.predictLog(p)));
    const ageNow = age ?? 365;
    const oddsRaw = launchOddsWithinHorizon(
      oddsFit.probabilityAtAge(p, ageNow),
      oddsFit.probabilityAtAge(p, ageNow + ODDS_HORIZON_DAYS),
    );
    const isOffList = !watchlist.has(p.slug) && p.tvl_usd >= snapshot.floor_usd;
    const isKin = isKinOfTraded(p, tradedStems);
    let odds = oddsRaw;
    if (isOffList) odds = round4(Math.max(0.02, odds * OFF_LIST_ODDS_MULTIPLIER));
    else if (isKin) odds = round4(Math.max(0.02, odds * KIN_ODDS_MULTIPLIER));
    const implied = Math.max(1, Math.round(launch * odds));
    const launchP25 = launch * 10 ** ranges.q25;
    const econ = farmVerdict(p, launch, launchP25, odds);
    const exitTvl = Math.round(p.tvl_usd * 0.83);
    return { p, age, launch, sizeCurveValue, odds, isKin, isOffList, implied, econ, exitTvl };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));

  // Rank ranges: each row's rank across the 400 bootstrap refits (odds held at the full fit).
  const bootstrapRanks = new Map<string, number[]>();
  for (const refit of signHold.refits) {
    const implieds = scored.map((s) => Math.max(1, Math.round(10 ** refit.predictLog(s.p))) * s.odds);
    const order = scored.map((s, i) => ({ slug: s.p.slug, implied: implieds[i]! })).sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
    order.forEach((entry, i) => {
      const list = bootstrapRanks.get(entry.slug) ?? [];
      list.push(i + 1);
      bootstrapRanks.set(entry.slug, list);
    });
  }

  const board: BoardRow[] = scored.map((s, i) => {
    const rankList = bootstrapRanks.get(s.p.slug) ?? [i + 1];
    const categoryMultiplier = s.sizeCurveValue > 0 ? round4(s.launch / s.sizeCurveValue) : 1;
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.age,
      lane: watchlist.has(s.p.slug) ? 'watchlist' : s.isOffList ? 'off-list' : 'early',
      watchlist: watchlist.has(s.p.slug),
      kin_of_traded: s.isKin,
      plan_name: farmPlanName(s.p),
      slice_usd: s.econ.sliceUsd,
      costs_usd: s.econ.costsUsd,
      launch_value_usd: s.launch,
      odds: s.odds,
      implied_value_usd: s.implied,
      range_p25_p75_usd: [Math.max(1, Math.round(s.implied * 10 ** ranges.q25)), Math.max(1, Math.round(s.implied * 10 ** ranges.q75))],
      range_p10_p90_usd: [Math.max(1, Math.round(s.implied * 10 ** ranges.q10)), Math.max(1, Math.round(s.implied * 10 ** ranges.q90))],
      rank_range: [Math.max(1, Math.round(quantile(rankList, 0.1))), Math.min(scored.length, Math.round(quantile(rankList, 0.9)))],
      waterfall: {
        flat_usd: Math.max(1, Math.round(BASELINE_MULTIPLE * s.p.tvl_usd)),
        size_curve_usd: s.sizeCurveValue,
        category_multiplier: categoryMultiplier,
        survival_odds: s.odds,
      },
      peers: nearestPricedPeers(s.p, comps, ranges.heldoutPreds),
      farm_matrix_net_usd: s.econ.matrix,
      verdict: s.econ.verdict,
      net_per_hour_usd: s.econ.netPerHour,
      farm_fees_usd: s.econ.fees,
      tbill_cost_usd: s.econ.tbill,
      breakeven_drop_share: s.econ.breakevenDrop,
      breakeven_odds: s.econ.breakevenOdds,
      exit_tvl_usd: s.exitTvl,
      review_date: reviewDate,
      farm_steps: farmPlan(s.p, s.exitTvl, reviewDate, snapshot.as_of),
      integrity_flags: integrityFlags(s.p, s.age, snapshot, s.isKin, s.isOffList),
    };
  });

  const finalRow = valueLadder.find((r) => r.spec === 'size-curve-category')!;
  const flatRow = valueLadder.find((r) => r.spec === 'flat')!;
  const categoryPremiums: Record<string, number> = {};
  finalFit.categories.forEach((c, i) => {
    categoryPremiums[c] = roundedBeta[4 + i]!;
  });
  const farmable = board.filter((r) => r.verdict === 'ROBUST' || r.verdict === 'FARM').length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    checksum: boardChecksum(board),
    total_implied_usd: board.reduce((s, r) => s + r.implied_value_usd, 0),
    counts: { total: snapshot.protocols.length, ranked: board.length, watchlist: snapshot.watchlist.length, comps: comps.length, peers: peers.length, farmable },
    lanes: ledgerLanes(snapshot),
    never_ranked: snapshot.protocols
      .filter((p) => isPreToken(p) && !isRankable(p))
      .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
      .slice(0, 6)
      .map((p) => ({ name: p.name, tvl_usd: p.tvl_usd })),
    value: {
      comps_n: comps.length,
      coefficients: { a: roundedBeta[0]!, b: roundedBeta[1]!, p7: roundedBeta[2]!, p9: roundedBeta[3]! },
      coefficient_se: { a: coefficientSe(0), b: coefficientSe(1), p7: coefficientSe(2), p9: coefficientSe(3) },
      launch_at_100m_usd: launchAt100m,
      anchor_se_log10: anchorSeLog10,
      category_premiums: categoryPremiums,
      ladder: valueLadder,
      flat_wf_miss: flatRow.wf_pooled_miss,
      final_wf_miss: finalRow.wf_pooled_miss,
      final_loo_miss: finalRow.loo_miss,
      range_coverage: { p25_p75: ranges.coverage25, p10_p90: ranges.coverage10, median_width_p25_p75: ranges.medianWidth25 },
      residual_quantiles: { q10: ranges.q10, q25: ranges.q25, q75: ranges.q75, q90: ranges.q90 },
    },
    odds: {
      peers_n: peers.length,
      base_rate: round4(peers.filter((p) => !isPreToken(p)).length / peers.length),
      cv_brier: finalOddsRow.cv_brier,
      base_brier: oddsLadder.find((r) => r.spec === 'base-rate')!.cv_brier,
      wf_brier: finalOddsRow.wf_brier,
      wf_base_brier: oddsLadderResult.wfBaseBrier,
      horizon_days: ODDS_HORIZON_DAYS,
      final_spec: finalOddsSpec,
      ladder: oddsLadder,
      cohort_bands: cohortBands,
      beta: oddsFit.fit.beta.map(round6),
      category_shares: Object.fromEntries(
        [...new Set(peers.map((p) => p.category ?? 'Other'))].sort().map((c) => [c, oddsFit.shareOf(c === 'Other' ? null : c)]),
      ),
      standardization: { means: oddsFit.fit.means.map(round6), sds: oddsFit.fit.sds.map(round6) },
    },
    farm: {
      deposits: [...DEPOSIT_SCENARIOS_USD],
      drop_shares: [...DROP_SHARE_SCENARIOS],
      hold_days: HOLD_DAYS,
      tbill_rate: TBILL_RATE,
      fee_table: FEE_PER_TX_USD,
      fee_default: FEE_PER_TX_DEFAULT_USD,
      tx_count: FARM_TX_COUNT,
      active_hours: FARM_ACTIVE_HOURS,
    },
    rows: board,
    refit_inputs: {
      comps: comps.map((p) => ({ slug: p.slug, tvl_usd: p.tvl_usd, category: p.category, mcap_usd: p.mcap_usd as number })),
      peers: peers.map((p) => ({ slug: p.slug, tvl_usd: p.tvl_usd, change_7d: p.change_7d, category: p.category, age_days: ageDays(snapshot.as_of, p.listed_at) ?? 365, has_token: isPreToken(p) ? 0 : 1 })),
      traded_stems: [...tradedStems].sort(),
    },
  };
  return { board, radar };
}

/** The gate's board checks, mirrored: returns the first issue, or null when the board is valid. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const row of board) {
    if (!slugs.has(row.slug)) return `row slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `row slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (!row.name) return `row ${row.slug} has an empty name`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > 100_000_000_000_000) return `row ${row.slug} implied value out of range`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${row.slug} has ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${row.slug} farm step of ${len} characters`;
    }
  }
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 0; i < byRank.length; i++) {
    if (byRank[i]!.rank !== i + 1) return `ranks are not exactly 1..${board.length}`;
    if (i > 0 && byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `implied value rises at rank ${i + 1}`;
  }
  for (const slug of snapshot.watchlist) if (!seen.has(slug)) return `watchlist slug ${slug} is not on the board`;
  return null;
}

/** Parses and shape-checks the snapshot document. */
export function parseSnapshot(text: string): Snapshot {
  const doc = JSON.parse(text) as Snapshot;
  if (!doc || typeof doc.as_of !== 'string' || !Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) {
    throw new SnapshotError('the snapshot document does not have the expected shape');
  }
  return doc;
}

/** The data.js script: the whole radar as one window.RADAR assignment. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
