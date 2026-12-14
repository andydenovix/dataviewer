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

/**
 * Which sample types each hub holds. The one place that decides it: queries,
 * filters and the dashboard all use this. Images belong to cell counting
 * (CellDrop); 'image' samples are a legacy type kept with them.
 */
export const HUB_SAMPLE_TYPES: Record<Hub, LabSample['sampleType'][]> = {
  cell: ['cell-count', 'image'],
  quant: ['spectro', 'fluor'],
};

export const hubOfSample = (s: Pick<LabSample, 'sampleType'>): Hub =>
  HUB_SAMPLE_TYPES.cell.includes(s.sampleType) ? 'cell' : 'quant';

/** The hub whose page is showing, or null elsewhere (e.g. the dashboard). */
export function useHubFromPath(): Hub | null {
  const pathname = usePathname();
  if (pathname.startsWith(HUB_PATH.cell)) return 'cell';
  if (pathname.startsWith(HUB_PATH.quant)) return 'quant';
  return null;
}
