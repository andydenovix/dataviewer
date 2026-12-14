"use client";

import { useState, useEffect, useCallback } from 'react';
import { getUserLabs, Lab } from '../components/labService';

interface UseLabsResult {
  labs: Lab[];
  /** True once the first load has finished. */
  loaded: boolean;
  refresh: () => void;
}

export function useLabs(userId: string | undefined): UseLabsResult {
  // Tagged with the user they belong to, so a sign-out or switch never shows stale labs.
  const [state, setState] = useState<{ userId: string; labs: Lab[] } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    getUserLabs(userId)
      .then(labs => { if (!cancelled) setState({ userId, labs }); })
      .catch(err => {
        console.error('Failed to load labs', err);
        if (!cancelled) setState(prev => (prev?.userId === userId ? prev : { userId, labs: [] }));
      });
    return () => { cancelled = true; };
  }, [userId, version]);

  const refresh = useCallback(() => setVersion(v => v + 1), []);
  const current = state && state.userId === userId ? state : null;

  return { labs: current?.labs ?? [], loaded: !userId || !!current, refresh };
}
