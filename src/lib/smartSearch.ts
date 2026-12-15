/**
 * Smart search for the hub pages: one search box that takes shorthand
 * ("viability<80 since:30d missing:images") or plain English ("HEK293 counts
 * below 80% viability last month"). Both become the same list of clauses,
 * shown as removable chips and evaluated against the loaded samples.
 *
 * Shared by the browser (parsing shorthand, matching) and the server route
 * that asks Claude to turn plain English into clauses.
 */
import type { LabSample } from '@/types';
import type { Hub } from '@/lib/HubContext';

export type FieldKind = 'text' | 'number' | 'date' | 'bool' | 'type';

export interface FieldDef {
  label: string;
  kind: FieldKind;
  /** Hubs the field applies to. */
  hubs: Hub[];
  /** Shorthand names, lower case. The field id is always accepted too. */
  aliases: string[];
  /** Suffix for numeric values in chips. */
  unit?: string;
  /** For the model: what the field holds. */
  help: string;
}

const BOTH: Hub[] = ['cell', 'quant'];
const CELL: Hub[] = ['cell'];
const QUANT: Hub[] = ['quant'];

export const FIELDS = {
  any:          { label: 'Anything',          kind: 'text',   hubs: BOTH,  aliases: [], help: 'Free text matched against name, cell line, description, application, protocol, project, result ID and instrument. Use for names or words that fit no other field.' },
  name:         { label: 'Name',              kind: 'text',   hubs: BOTH,  aliases: ['sample'], help: 'Sample name.' },
  cellLine:     { label: 'Cell line',         kind: 'text',   hubs: CELL,  aliases: ['cellline', 'line', 'cl', 'note'], help: 'Cell line or note entered on the instrument, e.g. HEK293, CHO-K1, Jurkat.' },
  description:  { label: 'Description',       kind: 'text',   hubs: CELL,  aliases: ['desc'], help: 'Free-text description entered on the instrument.' },
  application:  { label: 'Application',       kind: 'text',   hubs: BOTH,  aliases: ['app', 'assay'], help: 'Application or assay, e.g. AOPI, Trypan Blue, dsDNA, RNA, Protein A280.' },
  protocol:     { label: 'Protocol',          kind: 'text',   hubs: BOTH,  aliases: ['proto'], help: 'Protocol name.' },
  project:      { label: 'Project',           kind: 'text',   hubs: BOTH,  aliases: ['proj'], help: 'Project the sample is assigned to.' },
  instrument:   { label: 'Instrument',        kind: 'text',   hubs: BOTH,  aliases: ['sn', 'serial', 'inst'], help: 'Instrument serial number.' },
  resultId:     { label: 'Result ID',         kind: 'text',   hubs: CELL,  aliases: ['id', 'result'], help: 'CellDrop result ID number.' },
  account:      { label: 'Account',           kind: 'text',   hubs: BOTH,  aliases: ['operator', 'user'], help: 'Instrument account or operator who ran the sample.' },
  source:       { label: 'Source',            kind: 'text',   hubs: BOTH,  aliases: ['file', 'folder'], help: 'File, cloud folder or API key the sample was imported from.' },
  viability:    { label: 'Viability',         kind: 'number', hubs: CELL,  aliases: ['via', 'v'], unit: '%', help: 'Viability in percent, 0 to 100.' },
  totalCells:   { label: 'Total cells/mL',    kind: 'number', hubs: CELL,  aliases: ['total', 'cells', 'count', 'conc'], help: 'Total cell concentration in cells/mL, e.g. 1000000 for 1e6.' },
  liveCells:    { label: 'Live cells/mL',     kind: 'number', hubs: CELL,  aliases: ['live'], help: 'Live cell concentration in cells/mL.' },
  deadCells:    { label: 'Dead cells/mL',     kind: 'number', hubs: CELL,  aliases: ['dead'], help: 'Dead cell concentration in cells/mL.' },
  meanDiameter: { label: 'Mean diameter',     kind: 'number', hubs: CELL,  aliases: ['diameter', 'diam', 'size'], unit: ' µm', help: 'Mean cell diameter in µm.' },
  passage:      { label: 'Passage',           kind: 'number', hubs: CELL,  aliases: ['p', 'pass'], help: 'Passage number.' },
  concentration:{ label: 'Concentration',     kind: 'number', hubs: QUANT, aliases: ['conc', 'c'], help: 'Nucleic acid or protein concentration, in the sample’s unit (usually ng/µL).' },
  ratio280:     { label: '260/280',           kind: 'number', hubs: QUANT, aliases: ['260/280', 'a280', '280'], help: 'A260/A280 purity ratio (about 1.8 for pure DNA, 2.0 for RNA).' },
  ratio230:     { label: '260/230',           kind: 'number', hubs: QUANT, aliases: ['260/230', 'a230', '230'], help: 'A260/A230 purity ratio (about 2.0 to 2.2 when clean).' },
  rfu:          { label: 'RFU',               kind: 'number', hubs: QUANT, aliases: [], help: 'Fluorescence reading in RFU.' },
  measured:     { label: 'Measured',          kind: 'date',   hubs: BOTH,  aliases: ['date', 'on', 'run'], help: 'When the sample was measured on the instrument. Use this for dates unless the user says added, imported or uploaded.' },
  added:        { label: 'Added',             kind: 'date',   hubs: BOTH,  aliases: ['imported', 'uploaded', 'created'], help: 'When the sample was added to Data Vault.' },
  images:       { label: 'Images',            kind: 'bool',   hubs: CELL,  aliases: ['image', 'img'], help: 'Whether the sample has its brightfield or fluorescence images attached.' },
  report:       { label: 'PDF report',        kind: 'bool',   hubs: CELL,  aliases: ['pdf'], help: 'Whether the instrument’s PDF report is attached.' },
  qc:           { label: 'QC issues',         kind: 'bool',   hubs: BOTH,  aliases: ['flagged', 'issues', 'review'], help: 'Whether the sample fails or warns against the active QC limits. yes = needs review, no = passes QC.' },
  type:         { label: 'Type',              kind: 'type',   hubs: QUANT, aliases: [], help: 'Measurement type: spectro (UV-Vis absorbance) or fluor (fluorescence).' },
} as const satisfies Record<string, FieldDef>;

