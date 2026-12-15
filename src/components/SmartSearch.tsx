"use client";

import { useState } from 'react';
import { Loader2, Search, Sparkles, X } from 'lucide-react';
import type { Hub } from '@/lib/HubContext';
import {
  Clause,
  clauseKey,
  clauseLabel,
  FIELDS,
  isoDay,
  mergeClauses,
  normalizeClause,
  parseShorthand,
} from '@/lib/smartSearch';

interface Props {
  hub: Hub;
  query: string;
  setQuery: (v: string) => void;
  clauses: Clause[];
  setClauses: (v: Clause[]) => void;
  /** The box holds a sentence that applies on Enter. */
  queryIsEnglish: boolean;
  applications: string[];
  projectNames: string[];
  getIdToken: () => Promise<string>;
}

const PLACEHOLDER: Record<Hub, string> = {
  cell: 'e.g. HEK293 below 80% viability',
  quant: 'e.g. RNA with 260/280 under 1.9',
};

const EXAMPLES: Record<Hub, string[]> = {
  cell: ['viability<80', 'since:30d', 'missing:images', 'passage>10'],
  quant: ['260/280<1.7', 'type:fluor', 'since:7d', 'qc:yes'],
};

export function SmartSearch({
  hub, query, setQuery, clauses, setClauses, queryIsEnglish, applications, projectNames, getIdToken,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);

  const ignoredNow = parseShorthand(query, hub).ignored;
  const addClauses = (added: Clause[]) => setClauses(mergeClauses(clauses, added));

  /** Turns free words into "Anything contains …" chips. */
  const wordClauses = (words: string[]) =>
    words
      .map(w => normalizeClause({ field: 'any', op: 'contains', value: w, value2: null }, hub))
      .filter((c): c is Clause => c != null);

  async function askClaude(text: string) {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch('/api/search/parse', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${await getIdToken()}` },
        body: JSON.stringify({
          query: text,
          hub,
          today: isoDay(new Date()),
          applications: applications.slice(0, 50),
          projects: projectNames.slice(0, 100),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Plain-English search is unavailable right now.');
      const found: Clause[] = (body.clauses ?? [])
        .map((c: Clause) => normalizeClause(c, hub))
        .filter((c: Clause | null): c is Clause => c != null);
      if (found.length === 0) {
        setNote({ text: body.notUnderstood || 'Couldn’t turn that into a search. Try different words or shorthand.', tone: 'error' });
        return;
      }
      addClauses(found);
      setQuery('');
      if (body.notUnderstood) setNote({ text: `Left out: ${body.notUnderstood}`, tone: 'info' });
    } catch (err) {
      // Fall back to a plain text search so Enter still does something.
      const { clauses: sh, words } = parseShorthand(text, hub);
      addClauses([...sh, ...wordClauses(words)]);
      setQuery('');
      setNote({ text: `${(err as Error).message} Searched for the words instead.`, tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    const text = query.trim();
    if (!text || busy) return;
    if (queryIsEnglish) { void askClaude(text); return; }
    const { clauses: sh, words } = parseShorthand(text, hub);
    addClauses([...sh, ...wordClauses(words)]);
    setQuery('');
    setNote(null);
  }

  const remove = (c: Clause) => setClauses(clauses.filter(x => clauseKey(x) !== clauseKey(c)));

  return (
    <div className="space-y-2.5">
      <form
        role="search"
        onSubmit={e => { e.preventDefault(); submit(); }}
        className="relative"
      >
        {busy
          ? <Loader2 className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-brand animate-spin pointer-events-none" />
          : <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />}
        <input
          type="search"
          aria-label="Search samples"
          aria-describedby="smart-search-hint"
          placeholder={PLACEHOLDER[hub]}
          className="field pl-10"
          value={query}
          disabled={busy}
          onChange={e => { setQuery(e.target.value); if (note?.tone === 'info') setNote(null); }}
        />
      </form>

      <p id="smart-search-hint" className="text-[13px] leading-5 text-slate-500 min-h-5" aria-live="polite">
        {busy ? (
          'Reading your search…'
        ) : queryIsEnglish ? (
          <span className="inline-flex items-center gap-1.5 text-brand">
            <Sparkles className="h-3.5 w-3.5" /> Press Enter to search in plain English
          </span>
        ) : ignoredNow.length > 0 ? (
          <span className="text-dead">{ignoredNow.join(', ')} {ignoredNow.length === 1 ? 'doesn’t' : 'don’t'} apply to {hub === 'cell' ? 'cell counting' : 'quantification'}.</span>
        ) : note ? (
          <span className={note.tone === 'error' ? 'text-dead' : undefined}>{note.text}</span>
        ) : query.trim() ? (
          'Filtering as you type. Press Enter to keep it.'
        ) : (
          'Type a name, a sentence, or shorthand.'
        )}
      </p>

      {clauses.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Search filters">
          {clauses.map(c => (
            <li key={clauseKey(c)}>
              <span className="inline-flex items-center gap-1 h-8 pl-3 pr-1 rounded-full bg-brand-soft text-brand text-sm font-medium max-w-full">
                <span className="truncate">{clauseLabel(c)}</span>
                <button
                  type="button"
                  onClick={() => remove(c)}
                  className="h-6 w-6 shrink-0 grid place-items-center rounded-full hover:bg-blue-100"
                  aria-label={`Remove ${clauseLabel(c)}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            </li>
          ))}
          {clauses.length > 1 && (
            <li>
              <button type="button" onClick={() => { setClauses([]); setNote(null); }} className="h-8 px-2 text-sm font-medium text-slate-500 hover:text-slate-800">
                Clear all
              </button>
            </li>
          )}
        </ul>
      ) : !query.trim() && (
        <div className="flex flex-wrap gap-1.5" aria-label="Example searches">
          {EXAMPLES[hub].map(ex => (
            <button
              key={ex}
              type="button"
              className="chip h-7 px-3 text-[13px] font-mono text-slate-600"
              onClick={() => { const { clauses: c } = parseShorthand(ex, hub); addClauses(c); }}
            >
              {ex}
            </button>
          ))}
        </div>
      )}

      <details className="text-[13px] text-slate-500 group">
        <summary className="cursor-pointer select-none hover:text-slate-800 w-fit">Search tips</summary>
        <div className="mt-2 space-y-1.5 leading-5">
          <p>Write what you want, e.g. <em>{PLACEHOLDER[hub].replace(/^e\.g\. /, '')}</em>, and press Enter.</p>
          <p>Or use shorthand, which filters as you type:</p>
          <ul className="space-y-0.5 font-mono text-[12px] text-slate-600">
            {hub === 'cell' ? (
              <>
                <li>viability&lt;80 · live&gt;1e6 · diameter:10..14</li>
                <li>passage&gt;=10 · line:HEK293 · id:168</li>
                <li>has:images · missing:report</li>
              </>
            ) : (
              <>
                <li>260/280&lt;1.7 · 260/230:1.8..2.2</li>
                <li>conc&gt;50 · rfu&gt;1000 · app:RNA</li>
                <li>type:uv · type:fluor</li>
              </>
            )}
            <li>since:30d · before:2026-11-01 · since.added:7d</li>
            <li>qc:yes · project:&quot;Lot 4&quot; · sn:07097</li>
          </ul>
          <p>Fields: {Object.values(FIELDS).filter(f => (f.hubs as readonly Hub[]).includes(hub)).map(f => f.label.toLowerCase()).join(', ')}.</p>
        </div>
      </details>
    </div>
  );
}
