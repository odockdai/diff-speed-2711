// solve.js: a faster drop-in for makefun-diff 1.0.0 — same edit script, same patch, byte for byte.
//
// Same rule as makefun-diff's index.js: lines cut after every "\n" (a "\r" is part of its line; a
// last line without "\n" is a line too; lines equal only as the same code units). Longest common
// prefix of lines kept, then longest common suffix of what is left; between them Myers's greedy
// search, deletion winning ties, no edge pruning, every run of equal lines followed as far as it
// goes. Patch: "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I", "@ os ol ns nl" per
// hunk, "=" / "-" / "+" lines, deletions before insertions in a run, up to 3 kept context lines,
// runs at most 6 kept lines apart merge, a last line with no newline written with one and a "%".
//
// The speed-up: identical algorithm, different machinery.
//  - lines are hashed to integer ids once (Map), so equality checks are i32 compares;
//  - the Myers frontier lives in flat typed arrays (oldPos + component id + alive per diagonal),
//    no per-step object allocation: the baseline allocates 2 objects per frontier step;
//  - path components (one run of one kind, the baseline's lastComponent chain) are arena-allocated
//    into typed arrays and never mutated — extending copies the head, exactly the linked-node copy
//    the baseline performs, at the cost of three array writes.

const KEEP = 0, DELETE = 1, INSERT = 2;
const CONTEXT = 3;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const lines = new Array(parts[last] === '' ? last : last + 1);
  for (let i = 0; i < last; i++) lines[i] = parts[i] + '\n';
  if (parts[last] !== '') lines[last] = parts[last];
  return lines;
}

/** The lines of a and b as integer ids in one shared table; equal strings share an id. */
function intern(a, b, a0, a1, b0, b1) {
  const map = new Map();
  let next = 0;
  const ai = new Int32Array(a1 - a0);
  const bi = new Int32Array(b1 - b0);
  for (let i = a0; i < a1; i++) {
    const s = a[i];
    let id = map.get(s);
    if (id === undefined) { id = next++; map.set(s, id); }
    ai[i - a0] = id;
  }
  for (let i = b0; i < b1; i++) {
    const s = b[i];
    let id = map.get(s);
    if (id === undefined) { id = next++; map.set(s, id); }
    bi[i - b0] = id;
  }
  return [ai, bi];
}

// ---------------------------------------------------------------- Myers's search
//
// Component arenas: cKind[c], cCount[c], cPrev[c] — kind, count, previous component (-1 = none).

let cKind = new Int8Array(1 << 24);
let cCount = new Int32Array(1 << 24);
let cPrev = new Int32Array(1 << 24);
let cLen = 0;

function arenaGrow() {
  const cap = cKind.length << 1;
  let t = new Int8Array(cap); t.set(cKind); cKind = t;
  t = new Int32Array(cap); t.set(cCount); cCount = t;
  t = new Int32Array(cap); t.set(cPrev); cPrev = t;
}

/**
 * The path extended by one deletion or insertion (the baseline's addToPath): a new head on the
 * component chain — count+1 over a same-kind head, else a fresh run of one. Inlined below.
 */
/**
 * The runs of the edit script of ai into bi as a flat array [kind, count, ...] in order — the
 * baseline's editRuns: same frontier order (k from -d to d step 2), the deletion winning a tie,
 * the k-1 slot vacated as it is read, no edge pruning, equal runs followed to their end.
 *
 * One Int32Array holds the frontier's oldPos per diagonal slot, one its head component; a dead
 * slot is fPos == DEAD (-2147483648, a value a real position never takes). Component arenas are
 * module-level and reused across calls.
 */
const DEAD = -2147483648;

// Frontier: one Int32Array, stride 2 per diagonal slot — [0] oldPos (DEAD = none), [1] head comp.
let fArr = new Int32Array(0);