export type FieldId = keyof typeof FIELDS;
export const FIELD_IDS = Object.keys(FIELDS) as FieldId[];

export const OPS = ['contains', 'is', 'not', 'lt', 'lte', 'gt', 'gte', 'between', 'after', 'before', 'yes', 'no'] as const;
export type Op = (typeof OPS)[number];

/** Which operators each kind of field takes. */
export const OPS_BY_KIND: Record<FieldKind, Op[]> = {
  text: ['contains', 'is', 'not'],
  number: ['lt', 'lte', 'gt', 'gte', 'is', 'between'],
  date: ['after', 'before', 'between'],
  bool: ['yes', 'no'],
  type: ['is'],
};

/**
 * One condition. Values are strings so one shape covers every kind:
 * numbers are decimal strings, dates are YYYY-MM-DD (inclusive), and
 * `value2` is only used by `between`.
 */
export interface Clause {
  field: FieldId;
  op: Op;
  value: string | null;
  value2: string | null;
}

export const fieldsForHub = (hub: Hub) => FIELD_IDS.filter(id => (FIELDS[id].hubs as readonly Hub[]).includes(hub));

// ─── Validation ────────────────────────────────────────────────────────────

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Returns the clause cleaned up, or null if it can't be applied in this hub. */
export function normalizeClause(c: Clause, hub: Hub): Clause | null {
  const def = FIELDS[c.field] as FieldDef | undefined;
  if (!def || !def.hubs.includes(hub) || !OPS_BY_KIND[def.kind].includes(c.op)) return null;
  const value = c.value?.trim() || null;
  const value2 = c.value2?.trim() || null;
  switch (def.kind) {
    case 'text':
      return value ? { field: c.field, op: c.op, value, value2: null } : null;
    case 'number': {
      if (value == null || !Number.isFinite(Number(value))) return null;
      if (c.op === 'between') {
        if (value2 == null || !Number.isFinite(Number(value2))) return null;
        const [lo, hi] = [Number(value), Number(value2)].sort((a, b) => a - b);
        return { field: c.field, op: c.op, value: String(lo), value2: String(hi) };
      }
      return { field: c.field, op: c.op, value, value2: null };
    }
    case 'date': {
      if (!value || !ISO_DATE.test(value) || isNaN(Date.parse(value))) return null;
      if (c.op === 'between') {
        if (!value2 || !ISO_DATE.test(value2) || isNaN(Date.parse(value2))) return null;
        const [lo, hi] = [value, value2].sort();
        return { field: c.field, op: c.op, value: lo, value2: hi };
      }
      return { field: c.field, op: c.op, value, value2: null };
    }
    case 'bool':
      return { field: c.field, op: c.op, value: null, value2: null };
    case 'type':
      return value === 'spectro' || value === 'fluor' ? { field: c.field, op: c.op, value, value2: null } : null;
  }
}

