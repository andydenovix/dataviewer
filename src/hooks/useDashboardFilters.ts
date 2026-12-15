"use client";

import { useState, useMemo, useCallback, useEffect } from 'react';
import { LabSample } from '@/types';
import { hubOfSample } from '@/lib/HubContext';
import { convertFirestoreTimestampToDate } from '@/lib/utils';
import { createProject, deleteProject, Project } from '@/lib/projectService';
import { Clause, looksLikeEnglish, matchesSearch, MatchContext, normalizeClause, parseShorthand } from '@/lib/smartSearch';

function lsGet<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try { const v = localStorage.getItem(key); return v != null ? JSON.parse(v) : fallback; } catch { return fallback; }
}
function lsSet(key: string, v: any) {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(key, JSON.stringify(v)); } catch {}
}
function ssGetJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try { const v = sessionStorage.getItem(key); return v != null ? JSON.parse(v) : fallback; } catch { return fallback; }
}

interface UseDashboardFiltersProps {
  samples: LabSample[];
  activeHub: 'quant' | 'cell';
  userId: string | undefined;
  refreshProjects: () => void;
  projects: Project[];
  /** IDs of samples with QC warnings or failures. */
  flagged: Set<string>;
}

export interface DashboardFilters {
  /** What's in the search box now. Shorthand in it applies as you type. */
  query: string;
  setQuery: (v: string) => void;
  /** Conditions committed from the search box, shown as chips. */
  clauses: Clause[];
  setClauses: (v: Clause[]) => void;
  /** The box holds a sentence: it applies once sent to Claude, not as you type. */
  queryIsEnglish: boolean;
  filterGroupId: string | null;
  setFilterGroupId: (v: string | null) => void;
  filterProjectId: string;
  setFilterProjectId: (v: string) => void;
  sortConfig: { key: keyof LabSample | 'measuredAt'; direction: 'asc' | 'desc' };
  applications: string[];
  filteredSamples: LabSample[];
  sortedSamples: LabSample[];
  handleSort: (key: keyof LabSample | 'measuredAt') => void;
  handleProjectFilterChange: (e: React.ChangeEvent<HTMLSelectElement>) => Promise<void>;
  handleDeleteProject: (projects: Project[]) => Promise<void>;
}

