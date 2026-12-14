"use client";

// Whose data the dashboard and hub pages show. Shared by every page and
// remembered between visits.
//
//   all     my samples plus everything shared into my labs
//   mine    samples I imported
//   lab     everything shared into one lab (mine included)
//   shared  samples other people shared into my labs
//
// Sharing in Data Vault is always through a lab (samples.sharedWithLabId).
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { useLabs } from '@/hooks/useLabs';
import type { Lab } from '@/components/labService';

export type DataScope = 'all' | 'mine' | 'lab' | 'shared';

export const SCOPE_LABEL: Record<DataScope, string> = {
  all: 'All data',
  mine: 'My data',
  lab: 'Lab',
  shared: 'Shared with me',
};

interface ScopeState {
  scope: DataScope;
  /** Set when scope is 'lab'. */
  labId: string | null;
}

interface ScopeContextValue extends ScopeState {
  setScope: (scope: DataScope, labId?: string | null) => void;
  labs: Lab[];
  /** Labs loaded at least once (so an empty list means "in no labs"). */
  labsLoaded: boolean;
  refreshLabs: () => void;
  selectedLab: Lab | null;
}

const STORAGE_KEY = 'dv_scope';
const ScopeContext = createContext<ScopeContextValue | null>(null);

function readStored(): ScopeState {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '');
    if (v && ['all', 'mine', 'lab', 'shared'].includes(v.scope)) {
      return { scope: v.scope, labId: typeof v.labId === 'string' ? v.labId : null };
    }
  } catch { /* nothing stored */ }
  return { scope: 'all', labId: null };
}

export function ScopeProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { labs, loaded: labsLoaded, refresh: refreshLabs } = useLabs(user?.uid);
  const [state, setState] = useState<ScopeState>(() =>
    typeof window === 'undefined' ? { scope: 'all', labId: null } : readStored());

  const setScope = useCallback((scope: DataScope, labId: string | null = null) => {
    const next = { scope, labId: scope === 'lab' ? labId : null };
    setState(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }, []);

  // A remembered lab the user has since left, or 'Shared' with no labs:
  // fall back to the first lab, or to all data.
  const effective = useMemo<ScopeState>(() => {
    if (!labsLoaded) return state;
    if (state.scope === 'lab' && !labs.some(l => l.id === state.labId)) {
      return labs.length > 0 ? { scope: 'lab', labId: labs[0].id } : { scope: 'all', labId: null };
    }
    if (state.scope === 'shared' && labs.length === 0) return { scope: 'all', labId: null };
    return state;
  }, [state, labs, labsLoaded]);

  const value = useMemo<ScopeContextValue>(() => ({
    ...effective,
    setScope,
    labs,
    labsLoaded,
    refreshLabs,
    selectedLab: effective.scope === 'lab' ? labs.find(l => l.id === effective.labId) ?? null : null,
  }), [effective, setScope, labs, labsLoaded, refreshLabs]);

  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function useScope() {
  const ctx = useContext(ScopeContext);
  if (!ctx) throw new Error('useScope must be used inside ScopeProvider');
  return ctx;
}

/** "All data", "My data", "Shared with me", or the lab's name. */
export const scopeTitle = (scope: DataScope, lab: Lab | null) =>
  scope === 'lab' ? lab?.name ?? 'Lab' : SCOPE_LABEL[scope];
