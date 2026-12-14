"use client";

import React, { useState } from 'react';
import { LabSample } from '../types';
import { ChevronLeft, ChevronRight, Copy, Check, Upload, Loader2, Info, Microscope, Beaker, FileText } from 'lucide-react';
import { ScreenHeader } from './ui/Sheet';
import { RatioDisplay } from './RatioDisplay';
import { BRAND_COLOR } from '@/lib/constants';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { doc, updateDoc } from 'firebase/firestore';
import { db, storage } from '@/lib/firebase';
import dynamic from 'next/dynamic';

const Plot = dynamic(
  () => import('react-plotly.js').then(mod => mod.default || (mod as any).default || mod),
  { 
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center bg-slate-50 min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-slate-400" />
      </div>
    )
  }
);

export interface SampleViewerProps {
  sample: LabSample;
  onClose: () => void;
}

type ImageType = 'bf' | 'red' | 'green' | 'result';

const IMAGE_TYPE_LABELS: Record<ImageType, { label: string; description: string }> = {
  bf: { label: 'Brightfield', description: 'Brightfield: structural overview' },
  red: { label: 'Red · PI', description: 'Red channel, propidium iodide (dead cells)' },
  green: { label: 'Green · AO', description: 'Green channel, acridine orange (live cells)' },
  result: { label: 'Result', description: 'Overlay of brightfield, red and green' },
};