export const clauseKey = (c: Clause) => `${c.field}|${c.op}|${c.value ?? ''}|${c.value2 ?? ''}`;

/** Adds clauses, dropping exact repeats. */
export function mergeClauses(existing: Clause[], added: Clause[]): Clause[] {
  const seen = new Set(existing.map(clauseKey));
  const out = [...existing];
  for (const c of added) {
    const k = clauseKey(c);
    if (!seen.has(k)) { seen.add(k); out.push(c); }
  }
  return out;
}

// ─── Shorthand ─────────────────────────────────────────────────────────────

const ALIAS = new Map<string, FieldId>();
for (const id of FIELD_IDS) {
  ALIAS.set(id.toLowerCase(), id);
  for (const a of FIELDS[id].aliases) if (!ALIAS.has(a)) ALIAS.set(a, id);
}

/** Resolves a shorthand field name, preferring a field that applies to the hub. */
function resolveField(name: string, hub: Hub): FieldId | null {
  const n = name.toLowerCase();
  // "conc" means cells/mL in the cell hub and concentration in quant.
  for (const id of fieldsForHub(hub)) {
    if (id.toLowerCase() === n || (FIELDS[id].aliases as readonly string[]).includes(n)) return id;
  }
  return ALIAS.get(n) ?? null;
}

/** "1.5e6", "2M", "500k", "80%" → number. */
export function parseNumber(s: string): number | null {
  const m = /^(-?\d*\.?\d+(?:e[+-]?\d+)?)\s*([kmb])?%?$/i.exec(s.trim().replace(/,/g, ''));
  if (!m) return null;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] ?? '').toLowerCase() as 'k' | 'm' | 'b'] ?? 1;
  const n = Number(m[1]) * mult;
  return Number.isFinite(n) ? n : null;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "30d", "2w", "6m", "1y", "today", "yesterday" or YYYY-MM-DD → YYYY-MM-DD. */
export function parseDate(s: string, today = new Date()): string | null {
  const t = s.trim().toLowerCase();
  if (ISO_DATE.test(t) && !isNaN(Date.parse(t))) return t;
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (t === 'today') return isoDay(d);
  if (t === 'yesterday') { d.setDate(d.getDate() - 1); return isoDay(d); }
  const m = /^(\d+)\s*([dwmy])$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]);
  if (m[2] === 'd') d.setDate(d.getDate() - n);
  else if (m[2] === 'w') d.setDate(d.getDate() - 7 * n);
  else if (m[2] === 'm') d.setMonth(d.getMonth() - n);
  else d.setFullYear(d.getFullYear() - n);
  return isoDay(d);
}

const CMP: Record<string, Op> = { '<': 'lt', '<=': 'lte', '>': 'gt', '>=': 'gte', '=': 'is', ':': 'is' };