export function useDashboardFilters({
  samples,
  activeHub,
  userId,
  refreshProjects,
  projects,
  flagged,
}: UseDashboardFiltersProps): DashboardFilters {
  // Each hub keeps its own search for the browser session.
  const searchKey = `dv_search_${activeHub}`;
  const [query, setQueryRaw] = useState(() => ssGetJson<{ query?: string }>(searchKey, {}).query ?? '');
  const [clauses, setClausesRaw] = useState<Clause[]>(() =>
    (ssGetJson<{ clauses?: Clause[] }>(searchKey, {}).clauses ?? [])
      .map(c => normalizeClause(c, activeHub))
      .filter((c): c is Clause => c != null)
  );
  const [filterGroupId, setFilterGroupId] = useState<string | null>(null);
  const [filterProjectId, setFilterProjectId] = useState('all');
  const [sortConfig, setSortConfig] = useState<{
    key: keyof LabSample | 'measuredAt';
    direction: 'asc' | 'desc';
  }>(() => lsGet('dv_sort', { key: 'measuredAt', direction: 'desc' }));

  useEffect(() => {
    try { sessionStorage.setItem(searchKey, JSON.stringify({ query, clauses })); } catch {}
  }, [searchKey, query, clauses]);
  const setQuery = useCallback((v: string) => setQueryRaw(v), []);
  const setClauses = useCallback((v: Clause[]) => setClausesRaw(v), []);

  const live = useMemo(() => parseShorthand(query, activeHub), [query, activeHub]);
  const queryIsEnglish = useMemo(() => looksLikeEnglish(live.words), [live.words]);
  const matchContext = useMemo<MatchContext>(() => ({
    projectNames: new Map(projects.filter(p => p.id).map(p => [p.id!, p.name])),
    flagged,
  }), [projects, flagged]);

  const applications = useMemo(
    () => Array.from(new Set(samples.map(s => s.application))),
    [samples]
  );

  const filteredSamples = useMemo(() => {
    const hubSamples = samples.filter(s => {
      // By sample type only, the same rule the hub queries use.
      return hubOfSample(s) === activeHub;
    });

    // A sentence in the box waits for Enter; shorthand and names apply as typed.
    const allClauses = [...clauses, ...live.clauses];
    const words = queryIsEnglish ? [] : live.words;

    return hubSamples.filter(sample => {
      const matchesGroup = !filterGroupId || sample.replicateGroupId === filterGroupId;
      const matchesProject = filterProjectId === 'all' || (sample.projectId || '') === filterProjectId;
      return matchesGroup && matchesProject && matchesSearch(sample, allClauses, words, matchContext);
    });
  }, [samples, activeHub, clauses, live, queryIsEnglish, matchContext, filterGroupId, filterProjectId]);

  const sortedSamples = useMemo(
    () =>
      [...filteredSamples].sort((a, b) => {
        if (sortConfig.key === 'measuredAt') {
          const dateA = convertFirestoreTimestampToDate(a.measuredAt)?.getTime() ?? 0;
          const dateB = convertFirestoreTimestampToDate(b.measuredAt)?.getTime() ?? 0;
          return sortConfig.direction === 'asc' ? dateA - dateB : dateB - dateA;
        }
        const aVal = a[sortConfig.key as keyof LabSample];
        const bVal = b[sortConfig.key as keyof LabSample];
        if (typeof aVal === 'number' && typeof bVal === 'number')
          return sortConfig.direction === 'asc' ? aVal - bVal : bVal - aVal;
        if (sortConfig.key === 'ratios') {
          const aRatio = a.ratios?.['260/280'] ?? a.ratios?.['260/230'] ?? 0;
          const bRatio = b.ratios?.['260/280'] ?? b.ratios?.['260/230'] ?? 0;
          return sortConfig.direction === 'asc' ? aRatio - bRatio : bRatio - aRatio;
        }
        const strA = String(aVal ?? '').toLowerCase();
        const strB = String(bVal ?? '').toLowerCase();
        return sortConfig.direction === 'asc' ? strA.localeCompare(strB) : strB.localeCompare(strA);
      }),
    [filteredSamples, sortConfig]
  );

  const handleSort = useCallback((key: keyof LabSample | 'measuredAt') => {
    setSortConfig(prev => {
      const next = { key, direction: (prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc') as 'asc' | 'desc' };
      lsSet('dv_sort', next);
      return next;
    });
  }, []);

  const handleProjectFilterChange = useCallback(
    async (e: React.ChangeEvent<HTMLSelectElement>) => {
      const val = e.target.value;
      if (val === 'CREATE_NEW') {
        const name = window.prompt('Enter name for the new project:');
        if (name && name.trim() && userId) {
          try {
            const newId = await createProject(name.trim(), userId);
            refreshProjects();
            setFilterProjectId(newId);
          } catch (err) {
            console.error('Failed to create project', err);
          }
        }
      } else {
        setFilterProjectId(val);
      }
    },
    [userId, refreshProjects]
  );

  const handleDeleteProject = useCallback(
    async (projects: Project[]) => {
      if (filterProjectId === 'all' || filterProjectId === '') return;
      const project = projects.find(p => p.id === filterProjectId);
      if (
        !window.confirm(
          `Delete project "${project?.name}"? Samples will not be deleted but will become unassigned.`
        )
      )
        return;
      try {
        await deleteProject(filterProjectId);
        setFilterProjectId('all');
        refreshProjects();
      } catch (err) {
        console.error('Failed to delete project', err);
      }
    },
    [filterProjectId, refreshProjects]
  );

  return {
    query,
    setQuery,
    clauses,
    setClauses,
    queryIsEnglish,
    filterGroupId,
    setFilterGroupId,
    filterProjectId,
    setFilterProjectId,
    sortConfig,
    applications,
    filteredSamples,
    sortedSamples,
    handleSort,
    handleProjectFilterChange,
    handleDeleteProject,
  };
}