export const SampleViewer: React.FC<SampleViewerProps> = ({ sample, onClose }) => {
  const [activeImageType, setActiveImageType] = useState<ImageType>(() => {
    const imageUrls = sample.images || {};
    // images can also hold 'report' (the instrument's PDF), which is not a channel.
    return (['bf', 'result', 'green', 'red'] as ImageType[]).find(t => imageUrls[t]) ?? 'bf';
  });
  const [copiedMetaKey, setCopiedMetaKey] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !sample.id) return;

    setIsUploading(true);
    try {
      const storageRef = ref(storage, `samples/${sample.id}/${activeImageType}_${file.name}`);
      const snapshot = await uploadBytes(storageRef, file);
      const downloadUrl = await getDownloadURL(snapshot.ref);

      const sampleRef = doc(db, 'samples', sample.id);
      await updateDoc(sampleRef, {
        [`images.${activeImageType}`]: downloadUrl
      });
    } catch (error) {
      console.error("Error uploading image:", error);
      alert("Failed to upload image.");
    } finally {
      setIsUploading(false);
    }
  };

  const imageUrls = sample.images || {};
  const currentImageUrl = imageUrls[activeImageType];
  const cellCountData = sample.metadata?.cellCountData;
  const hasSpectralData = sample.data && sample.data.wavelengths?.length > 0;
  const protocolName = sample.metadata?.protocolName;

  const imageTypes: ImageType[] = ['bf', 'red', 'green', 'result'];
  const availableImageTypes = imageTypes.filter(type => imageUrls[type]);

  const handleCopyMeta = (key: string, value: any) => {
    const text = `${key}: ${JSON.stringify(value)}`;
    navigator.clipboard.writeText(text);
    setCopiedMetaKey(key);
    setTimeout(() => setCopiedMetaKey(null), 2000);
  };

  const measured = (() => {
    const d = sample.measuredAt as any;
    if (!d) return null;
    try {
      const date = d instanceof Date ? d : typeof d.toDate === 'function' ? d.toDate() : d.seconds ? new Date(d.seconds * 1000) : new Date(d);
      return isNaN(date.getTime()) ? null : date;
    } catch { return null; }
  })();
  const subtitle = [
    measured?.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
    protocolName || (sample.sampleType === 'cell-count' ? 'Default protocol' : sample.application),
  ].filter(Boolean).join(' · ');

  const metaEntries = sample.metadata
    ? Object.entries(sample.metadata).filter(([key, value]) => {
        const hidden = [
          'replicateStats', 'cellCountData', 'imageMetadata', 'Protocol',
          'Live Cells/mL', 'Dead Cells/mL', 'Total Cells/mL', '% Viability',
          'Live Cell Count', 'Dead Cell Count', 'Total Cell Count', 'Viability',
        ];
        const isDiameter = key.toLowerCase().includes('cells') && key.toLowerCase().includes('um');
        if (hidden.includes(key) || isDiameter) return false;
        return !(value === undefined || value === null || (typeof value === 'object' && Object.keys(value).length === 0));
      })
    : [];

  const viability = cellCountData?.viability;

  return (
    <div className="fixed inset-0 z-[150] bg-surface-bg flex flex-col animate-[fadeIn_120ms_ease-out]">
      <ScreenHeader
        title={sample.sampleName || 'Unnamed sample'}
        subtitle={sample.sampleType === 'cell-count' ? 'Cell count result' : `${sample.application || 'Sample'} result`}
        icon={sample.sampleType === 'cell-count' ? <Microscope className="h-5 w-5" /> : <Beaker className="h-5 w-5" />}
        onBack={onClose}
        backLabel="Back to samples"
      />

      <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden p-4 grid grid-cols-1 lg:grid-cols-[400px_minmax(0,1fr)] gap-4">
        {/* ── Results panel: answer first, then supporting numbers ── */}
        <aside className="v2-card flex flex-col min-h-0 lg:overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5">
            <div>
              <h2 className="text-[22px] leading-7 font-semibold text-slate-900 break-words">{sample.sampleName || 'Unnamed'}</h2>
              {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
            </div>

            {cellCountData && typeof viability === 'number' ? (
              <div className="rounded-2xl bg-slate-100 p-5">
                <p className="flex items-baseline gap-2">
                  <span className="text-[40px] leading-[48px] font-semibold text-slate-900 tabular-nums">{viability.toFixed(1)}%</span>
                  <span className="text-[17px] text-slate-500">viability</span>
                </p>
                <div className="mt-3 h-2.5 rounded-full bg-dead overflow-hidden">
                  <div className="h-full bg-live rounded-full" style={{ width: `${Math.max(0, Math.min(100, viability))}%` }} />
                </div>
              </div>
            ) : typeof sample.concentration === 'number' ? (
              <div className="rounded-2xl bg-slate-100 p-5">
                <p className="flex items-baseline gap-2 flex-wrap">
                  <span className="text-[40px] leading-[48px] font-semibold text-slate-900 tabular-nums">{sample.concentration.toFixed(2)}</span>
                  <span className="text-[17px] text-slate-500">{String(sample.metadata?.unit ?? '')} {sample.application}</span>
                </p>
              </div>
            ) : null}

            {cellCountData ? (
              <div>
                <div className="stat-row"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-live" />Live cells</span><span>{cellCountData.liveCells.toLocaleString()}</span></div>
                <div className="stat-row"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-dead" />Dead cells</span><span>{cellCountData.deadCells.toLocaleString()}</span></div>
                <div className="stat-row"><span>Total cells</span><span>{cellCountData.totalCells.toLocaleString()}</span></div>
                {cellCountData.meanDiameter ? <div className="stat-row"><span>Mean diameter</span><span>{cellCountData.meanDiameter.toFixed(2)} µm</span></div> : null}
              </div>
            ) : sample.ratios && Object.keys(sample.ratios).length > 0 ? (
              <div>
                {Object.entries(sample.ratios).map(([k, v]) => (
                  <div key={k} className="stat-row">
                    <span>{k}</span>
                    <RatioDisplay value={v as number} alert={sample.metadata?.[`${k} Alert`] || sample.metadata?.[`${k} alert`]} />
                  </div>
                ))}
              </div>
            ) : null}

            <details className="group rounded-2xl bg-slate-100" open={!cellCountData && !sample.ratios}>
              <summary className="flex items-center gap-3 px-4 py-3.5 cursor-pointer list-none">
                <Info className="h-5 w-5 text-brand shrink-0" />
                <span className="flex-1">
                  <span className="block text-[15px] font-medium text-slate-900">Details</span>
                  <span className="block text-[13px] text-slate-500">{metaEntries.length} fields from the instrument · click one to copy</span>
                </span>
                <ChevronRight className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-90" />
              </summary>
              <div className="px-2 pb-2">
                <div className="bg-white rounded-xl px-2 py-1 max-h-80 overflow-y-auto">
                  {metaEntries.length === 0 && <p className="px-2 py-3 text-sm text-slate-500">No metadata available</p>}
                  {metaEntries.map(([key, value]) => {
                    const displayValue = typeof value === 'object' ? JSON.stringify(value) : String(value);
                    return (
                      <button
                        key={key}
                        onClick={() => handleCopyMeta(key, value)}
                        className="w-full flex items-center justify-between gap-3 px-2 py-2 border-b border-slate-100 last:border-0 text-left text-sm hover:bg-slate-50 rounded-lg group/row"
                        title="Copy"
                      >
                        <span className="text-slate-500 shrink-0 max-w-[45%] truncate">{key}</span>
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="text-slate-900 truncate">{displayValue}</span>
                          {copiedMetaKey === key
                            ? <Check className="w-3.5 h-3.5 text-live shrink-0" />
                            : <Copy className="w-3.5 h-3.5 text-slate-300 opacity-0 group-hover/row:opacity-100 shrink-0" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </details>
          </div>

          <div className="p-6 pt-4 border-t border-slate-200 flex gap-3">
            <button onClick={onClose} className="btn btn-primary btn-lg flex-1">
              <ChevronLeft className="h-5 w-5" /> Back to samples
            </button>
          </div>
        </aside>

        {/* ── Image / spectrum ── */}
        <section className="relative rounded-2xl overflow-hidden min-h-[420px] bg-slate-200 border border-slate-200">
          {hasSpectralData && (!currentImageUrl || activeImageType === 'result') ? (
            <div className="absolute inset-0 bg-white p-4 pt-20">
              <Plot
                key={`plot-${sample.id}`}
                data={[{
                  x: sample.data!.wavelengths,
                  y: sample.data!.absorbance,
                  type: 'scatter',
                  mode: 'lines',
                  name: sample.sampleName,
                  line: { color: BRAND_COLOR, width: 2.5 },
                }]}
                layout={{
                  autosize: true,
                  margin: { t: 10, b: 50, l: 60, r: 20 },
                  font: { family: 'Roboto, system-ui, sans-serif', size: 13, color: '#5a6472' },
                  xaxis: { title: { text: 'Wavelength (nm)' }, gridcolor: '#eceff3', zeroline: false },
                  yaxis: { title: { text: 'Absorbance (AU)' }, gridcolor: '#eceff3', zeroline: false },
                  paper_bgcolor: '#ffffff',
                  plot_bgcolor: '#ffffff',
                }}
                useResizeHandler
                style={{ width: '100%', height: '100%' }}
                config={{ displaylogo: false, responsive: true }}
              />
            </div>
          ) : currentImageUrl ? (
            <img
              src={currentImageUrl}
              alt={`${sample.sampleName} - ${IMAGE_TYPE_LABELS[activeImageType].label}`}
              className="absolute inset-0 w-full h-full object-contain bg-surface-inverse"
            />
          ) : (
            <label className="absolute inset-0 flex flex-col items-center justify-center gap-3 cursor-pointer hover:bg-slate-300/40 transition-colors">
              <span className="h-14 w-14 rounded-full bg-white flex items-center justify-center text-brand shadow-sm">
                {isUploading ? <Loader2 className="w-6 h-6 animate-spin" /> : <Upload className="w-6 h-6" />}
              </span>
              <span className="text-center">
                <span className="block text-[15px] font-medium text-slate-800">{isUploading ? 'Uploading…' : 'No image yet'}</span>
                <span className="block text-sm text-slate-500">Click to upload the {IMAGE_TYPE_LABELS[activeImageType].label} image</span>
              </span>
              <input type="file" className="hidden" accept="image/*" onChange={handleImageUpload} disabled={isUploading} />
            </label>
          )}

          {/* Floating channel switcher */}
          {(availableImageTypes.length > 0 || sample.sampleType === 'cell-count') && (
            <div className="absolute top-4 left-4 right-4 flex flex-wrap items-start gap-2 pointer-events-none">
              <div className="segmented bg-white/95 shadow-md pointer-events-auto" role="group" aria-label="Image">
                {imageTypes.map(type => (
                  <button
                    key={type}
                    className="segment px-4"
                    aria-pressed={activeImageType === type}
                    onClick={() => setActiveImageType(type)}
                    title={IMAGE_TYPE_LABELS[type].description}
                  >
                    {IMAGE_TYPE_LABELS[type].label}
                    {!imageUrls[type] && <span className="sr-only"> (no image)</span>}
                  </button>
                ))}
              </div>
              {imageUrls.report && (
                <a
                  href={imageUrls.report}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="segmented bg-white/95 shadow-md pointer-events-auto px-4 py-1.5 text-sm font-medium flex items-center gap-1.5 hover:text-slate-900"
                  title="Open the instrument's PDF report for this sample"
                >
                  <FileText className="w-4 h-4" aria-hidden="true" />
                  PDF report
                </a>
              )}
            </div>
          )}

          {/* Live / dead legend */}
          {cellCountData && (
            <div className="absolute bottom-4 left-4 chip-dark pointer-events-none">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-live" />Live {cellCountData.liveCells.toLocaleString()}</span>
              <span className="flex items-center gap-1.5 ml-2"><span className="h-2.5 w-2.5 rounded-full bg-dead" />Dead {cellCountData.deadCells.toLocaleString()}</span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
