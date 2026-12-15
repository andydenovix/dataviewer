// POST /api/search/parse — turns a plain-English sample search into the same
// clauses the shorthand parser produces. The browser applies them; this route
// never reads samples.
//
// Body: { query, hub: 'cell' | 'quant', today: 'YYYY-MM-DD', applications?: string[], projects?: string[] }
// Reply: { clauses: Clause[], notUnderstood: string | null }
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { verifyUserRequest } from '@/lib/firebaseAdmin';
import { adminDbOr503, json } from '@/lib/server/routeHelpers';
import {
  clauseResponseSchema,
  describeFieldsForModel,
  FIELD_IDS,
  normalizeClause,
  OPS,
  type Clause,
} from '@/lib/smartSearch';

export const runtime = 'nodejs';

const MODEL = 'claude-opus-5-5';
const MAX_QUERY = 300;

const Body = z.object({
  query: z.string().trim().min(1).max(MAX_QUERY),
  hub: z.enum(['cell', 'quant']),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  applications: z.array(z.string().max(80)).max(50).optional(),
  projects: z.array(z.string().max(120)).max(100).optional(),
});

const Answer = z.object({
  clauses: z.array(z.object({
    field: z.enum(FIELD_IDS as [string, ...string[]]),
    op: z.enum(OPS),
    value: z.string().nullable(),
    value2: z.string().nullable(),
  })),
  notUnderstood: z.string().nullable(),
});

const SYSTEM = `You turn a scientist's search of their lab results into filter clauses for Data Vault, which stores DeNovix instrument data. Cell counting results come from CellDrop; quantification results are UV-Vis and fluorescence readings from DS-series instruments.

Return clauses that together (all must match) express the search. Rules:
- Use only the fields and operators listed for the page. Every clause has field, op, value and value2; set unused ones to null.
- Numbers are plain decimal strings without units or commas: "80" for 80%, "1000000" for 1e6 or 1M cells/mL.
- Dates are YYYY-MM-DD and inclusive. "Last month" or "past 30 days" means after the date 30 days before today; "last week" is 7 days; "this year" is after January 1 of the current year; "in November" is between the first and last day of that month in the most recent such month not after today.
- "after" means on or after value; "before" means strictly before value; "between" uses value and value2.
- Words like "low viability" without a number: use viability lt "80". "Poor purity" in quantification: ratio280 lt "1.7". Say what you assumed in notUnderstood only if it would surprise the user.
- Generic words that describe the page itself ("samples", "counts", "results", "runs", "cells", "measurements") are not filters.
- A cell line, sample name, or other proper noun with no field stated: use field "any" with op "contains". Prefer cellLine when it is clearly a cell line name (HEK293, CHO, Jurkat, HeLa, Vero, PBMC) on the cell counting page.
- If the user names an application or project from the provided lists, use its exact spelling.
- If part of the search can't be expressed, leave it out and describe that part briefly in notUnderstood; otherwise notUnderstood is null.`;

// Best-effort per-instance limit: a search box shouldn't call the model more than this.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
const recent = new Map<string, number[]>();
function rateLimited(uid: string): boolean {
  const now = Date.now();
  const times = (recent.get(uid) ?? []).filter(t => now - t < WINDOW_MS);
  times.push(now);
  recent.set(uid, times);
  return times.length > MAX_PER_WINDOW;
}

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: 'Plain-English search is not set up on this server.' }, 503);
  const db = adminDbOr503();
  if (db instanceof Response) return db;
  const uid = await verifyUserRequest(req);
  if (!uid) return json({ error: 'Sign in required' }, 401);
  if (rateLimited(uid)) return json({ error: 'Too many searches. Try again in a minute.' }, 429);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: 'Invalid search' }, 400);
  const { query, hub, today, applications = [], projects = [] } = parsed.data;

  const page = hub === 'cell' ? 'Cell counting (CellDrop)' : 'Quantification (UV-Vis and fluorescence)';
  const context = [
    `Page: ${page}`,
    `Today: ${today}`,
    `Fields on this page:\n${describeFieldsForModel(hub)}`,
    applications.length ? `Applications in the user's data: ${applications.join(', ')}` : null,
    projects.length ? `The user's projects: ${projects.join(', ')}` : null,
  ].filter(Boolean).join('\n\n');

  const client = new Anthropic();
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: {
        effort: 'low',
        format: { type: 'json_schema', schema: clauseResponseSchema(hub) },
      },
      system: SYSTEM,
      messages: [{ role: 'user', content: `${context}\n\n<search>${query}</search>` }],
    });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: 'Search is busy. Try again in a moment.' }, 429);
    if (err instanceof Anthropic.APIError) {
      console.error('search/parse: Claude API error', err.status, err.message);
      return json({ error: 'Plain-English search is unavailable right now.' }, 502);
    }
    throw err;
  }

  if (response.stop_reason === 'refusal') {
    return json({ clauses: [], notUnderstood: 'That search could not be interpreted.' });
  }
  if (response.stop_reason === 'max_tokens') {
    return json({ error: 'That search was too complex. Try a shorter one.' }, 422);
  }

  const text = response.content.find(b => b.type === 'text');
  let answer: z.infer<typeof Answer>;
  try {
    answer = Answer.parse(JSON.parse(text?.type === 'text' ? text.text : ''));
  } catch {
    console.error('search/parse: unexpected model output');
    return json({ error: 'Plain-English search is unavailable right now.' }, 502);
  }

  // Keep only clauses that make sense on this page.
  const clauses = answer.clauses
    .map(c => normalizeClause(c as Clause, hub))
    .filter((c): c is Clause => c != null);

  return json({ clauses, notUnderstood: answer.notUnderstood });
}