/** Splits on spaces, keeping "quoted phrases" and field:"quoted values" together. */
function tokenize(q: string): string[] {
  return q.match(/(?:[^\s"]+)?"[^"]*"?|[^\s]+/g) ?? [];
}
const unquote = (s: string) => s.replace(/^"|"$/g, '');

export interface ShorthandResult {
  clauses: Clause[];
  /** Words that aren't shorthand; matched as free text. */
  words: string[];
  /** Shorthand for fields that don't apply on this page, e.g. viability on quantification. */
  ignored: string[];
}

/**
 * Parses shorthand: `viability<80`, `passage>=10`, `260/280:1.7..1.9`,
 * `since:30d`, `before:2026-11-01`, `has:images`, `missing:report`, `qc:yes`,
 * `type:fluor`, `line:HEK293`, `name:"day 3"`. Anything else is a free-text word.
 */
export function parseShorthand(q: string, hub: Hub, today = new Date()): ShorthandResult {
  const clauses: Clause[] = [];
  const words: string[] = [];
  const ignored: string[] = [];
  for (const raw of tokenize(q)) {
    const tok = raw.trim();
    if (!tok) continue;
    const clause = parseToken(tok, hub, today);
    if (clause) { clauses.push(clause); continue; }
    const named = /^([a-z0-9/]+?)(<=|>=|<|>|=|:)./i.exec(tok);
    const field = named ? ALIAS.get(named[1].toLowerCase()) : undefined;
    if (field && !(FIELDS[field].hubs as readonly Hub[]).includes(hub)) ignored.push(tok);
    else words.push(unquote(tok));
  }
  return { clauses, words: words.filter(Boolean), ignored };
}

function parseToken(tok: string, hub: Hub, today: Date): Clause | null {
  const lower = tok.toLowerCase();

  // has:images / missing:images / no:report
  const flag = /^(has|with|missing|no|without):(\w+)$/.exec(lower);
  if (flag) {
    const field = resolveField(flag[2], hub);
    if (!field || FIELDS[field].kind !== 'bool') return null;
    const op: Op = flag[1] === 'has' || flag[1] === 'with' ? 'yes' : 'no';
    return normalizeClause({ field, op, value: null, value2: null }, hub);
  }

  // since:30d / after:2026-01-01 / before:… / on:2026-12-01
  const when = /^(since|after|from|before|until|on)(?:\.(added|measured))?:(.+)$/.exec(lower);
  if (when) {
    const date = parseDate(when[3], today);
    if (!date) return null;
    const field: FieldId = when[2] === 'added' ? 'added' : 'measured';
    if (when[1] === 'on') return normalizeClause({ field, op: 'between', value: date, value2: date }, hub);
    const op: Op = when[1] === 'before' || when[1] === 'until' ? 'before' : 'after';
    return normalizeClause({ field, op, value: date, value2: null }, hub);
  }

  // field<op>value
  const m = /^([a-z0-9/]+?)(<=|>=|<|>|=|:)(.+)$/i.exec(tok);
  if (!m) return null;
  const field = resolveField(m[1], hub);
  if (!field) return null;
  const def: FieldDef = FIELDS[field];
  const rawValue = unquote(m[3]);
  const op = CMP[m[2]];

  switch (def.kind) {
    case 'number': {
      const range = /^(.+?)\.\.(.+)$/.exec(rawValue);
      if (range && op === 'is') {
        const a = parseNumber(range[1]), b = parseNumber(range[2]);
        if (a == null || b == null) return null;
        return normalizeClause({ field, op: 'between', value: String(a), value2: String(b) }, hub);
      }
      const n = parseNumber(rawValue);
      return n == null ? null : normalizeClause({ field, op, value: String(n), value2: null }, hub);
    }
    case 'text':
      if (op !== 'is') return null;
      // field:value means contains; field="value" means exactly; field:-value means not.
      // A result ID is a number: id:168 must not match 1680.
      if (rawValue.startsWith('-')) return normalizeClause({ field, op: 'not', value: rawValue.slice(1), value2: null }, hub);
      return normalizeClause({ field, op: m[2] === '=' || field === 'resultId' ? 'is' : 'contains', value: rawValue, value2: null }, hub);
    case 'bool': {
      if (op !== 'is') return null;
      const yes = ['yes', 'y', 'true', '1'].includes(rawValue.toLowerCase());
      const no = ['no', 'n', 'false', '0'].includes(rawValue.toLowerCase());
      return yes || no ? normalizeClause({ field, op: yes ? 'yes' : 'no', value: null, value2: null }, hub) : null;
    }
    case 'type': {
      const v = rawValue.toLowerCase();
      const value = ['uv', 'uv-vis', 'uvvis', 'spectro', 'absorbance', 'abs'].includes(v) ? 'spectro'
        : ['fluor', 'fluorescence', 'fl'].includes(v) ? 'fluor' : null;
      return value ? normalizeClause({ field, op: 'is', value, value2: null }, hub) : null;
    }
    case 'date': {
      const range = /^(.+?)\.\.(.+)$/.exec(rawValue);
      if (range) {
        const a = parseDate(range[1], today), b = parseDate(range[2], today);
        return a && b ? normalizeClause({ field, op: 'between', value: a, value2: b }, hub) : null;
      }
      const d = parseDate(rawValue, today);
      if (!d) return null;
      if (m[2] === '<' || m[2] === '<=') return normalizeClause({ field, op: 'before', value: d, value2: null }, hub);
      if (m[2] === '>' || m[2] === '>=') return normalizeClause({ field, op: 'after', value: d, value2: null }, hub);
      // measured:2026-12-01 is that day; measured:30d is since then.
      return ISO_DATE.test(rawValue)
        ? normalizeClause({ field, op: 'between', value: d, value2: d }, hub)
        : normalizeClause({ field, op: 'after', value: d, value2: null }, hub);
    }
  }
}

/** Words that suggest a sentence rather than shorthand or a name. */
const ENGLISH = new Set([
  'below', 'above', 'under', 'over', 'than', 'less', 'more', 'greater', 'fewer', 'least', 'most',
  'last', 'past', 'since', 'before', 'after', 'between', 'during', 'from', 'this', 'week', 'weeks',
  'month', 'months', 'year', 'days', 'today', 'yesterday', 'with', 'without', 'missing', 'no', 'not',
  'and', 'or', 'of', 'in', 'on', 'that', 'which', 'where', 'have', 'has', 'show', 'find', 'all', 'any',
  'low', 'high', 'poor', 'good', 'failed', 'failing', 'passing', 'flagged', 'images', 'viability',
]);

/** True when the free-text words read like a sentence worth sending to Claude. */
export function looksLikeEnglish(words: string[]): boolean {
  if (words.length >= 4) return true;
  return words.length >= 2 && words.some(w => ENGLISH.has(w.toLowerCase()));
}

// ─── Labels ────────────────────────────────────────────────────────────────

const fmtNumber = (v: string) => {
  const n = Number(v);
  // 1500000 → "1.5e6"
  if (Math.abs(n) >= 1e5) return Number(n.toExponential(2)).toExponential().replace('e+', 'e');
  return n.toLocaleString(undefined, { maximumFractionDigits: 3 });
};
const fmtDate = (v: string) => {
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

export function clauseLabel(c: Clause): string {
  const def: FieldDef = FIELDS[c.field];
  const unit = def.unit ?? '';
  switch (def.kind) {
    case 'text':
      if (c.field === 'any') return c.op === 'not' ? `Not “${c.value}”` : `“${c.value}”`;
      return `${def.label} ${c.op === 'is' ? 'is' : c.op === 'not' ? 'excludes' : 'contains'} “${c.value}”`;
    case 'number': {
      const sym = { lt: '<', lte: '≤', gt: '>', gte: '≥', is: '=' }[c.op as 'lt'];
      if (c.op === 'between') return `${def.label} ${fmtNumber(c.value!)}–${fmtNumber(c.value2!)}${unit}`;
      return `${def.label} ${sym} ${fmtNumber(c.value!)}${unit}`;
    }
    case 'date':
      if (c.op === 'between') return c.value === c.value2 ? `${def.label} on ${fmtDate(c.value!)}` : `${def.label} ${fmtDate(c.value!)} – ${fmtDate(c.value2!)}`;
      return `${def.label} ${c.op === 'after' ? 'since' : 'before'} ${fmtDate(c.value!)}`;
    case 'bool':
      if (c.field === 'qc') return c.op === 'yes' ? 'Needs QC review' : 'Passes QC';
      return c.op === 'yes' ? `Has ${def.label.toLowerCase()}` : `No ${def.label.toLowerCase()}`;
    case 'type':
      return c.value === 'fluor' ? 'Fluorescence only' : 'UV-Vis only';
  }
}

// ─── Matching ──────────────────────────────────────────────────────────────

export interface MatchContext {
  projectNames: Map<string, string>;
  /** Samples with QC warnings or failures. */
  flagged: Set<string>;
}

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

function meta(sample: LabSample, ...names: string[]): unknown {
  const wanted = names.map(norm);
  for (const [k, v] of Object.entries(sample.metadata ?? {})) {
    if (wanted.includes(norm(k))) return v;
  }
  return undefined;
}

const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') { const n = parseFloat(v.replace(/,/g, '')); return Number.isFinite(n) ? n : null; }
  return null;
};
const str = (v: unknown) => (v == null ? '' : String(v));

function toMillis(v: unknown): number | null {
  if (!v) return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'object' && 'seconds' in (v as object)) return (v as { seconds: number }).seconds * 1000;
  if (typeof v === 'string' || typeof v === 'number') { const t = new Date(v).getTime(); return isNaN(t) ? null : t; }
  return null;
}

function sourceText(s: LabSample): string {
  const src = s.importSource;
  if (!src) return '';
  if (src.via === 'cloud-folder') return `${src.folderName} ${src.fileName}`;
  if (src.via === 'api') return `${src.keyName} ${src.fileName ?? ''}`;
  return src.fileName;
}

export function textValue(s: LabSample, field: FieldId, ctx: MatchContext): string {
  switch (field) {
    case 'name': return s.sampleName;
    case 'cellLine': return str(meta(s, 'Cell Line/Note', 'Cell Line', 'Cell Type', 'Note'));
    case 'description': return str(meta(s, 'Description'));
    case 'application': return s.application;
    case 'protocol': return str(s.metadata?.protocolName ?? meta(s, 'Protocol', 'Protocol Name'));
    case 'project': return s.projectId ? ctx.projectNames.get(s.projectId) ?? '' : '';
    case 'instrument': return str(meta(s, 'Instrument SN', 'Serial Number', 'SN', 'Instrument'));
    case 'resultId': return str(meta(s, 'Result ID', 'ResultID'));
    case 'account': return str(s.metadata?.operator ?? meta(s, 'Account', 'Operator', 'User'));
    case 'source': return sourceText(s);
    case 'any':
      return (['name', 'cellLine', 'description', 'application', 'protocol', 'project', 'resultId', 'instrument'] as FieldId[])
        .map(f => textValue(s, f, ctx)).join(' ');
    default: return '';
  }
}

export function numberValue(s: LabSample, field: FieldId): number | null {
  const cc = s.metadata?.cellCountData;
  switch (field) {
    case 'viability': return num(cc?.viability) ?? num(meta(s, 'Viability', '% Viability'));
    case 'totalCells': return num(cc?.totalCells) ?? num(meta(s, 'TotalCells/mL', 'Total Cells/mL'));
    case 'liveCells': return num(cc?.liveCells) ?? num(meta(s, 'LiveCells/mL', 'Live Cells/mL'));
    case 'deadCells': return num(cc?.deadCells) ?? num(meta(s, 'DeadCells/mL', 'Dead Cells/mL'));
    case 'meanDiameter': return num(cc?.meanDiameter) ?? num(meta(s, 'Mean Diameter', 'MeanDiameter', 'Mean Diameter (um)'));
    case 'passage': return num(meta(s, 'Passage', 'Passage Number', 'Passage #'));
    case 'concentration': return num(s.concentration);
    case 'ratio280': return num(s.ratios?.['260/280']);
    case 'ratio230': return num(s.ratios?.['260/230']);
    case 'rfu': return num(s.rfu);
    default: return null;
  }
}

const hasImages = (s: LabSample) =>
  !!(s.imageUrl || (s.images && ['bf', 'red', 'green', 'result'].some(k => s.images![k])));

/** Same rounding as the ≤/≥ comparisons people expect from typed values. */
const EPS = 1e-9;

export function matchesClause(s: LabSample, c: Clause, ctx: MatchContext): boolean {
  const def: FieldDef = FIELDS[c.field];
  switch (def.kind) {
    case 'text': {
      const hay = textValue(s, c.field, ctx).toLowerCase();
      const needle = (c.value ?? '').toLowerCase();
      if (c.op === 'is') {
        if (c.field === 'resultId') return hay.trim().replace(/^0+/, '') === needle.trim().replace(/^0+/, '');
        return hay.trim() === needle;
      }
      if (c.op === 'not') return !hay.includes(needle);
      return hay.includes(needle);
    }
    case 'number': {
      const v = numberValue(s, c.field);
      if (v == null) return false;
      const a = Number(c.value);
      switch (c.op) {
        case 'lt': return v < a - EPS;
        case 'lte': return v <= a + EPS;
        case 'gt': return v > a + EPS;
        case 'gte': return v >= a - EPS;
        case 'is': return Math.abs(v - a) <= Math.max(EPS, Math.abs(a) * 1e-6);
        case 'between': return v >= a - EPS && v <= Number(c.value2) + EPS;
        default: return false;
      }
    }
    case 'date': {
      const t = toMillis(c.field === 'added' ? s.createdAt : s.measuredAt);
      if (t == null) return false;
      const day = isoDay(new Date(t));
      if (c.op === 'after') return day >= c.value!;
      if (c.op === 'before') return day < c.value!;
      return day >= c.value! && day <= c.value2!;
    }
    case 'bool': {
      const v = c.field === 'images' ? hasImages(s)
        : c.field === 'report' ? !!s.images?.report
        : c.field === 'qc' ? ctx.flagged.has(s.id ?? '')
        : false;
      return c.op === 'yes' ? v : !v;
    }
    case 'type':
      return s.sampleType === c.value;
  }
}

/** Every clause must match; free-text words must each appear somewhere. */
export function matchesSearch(s: LabSample, clauses: Clause[], words: string[], ctx: MatchContext): boolean {
  for (const c of clauses) if (!matchesClause(s, c, ctx)) return false;
  if (words.length) {
    const hay = textValue(s, 'any', ctx).toLowerCase();
    for (const w of words) if (!hay.includes(w.toLowerCase())) return false;
  }
  return true;
}

// ─── For the plain-English route ───────────────────────────────────────────

/** JSON schema of the model's answer (structured outputs). */
export function clauseResponseSchema(hub: Hub) {
  const fields = fieldsForHub(hub);
  return {
    type: 'object',
    additionalProperties: false,
    required: ['clauses', 'notUnderstood'],
    properties: {
      clauses: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['field', 'op', 'value', 'value2'],
          properties: {
            field: { type: 'string', enum: fields },
            op: { type: 'string', enum: [...OPS] },
            value: { type: ['string', 'null'] },
            value2: { type: ['string', 'null'] },
          },
        },
      },
      notUnderstood: { type: ['string', 'null'] },
    },
  } as const;
}

/** The field list as the model sees it. */
export function describeFieldsForModel(hub: Hub): string {
  return fieldsForHub(hub).map(id => {
    const d: FieldDef = FIELDS[id];
    return `- ${id} (${d.kind}; ops: ${OPS_BY_KIND[d.kind].join(', ')}): ${d.help}`;
  }).join('\n');
}