function editRuns(ai, bi) {
  const oldLen = ai.length;
  const newLen = bi.length;
  cLen = 0;
  const maxEdit = oldLen + newLen;
  const offset = maxEdit + 1;
  const width = (2 * maxEdit + 3) * 2;
  if (fArr.length < width) fArr = new Int32Array(width);
  fArr.fill(DEAD);
  const fPos = fArr;   // pos at 2*slot, comp at 2*slot+1

  // d = 0: follow the leading run of equal lines along diagonal 0.
  let pos = -1;
  let comp = -1;
  {
    const start = pos;
    while (pos + 1 < oldLen && pos + 1 < newLen && ai[pos + 1] === bi[pos + 1]) pos++;
    if (pos !== start) {
      const c = cLen++;
      cKind[c] = KEEP; cCount[c] = pos - start; cPrev[c] = comp;
      comp = c;
    }
    fPos[offset * 2] = pos; fPos[offset * 2 + 1] = comp;
    if (pos + 1 >= oldLen && pos + 1 >= newLen) return runsOf(comp);
  }

  let cap = cKind.length;
  for (let d = 1; d <= maxEdit; d++) {
    const lo = (offset - d) * 2;
    const hi = (offset + d) * 2;
    for (let s = lo; s <= hi; s += 4) {
      const remPos = fPos[s - 2];
      const addPos = fPos[s + 2];
      const k = (s >> 1) - offset;
      const remComp = fPos[s - 1];
      if (remPos !== DEAD) fPos[s - 2] = DEAD;   // vacated as its reader takes it, whatever follows
      const canRemove = remPos !== DEAD && remPos + 1 < oldLen;
      const canAdd = addPos !== DEAD && addPos - k < newLen;
      if (!canRemove && !canAdd) { fPos[s] = DEAD; continue; }
      const byDeletion = canRemove ? remPos + 1 : DEAD;
      const byInsertion = canAdd ? addPos : DEAD;
      let base, kind;
      if (byDeletion >= byInsertion) {
        pos = remPos + 1;
        base = remComp;
        kind = 1;                   // DELETE
      } else {
        pos = addPos;
        base = fPos[s + 3];
        kind = 2;                   // INSERT
      }
      // addToPath: a new head component on the chain.
      if (cLen === cap) { arenaGrow(); cap = cKind.length; }
      comp = cLen++;
      cKind[comp] = kind;
      if (base >= 0 && cKind[base] === kind) {
        cCount[comp] = cCount[base] + 1;
        cPrev[comp] = cPrev[base];
      } else {
        cCount[comp] = 1;
        cPrev[comp] = base;
      }
      // extractCommon: follow the run of equal lines on diagonal k.
      const lim = oldLen < newLen + k ? oldLen : newLen + k;
      const start = pos;
      while (pos + 1 < lim && ai[pos + 1] === bi[pos - k + 1]) pos++;
      if (pos !== start) {
        if (cLen === cap) { arenaGrow(); cap = cKind.length; }
        const c = cLen++;
        cKind[c] = 0; cCount[c] = pos - start; cPrev[c] = comp;
        comp = c;
      }
      const newPos = pos - k;
      if (pos + 1 >= oldLen && newPos + 1 >= newLen) return runsOf(comp);
      fPos[s] = pos; fPos[s + 1] = comp;
    }
  }
  throw new Error('makefun-diff: the search ended without reaching both ends');
}

/** Unwind a component chain into a run list in order: [kind0, count0, kind1, count1, ...]. */
function runsOf(comp) {
  let depth = 0;
  for (let c = comp; c !== -1; c = cPrev[c]) depth++;
  const out = new Array(depth * 2);
  let i = out.length;
  for (let c = comp; c !== -1; c = cPrev[c]) {
    out[--i] = cCount[c];
    out[--i] = cKind[c];
  }
  return out;
}

// ---------------------------------------------------------------- the patch

export function diffPatch(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const [ai, bi] = intern(a, b, prefix, n - suffix, prefix, m - suffix);
  const mid = editRuns(ai, bi);

  // The change runs: a stretch of deletions and insertions between two kept lines.
  const changes = [];
  let o = 0, p = 0, deleted = 0, inserted = 0;
  const emitRun = (kind, count) => {
    if (kind === KEEP) { o += count; p += count; return; }
    let c = changes.length ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) { c.dels += count; o += count; deleted += count; }
    else { c.ins += count; p += count; inserted += count; }
  };
  emitRun(KEEP, prefix);
  for (let i = 0; i < mid.length; i += 2) emitRun(mid[i], mid[i + 1]);
  emitRun(KEEP, suffix);

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length ? hunks[hunks.length - 1] : undefined;
    const prev = h ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(a[at].endsWith('\n') ? '=' + a[at] : '=' + a[at] + '\n%\n');
      for (let i = 0; i < c.dels; i++) { const l = a[c.o + i]; out.push(l.endsWith('\n') ? '-' + l : '-' + l + '\n%\n'); }
      for (let i = 0; i < c.ins; i++) { const l = b[c.p + i]; out.push(l.endsWith('\n') ? '+' + l : '+' + l + '\n%\n'); }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(a[at].endsWith('\n') ? '=' + a[at] : '=' + a[at] + '\n%\n');
  }
  return out.join('');
}

export function run(input) {
  return diffPatch(input);
}
