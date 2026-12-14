"use client";

// The two analytical hubs, Quantification (UV-Vis / fluorescence) and Cell
// counting. Each has its own page, so the hub comes from the URL: links,
// refreshes and the back button all keep it. The dashboard (/) belongs to
// neither.
import { usePathname } from 'next/navigation';
import type { LabSample } from '@/types';

export type Hub = 'quant' | 'cell';

export const HUB_LABEL: Record<Hub, string> = {
  quant: 'Quantification',
  cell: 'Cell counting',
};

export const HUB_PATH: Record<Hub, string> = {
  quant: '/quantification',
  cell: '/cell-counting',
};

export const hubOfSample = (s: Pick<LabSample, 'sampleType'>): Hub =>
  s.sampleType === 'cell-count' ? 'cell' : 'quant';

/** The hub whose page is showing, or null elsewhere (e.g. the dashboard). */
export function useHubFromPath(): Hub | null {
  const pathname = usePathname();
  if (pathname.startsWith(HUB_PATH.cell)) return 'cell';
  if (pathname.startsWith(HUB_PATH.quant)) return 'quant';
  return null;
}
