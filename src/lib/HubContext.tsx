"use client";

// Which hub (Quantification or Cell counting) the dashboard shows. Lives above
// the page so the header can host the hub switcher as a centred segmented
// control, like the CellDrop v2 screens.
import React, { createContext, useContext, useState } from 'react';

export type Hub = 'quant' | 'cell';

const HubContext = createContext<{ hub: Hub; setHub: (h: Hub) => void } | null>(null);

export function HubProvider({ children }: { children: React.ReactNode }) {
  const [hub, setHub] = useState<Hub>('quant');
  return <HubContext.Provider value={{ hub, setHub }}>{children}</HubContext.Provider>;
}

export function useHub() {
  const ctx = useContext(HubContext);
  if (!ctx) throw new Error('useHub must be used inside HubProvider');
  return ctx;
}

export const HUB_LABEL: Record<Hub, string> = {
  quant: 'Quantification',
  cell: 'Cell counting',
};
