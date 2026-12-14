"use client";

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { db } from '@/lib/firebase';
import { doc, updateDoc, deleteDoc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { LabSample } from '../types';
import { convertFirestoreTimestampToDate } from '@/lib/utils';
import { exportSamplesToCSV } from '@/lib/exportUtils';
import { useAuth } from '@/lib/AuthContext';
import { useSamples, PAGE_SIZE } from '@/hooks/useSamples';
import { useProjects } from '@/hooks/useProjects';
import { useLabs } from '@/hooks/useLabs';
import { useDashboardFilters } from '@/hooks/useDashboardFilters';
import { useDashboardModals } from '@/hooks/useDashboardModals';
import { SpectralPlot } from './SpectralPlot';
import { FileUpload } from './FileUpload';
import { ErrorBoundary } from './ErrorBoundary';
import { Search, ChevronDown, ChevronRight, ChevronLeft, Edit2, AlertCircle, CheckCircle2, Plus, ArrowUpDown, ArrowUp, ArrowDown, Trash2, AlertTriangle, Layers, X, Beaker, Printer, Folder, Share2, Users, Smartphone, Settings, AlignJustify, Download, RotateCcw, Clock, ChevronsDown, TrendingUp, Activity, FlaskConical, FileText, Scan, PlayCircle, KeyRound, FolderSync, UploadCloud } from 'lucide-react';
import { AdminPanel } from './AdminPanel';
import { IngestKeysPanel } from './IngestKeysPanel';
import { CloudFoldersPanel } from './CloudFoldersPanel';
import { usePersonalQCProfile } from '@/hooks/usePersonalQCProfile';
import { evaluateSampleQC } from '@/lib/qcService';
import { QCViolation } from '../types';
import { ReplicateManager } from './ReplicateManager';
import { shareSamplesWithLab, createLab, joinLab, deleteLab } from './labService';
import { RatioDisplay } from './RatioDisplay';
import { QCMatcher } from './QCMatcher';
import { QCView } from './QCView';
import { SampleViewer } from './SampleViewer';
import { CellCountComparison } from './CellCountComparison';
import { QRReportModal } from './QRReportModal';
import { BRAND_COLOR } from '@/lib/constants';
import { TrendChart } from './TrendChart';
import { LeveyJenningsChart } from './LeveyJenningsChart';
import { ProtocolManager } from './ProtocolManager';
import { BatchReportModal } from './BatchReportModal';
import { useProtocols } from '@/hooks/useProtocols';
import { useReferenceSpectra } from '@/hooks/useReferenceSpectra';
import { SpectralFingerprintPanel } from './SpectralFingerprintPanel';
import { Sheet } from './ui/Sheet';
import { seedDemoData, clearDemoData } from '@/lib/demoData';
import { useHub, HUB_LABEL } from '@/lib/HubContext';

const SortIcon = ({ field, currentKey, direction }: { field: string; currentKey: string; direction: 'asc' | 'desc' }) => {
  if (currentKey !== field) return <ArrowUpDown className="h-3.5 w-3.5 ml-1 opacity-30" />;
  return direction === 'asc' ? <ArrowUp className="h-3.5 w-3.5 ml-1 text-brand" /> : <ArrowDown className="h-3.5 w-3.5 ml-1 text-brand" />;
};

const ThSortable = ({
  label, field, sortConfig, onSort, center = false, pad = 'p-4',
}: {
  label: string;
  field: keyof LabSample | 'measuredAt';
  sortConfig: { key: keyof LabSample | 'measuredAt'; direction: 'asc' | 'desc' };
  onSort: (f: keyof LabSample | 'measuredAt') => void;
  center?: boolean;
  pad?: string;
}) => (
  <th
    className={`${pad} font-normal cursor-pointer select-none hover:text-slate-900 transition-colors ${center ? 'text-center' : ''}`}
    onClick={() => onSort(field)}
  >
    <div className={`flex items-center ${center ? 'justify-center' : ''}`}>
      {label} <SortIcon field={field} currentKey={sortConfig.key} direction={sortConfig.direction} />
    </div>
  </th>
);

const Sparkline = React.memo(({ wavelengths, absorbance }: { wavelengths: number[]; absorbance: number[] }) => {
  if (!wavelengths.length || !absorbance.length) return null;
  const step = Math.max(1, Math.floor(wavelengths.length / 40));
  const wx = wavelengths.filter((_, i) => i % step === 0);
  const ab = absorbance.filter((_, i) => i % step === 0);
  const W = 56, H = 18;
  const minW = wx[0], rangeW = (wx[wx.length - 1] - minW) || 1;
  const minA = Math.min(...ab), rangeA = (Math.max(...ab) - minA) || 1;
  const pts = wx.map((w, i) => `${(((w - minW) / rangeW) * W).toFixed(1)},${(H - (((ab[i] - minA) / rangeA) * (H - 2)) - 1).toFixed(1)}`).join(' ');
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="hidden xl:inline-block align-middle opacity-50 shrink-0">
      <polyline points={pts} fill="none" stroke={BRAND_COLOR} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
});
Sparkline.displayName = 'Sparkline';

function DashboardSkeleton() {
  return (
    <div className="grid lg:grid-cols-[340px_minmax(0,1fr)] gap-4 items-start animate-pulse">
      <div className="space-y-4">
        <div className="v2-card p-5 space-y-4">
          <div className="h-6 w-32 bg-slate-200 rounded-lg" />
          <div className="h-36 bg-slate-100 rounded-2xl" />
        </div>
        <div className="v2-card p-5 space-y-3">
          <div className="h-6 w-36 bg-slate-200 rounded-lg" />
          {[0, 1, 2].map(i => <div key={i} className="h-11 bg-slate-100 rounded-lg" />)}
        </div>
      </div>
      <div className="v2-card overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200">
          <div className="h-6 w-40 bg-slate-200 rounded-lg mb-2" />
          <div className="h-4 w-56 bg-slate-100 rounded" />
        </div>
        {[72, 56, 64, 80, 60, 56, 72, 56].map((w, i) => (
          <div key={i} className="flex items-center gap-4 px-6 py-4 border-b border-slate-200 last:border-0">
            <div className="w-5 h-5 bg-slate-200 rounded-md shrink-0" />
            <div className="space-y-1.5">
              <div className="h-4 bg-slate-200 rounded" style={{ width: `${w * 2}px` }} />
              <div className="h-3 w-24 bg-slate-100 rounded" />
            </div>
            <div className="h-4 w-16 bg-slate-100 rounded ml-auto" />
            <div className="h-4 w-24 bg-slate-100 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}

function EmptyState({ onLoadDemo, isDemoLoading }: { onLoadDemo: () => void; isDemoLoading: boolean }) {
  return (
    <div className="w-full min-h-[70vh] flex items-center justify-center py-10">
      <div className="v2-card w-full max-w-lg p-8 sm:p-10">
        <div className="h-14 w-14 rounded-2xl bg-brand-soft text-brand flex items-center justify-center mb-5">
          <Beaker className="h-7 w-7" />
        </div>
        <h2 className="text-[22px] leading-7 font-semibold text-slate-900 mb-1.5">No data yet</h2>
        <p className="text-[15px] text-slate-500 mb-6 leading-relaxed">
          Upload your first DeNovix export to get started. Data Vault reads CSV and Excel exports and image bundles from DS-Series and CellDrop instruments.
        </p>
        <FileUpload />
        <div className="my-6 flex items-center gap-3">
          <div className="flex-1 h-px bg-slate-200" />
          <span className="text-sm text-slate-400">or</span>
          <div className="flex-1 h-px bg-slate-200" />
        </div>
        <button onClick={onLoadDemo} disabled={isDemoLoading} className="btn btn-secondary w-full">
          <PlayCircle className="h-4 w-4" />
          {isDemoLoading ? 'Loading demo…' : 'Explore with demo data'}
        </button>
        <p className="mt-2 text-sm text-slate-400 text-center">45 sample records across 3 protocols, removable any time</p>
      </div>
    </div>
  );
}

/** One row in the Tools list: icon tile, title, caption, chevron (CellDrop "Analysis settings" row). */
function ToolRow({ icon: Icon, title, caption, onClick, badge, disabled }: {
  icon: React.ElementType; title: string; caption: string; onClick: () => void; badge?: string; disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-left hover:bg-slate-100 transition-colors disabled:opacity-50"
    >
      <span className="h-10 w-10 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
        <Icon className="h-5 w-5" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2">
          <span className="text-[15px] font-medium text-slate-900 truncate">{title}</span>
          {badge && <span className="badge bg-emerald-50 text-emerald-700">{badge}</span>}
        </span>
        <span className="block text-[13px] text-slate-500 truncate">{caption}</span>
      </span>
      <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
    </button>
  );
}

const TYPE_LABEL: Record<string, string> = {
  spectro: 'UV-Vis', fluor: 'Fluorescence', 'cell-count': 'Cell count', image: 'Image',
};

export const SampleDashboard: React.FC = () => {
  const { user } = useAuth();

  // --- Hub / view state ---
  const { hub: activeHub } = useHub();
  const [viewMode, setViewMode] = useState<'private' | 'groups'>('private');
  const [selectedLabId, setSelectedLabId] = useState<string | null>(null);

  // --- Data via hooks ---
  const { samples: rawSamples, loading, loadingMore, error, hasMore, loadMore } = useSamples(user, viewMode, selectedLabId);
  const { projects, refresh: refreshProjects } = useProjects(user?.uid);
  const { labs: userLabs, refresh: refreshLabs } = useLabs(user?.uid);
  const protocols = useProtocols(user);
  const referenceSpectra = useReferenceSpectra(user);
  const hasDemoData = rawSamples.some(s => s.isDemo);
  const demoSampleCount = rawSamples.filter(s => s.isDemo).length;

  // Undo-delete: track IDs optimistically hidden before Firestore confirms deletion
  const [pendingDeleteIds, setPendingDeleteIds] = useState<Set<string>>(new Set());
  const pendingDeleteTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  useEffect(() => () => { pendingDeleteTimers.current.forEach(clearTimeout); }, []);

  // Filter out pending-delete samples so they disappear immediately
  const samples = useMemo(
    () => rawSamples.filter(s => !pendingDeleteIds.has(s.id!)),
    [rawSamples, pendingDeleteIds]
  );

  // Hub-scoped views passed to analytical workflow modals
  const isQuantSample = (s: LabSample) => s.sampleType !== 'cell-count';
  const isCellSample  = (s: LabSample) => s.sampleType === 'cell-count';
  const hubFilter = activeHub === 'quant' ? isQuantSample : isCellSample;
  const hubSamples    = useMemo(() => samples.filter(hubFilter),    [samples, activeHub]);
  const hubRawSamples = useMemo(() => rawSamples.filter(hubFilter), [rawSamples, activeHub]);

  // "Add data" side sheet. Opens by itself when returning from Microsoft
  // sign-in (/?autoImport=microsoft…), so FileUpload can show the outcome.
  const [addDataOpen, setAddDataOpen] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('autoImport'),
  );

  // --- Selection & editing ---
  const [selectedSampleIds, setSelectedSampleIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  // --- Filters & sort (extracted hook) ---
  const filters = useDashboardFilters({
    samples,
    activeHub,
    userId: user?.uid,
    refreshProjects,
  });

  // --- Modal state (extracted hook) ---
  const modals = useDashboardModals();

  // --- QC profiles ---
  const { profile: personalQCProfile, save: savePersonalQCProfile } = usePersonalQCProfile(user?.uid);
  const [qrBaseUrl, setQrBaseUrl] = useState<string>('');

  // Active profile: lab profile when in groups view, personal otherwise
  const activeQCProfile = useMemo(() => {
    if (viewMode === 'groups' && selectedLabId) {
      return userLabs.find(l => l.id === selectedLabId)?.qcProfile ?? null;
    }
    return personalQCProfile;
  }, [viewMode, selectedLabId, userLabs, personalQCProfile]);

  // Per-sample QC violations — keyed by ID so sort/filter changes don't trigger recomputation
  const sampleViolations = useMemo((): Map<string, QCViolation[]> => {
    if (!activeQCProfile) return new Map();
    const map = new Map<string, QCViolation[]>();
    for (const s of samples) {
      const v = evaluateSampleQC(s, activeQCProfile);
      if (v.length > 0) map.set(s.id!, v);
    }
    return map;
  }, [samples, activeQCProfile]);

  // --- UI feedback ---
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [isDemoLoading, setIsDemoLoading] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'undo'; onUndo?: () => void } | null>(null);
  const [density, setDensity] = useState<'compact' | 'comfortable' | 'spacious'>(() => {
    if (typeof window === 'undefined') return 'comfortable';
    return (localStorage.getItem('dv_density') as any) || 'comfortable';
  });
  const tdPad = density === 'compact' ? 'px-3 py-2' : density === 'spacious' ? 'px-4 py-5' : 'px-4 py-3.5';

  const showToast = (message: string, type: 'success' | 'error' | 'undo', onUndo?: () => void) => {
    setToast({ message, type, onUndo });
    setTimeout(() => setToast(null), type === 'undo' ? 5500 : 3000);
  };

  // --- Derived data ---
  const viewingSample = useMemo(
    () => (modals.viewingSampleId ? samples.find(s => s.id === modals.viewingSampleId) : null),
    [modals.viewingSampleId, samples]
  );

  const getFuzzy = (meta: any, part: string) => {
    if (!meta) return undefined;
    const partClean = part.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const entry = Object.entries(meta).find(([k]) =>
      k.toUpperCase().replace(/[^A-Z0-9]/g, '').includes(partClean)
    );
    return entry ? entry[1] : undefined;
  };

  // --- Handlers ---
  const handleSelectSample = (sampleId: string) => {
    setSelectedSampleIds(prev =>
      prev.includes(sampleId) ? prev.filter(id => id !== sampleId) : [...prev, sampleId]
    );
  };

  const toggleSelectAll = () => {
    setSelectedSampleIds(
      selectedSampleIds.length === filters.filteredSamples.length
        ? []
        : filters.filteredSamples.map(s => s.id!)
    );
  };

  const handleRename = async (id: string, newName: string) => {
    try {
      await updateDoc(doc(db, 'samples', id), {
        sampleName: newName,
        lastModifiedBy: user?.email || user?.uid || 'unknown',
        lastModifiedAt: serverTimestamp(),
      });
      setEditingId(null);
    } catch (err) {
      console.error('Rename failed', err);
      alert('Failed to rename sample.');
    }
  };

  const handleBulkAssignProject = async (projectId: string | null) => {
    if (selectedSampleIds.length === 0 || !user) return;
    setIsActionLoading(true);
    try {
      const batch = writeBatch(db);
      selectedSampleIds.forEach(id => {
        batch.update(doc(db, 'samples', id), {
          projectId,
          lastModifiedBy: user.email || user.uid,
          lastModifiedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      const label = projectId ? projects.find(p => p.id === projectId)?.name ?? 'project' : 'Unassigned';
      showToast(`${selectedSampleIds.length} sample(s) assigned to ${label}`, 'success');
      setSelectedSampleIds([]);
    } catch {
      showToast('Failed to assign project.', 'error');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleShareWithLab = async (labId?: string) => {
    if (userLabs.length === 0 || selectedSampleIds.length === 0 || !user) return;
    const targetLabId = labId || (userLabs.length === 1 ? userLabs[0].id : null);
    if (!targetLabId) return;
    const targetLab = userLabs.find(l => l.id === targetLabId);
    if (!targetLab) return;
    if (!window.confirm(`Share ${selectedSampleIds.length} samples with ${targetLab.name}?`)) return;

    setIsActionLoading(true);
    try {
      await shareSamplesWithLab(
        selectedSampleIds,
        targetLab.id,
        user.uid,
        user.displayName || user.email || 'A colleague'
      );
      showToast(`Successfully shared with ${targetLab.name}!`, 'success');
      setSelectedSampleIds([]);
    } catch {
      showToast('Failed to share data.', 'error');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDeleteSelected = () => {
    const ids = [...selectedSampleIds];
    if (ids.length === 0) return;

    // Optimistically hide the rows immediately
    setPendingDeleteIds(prev => new Set([...prev, ...ids]));
    if (expandedRow && ids.includes(expandedRow)) setExpandedRow(null);
    setSelectedSampleIds([]);

    const commit = async () => {
      try {
        await Promise.all(ids.map(id => deleteDoc(doc(db, 'samples', id))));
      } catch {
        // Restore if delete fails
        setPendingDeleteIds(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n; });
        showToast('Failed to delete samples.', 'error');
      } finally {
        setPendingDeleteIds(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n; });
        ids.forEach(id => pendingDeleteTimers.current.delete(id));
      }
    };

    const undo = () => {
      ids.forEach(id => {
        const t = pendingDeleteTimers.current.get(id);
        if (t) { clearTimeout(t); pendingDeleteTimers.current.delete(id); }
      });
      setPendingDeleteIds(prev => { const n = new Set(prev); ids.forEach(id => n.delete(id)); return n; });
    };

    const timer = setTimeout(commit, 5000);
    ids.forEach(id => pendingDeleteTimers.current.set(id, timer));

    showToast(`${ids.length} sample(s) deleted`, 'undo', undo);
  };

  const handleCreateLab = async () => {
    const name = window.prompt('Enter a name for your new Lab Group:');
    if (name && name.trim() && user) {
      setIsActionLoading(true);
      try {
        await createLab(name.trim(), user.uid);
        refreshLabs();
        showToast('Lab Group created successfully!', 'success');
      } catch {
        showToast('Failed to create lab group.', 'error');
      } finally {
        setIsActionLoading(false);
      }
    }
  };

  const handleJoinLab = async () => {
    const code = window.prompt('Enter the 6-character lab join code:');
    if (code && code.trim() && user) {
      setIsActionLoading(true);
      try {
        await joinLab(code.trim(), user.uid);
        refreshLabs();
        showToast('Successfully joined lab!', 'success');
      } catch (err: any) {
        showToast(err.message || 'Failed to join lab group.', 'error');
      } finally {
        setIsActionLoading(false);
      }
    }
  };

  const handleDeleteLab = async (lab: { id: string; name: string; creatorId: string; joinCode: string; members: string[] }) => {
    if (!window.confirm(`Permanently delete group "${lab.name}"? Data will be unshared but not deleted.`)) return;
    try {
      await deleteLab(lab.id);
      refreshLabs();
      if (selectedLabId === lab.id) setSelectedLabId(null);
    } catch (err) {
      console.error(err);
    }
  };

  const handleLoadDemo = async () => {
    if (!user) return;
    if (!window.confirm('Load demo data? This will add ~38 sample records and 3 protocols to your account. You can clear them at any time.')) return;
    setIsDemoLoading(true);
    try {
      await seedDemoData(user.uid);
      setToast({ message: 'Demo data loaded — explore the analytical tools to see it in action', type: 'success' });
    } catch (e) {
      console.error(e);
      setToast({ message: 'Failed to load demo data', type: 'error' });
    } finally {
      setIsDemoLoading(false);
    }
  };

  const handleClearDemo = async () => {
    if (!user) return;
    if (!window.confirm('Remove all demo data from your account?')) return;
    setIsDemoLoading(true);
    try {
      const { samples: n } = await clearDemoData(user.uid);
      setToast({ message: `Cleared ${n} demo samples`, type: 'success' });
    } catch (e) {
      console.error(e);
      setToast({ message: 'Failed to clear demo data', type: 'error' });
    } finally {
      setIsDemoLoading(false);
    }
  };

  // --- Render guards ---
  if (loading) return <DashboardSkeleton />;
  if (error) return <div className="text-center p-8 text-red-600">Error: {error}</div>;
  if (samples.length === 0) return <EmptyState onLoadDemo={handleLoadDemo} isDemoLoading={isDemoLoading} />;

  if (modals.activeModal === 'replicates')
    return (
      <ErrorBoundary>
        <ReplicateManager samples={hubSamples} onClose={modals.closeAll} />
      </ErrorBoundary>
    );

  if (modals.activeModal === 'matchingQC')
    return (
      <ErrorBoundary>
        <QCMatcher
          samples={hubSamples}
          initialSelectedIds={selectedSampleIds}
          onClose={modals.closeAll}
          onViewQC={(s, f) => modals.openQCPair({ spectro: s, fluor: f })}
        />
      </ErrorBoundary>
    );

  if (modals.activeQCPair)
    return (
      <ErrorBoundary>
        <QCView
          spectro={modals.activeQCPair.spectro}
          fluor={modals.activeQCPair.fluor}
          onBack={() => modals.openQCPair(null as any)}
        />
      </ErrorBoundary>
    );

  if (modals.activeModal === 'analyzing') {
    const selectedSamples = samples.filter(s => selectedSampleIds.includes(s.id!));
    return (
      <div className="space-y-4">
        <button onClick={modals.closeAll} className="btn btn-ghost -ml-2">
          <ChevronLeft className="h-4 w-4" /> Back to samples
        </button>
        <ErrorBoundary>
          <SpectralPlot samples={selectedSamples} />
        </ErrorBoundary>
      </div>
    );
  }

  const isQuant = activeHub === 'quant';
  const selectedLab = selectedLabId ? userLabs.find(l => l.id === selectedLabId) : null;
  const projectName = filters.filterProjectId === 'all'
    ? 'All projects'
    : filters.filterProjectId === ''
      ? 'Unassigned'
      : projects.find(p => p.id === filters.filterProjectId)?.name ?? 'Project';
  const visibleCount = filters.sortedSamples.length;
  const allSelected = selectedSampleIds.length === filters.filteredSamples.length && filters.filteredSamples.length > 0;

  const exportCsv = () => {
    const projectMap = Object.fromEntries(projects.map(p => [p.id, p.name]));
    exportSamplesToCSV(filters.sortedSamples, projectMap, `samples-${new Date().toISOString().slice(0, 10)}.csv`);
  };
  const cycleDensity = () => {
    const next = density === 'compact' ? 'comfortable' : density === 'comfortable' ? 'spacious' : 'compact';
    setDensity(next);
    localStorage.setItem('dv_density', next);
  };
  const openPair = (sample: LabSample) => {
    const partner = samples.find(s => s.pairedId === sample.pairedId && s.id !== sample.id);
    if (!partner) return false;
    modals.openQCPair({
      spectro: sample.sampleType === 'spectro' ? sample : partner,
      fluor: sample.sampleType === 'fluor' ? sample : partner,
    });
    return true;
  };

  return (
    <div className="w-full">
      <div className={modals.activeModal === 'qr' ? 'print:hidden' : ''}>
        {(hasMore || hasDemoData) && (
          <div className="space-y-2 mb-4 print:hidden">
            {hasMore && (
              <div className="px-4 py-2.5 bg-white border border-slate-200 rounded-2xl text-sm text-slate-600 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                Showing the {rawSamples.length} most recent samples. Use &ldquo;Load more&rdquo; at the bottom of the list for older data.
              </div>
            )}
            {hasDemoData && (
              <div className="pl-4 pr-2 py-2 bg-brand-soft rounded-2xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm text-slate-800">
                  <PlayCircle className="h-4 w-4 text-brand shrink-0" />
                  Demo mode: {demoSampleCount} sample records across 3 protocols. Try them out with the Tools list.
                </div>
                <button onClick={handleClearDemo} disabled={isDemoLoading} className="btn btn-sm btn-secondary shrink-0">
                  {isDemoLoading ? 'Clearing…' : 'Clear demo data'}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="grid lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)] gap-4 items-start">
          {/* ── Left column: add data, find samples, tools ─────────────────── */}
          <aside className="order-2 lg:order-none space-y-4 print:hidden lg:sticky lg:top-[84px]">
            <section className="v2-card p-5 space-y-4">
              <h2 className="text-[22px] leading-7 font-semibold text-slate-900">Find samples</h2>
              <div className="segmented w-full" role="group" aria-label="Data source">
                <button className="segment flex-1" aria-pressed={viewMode === 'private'} onClick={() => setViewMode('private')}>
                  My data
                </button>
                <button className="segment flex-1" aria-pressed={viewMode === 'groups'} onClick={() => { setViewMode('groups'); setSelectedLabId(null); }}>
                  Lab groups ({userLabs.length})
                </button>
              </div>
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search by sample name"
                  className="field pl-10"
                  value={filters.searchTerm}
                  onChange={e => filters.setSearchTerm(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="f-type">Type</label>
                <select id="f-type" className="field" value={filters.filterType} onChange={e => filters.setFilterType(e.target.value)}>
                  <option value="all">All types</option>
                  <option value="spectro">UV-Vis</option>
                  <option value="fluor">Fluorescence</option>
                  <option value="cell-count">Cell count</option>
                  <option value="image">Image</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="f-app">Application</label>
                <select id="f-app" className="field" value={filters.filterApp} onChange={e => filters.setFilterApp(e.target.value)}>
                  <option value="all">All applications</option>
                  {filters.applications.map(app => <option key={app} value={app}>{app}</option>)}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="f-project">Project</label>
                <div className="flex items-center gap-2">
                  <select id="f-project" className="field" value={filters.filterProjectId} onChange={filters.handleProjectFilterChange}>
                    <option value="all">All projects</option>
                    <option value="">Unassigned samples</option>
                    {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                    <option value="CREATE_NEW">+ New project…</option>
                  </select>
                  {filters.filterProjectId !== 'all' && filters.filterProjectId !== '' && (
                    <button onClick={() => filters.handleDeleteProject(projects)} className="icon-btn shrink-0 hover:text-dead" title="Delete project">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </section>

            <section className="v2-card p-2">
              <h2 className="px-3 pt-3 pb-2 text-[13px] font-medium text-slate-500">Tools · {HUB_LABEL[activeHub]}</h2>
              <ToolRow icon={Layers} title="Identify replicates" caption="Group repeat measurements" onClick={modals.openReplicates} />
              {isQuant && <ToolRow icon={Beaker} title="SmartQC" caption="Pair UV-Vis and fluorescence results" onClick={modals.openMatchingQC} />}
              <ToolRow icon={TrendingUp} title="Trend & drift" caption="Track a measurement over time" onClick={modals.openTrend} />
              <ToolRow icon={Activity} title="Run control charts" caption="Levey-Jennings charts for controls" onClick={modals.openLeveyJennings} />
              <ToolRow icon={FlaskConical} title="Protocol templates" caption="QC limits and metadata per protocol" onClick={modals.openProtocol} />
              <ToolRow icon={FileText} title="Batch report" caption="PDF summary of a run" onClick={modals.openBatchReport} />
              {isQuant && <ToolRow icon={Scan} title="Spectral fingerprinting" caption="Spot unusual spectra" onClick={modals.openSpectralFingerprint} />}
              <div className="h-px bg-slate-200 mx-3 my-2" />
              <ToolRow icon={Settings} title="QC settings" caption="Quality thresholds for you and your labs" badge={activeQCProfile ? 'On' : undefined} onClick={modals.openAdmin} />
              <ToolRow icon={FolderSync} title="Cloud folders" caption="Google Drive, OneDrive / SharePoint" onClick={modals.openDriveSources} />
              <ToolRow icon={KeyRound} title="Instrument API keys" caption="Send results from scripts and instruments" onClick={modals.openIngestKeys} />
              <ToolRow
                icon={PlayCircle}
                title={hasDemoData ? 'Clear demo data' : 'Load demo data'}
                caption={hasDemoData ? 'Remove the sample records' : 'Try every feature with sample records'}
                onClick={hasDemoData ? handleClearDemo : handleLoadDemo}
                disabled={isDemoLoading}
              />
            </section>
          </aside>

          {/* ── Right column: results ───────────────────────────────────────── */}
          <section className="order-1 lg:order-none v2-card overflow-hidden min-w-0 print:overflow-visible print:border-none print:shadow-none print:rounded-none">
            {viewMode === 'groups' && !selectedLabId ? (
              <div className="print:hidden">
                <div className="px-6 py-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[22px] leading-7 font-semibold text-slate-900">Lab groups</h2>
                    <p className="text-sm text-slate-500">Share results with colleagues in a group</p>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={handleJoinLab} disabled={isActionLoading} className="btn btn-secondary">
                      {isActionLoading ? 'Joining…' : 'Join with code'}
                    </button>
                    <button onClick={handleCreateLab} disabled={isActionLoading} className="btn btn-primary">
                      <Plus className="h-4 w-4" /> {isActionLoading ? 'Creating…' : 'New group'}
                    </button>
                  </div>
                </div>
                {userLabs.length === 0 ? (
                  <div className="py-16 text-center">
                    <Users className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-[15px] text-slate-500">You are not in any lab groups yet.</p>
                  </div>
                ) : (
                  <div className="p-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {userLabs.map(lab => {
                      const isLabAdmin = lab.creatorId === user?.uid;
                      return (
                        <div key={lab.id} className="rounded-2xl border border-slate-200 p-5 flex flex-col">
                          <div className="flex justify-between items-start mb-4">
                            <span className="h-10 w-10 rounded-xl bg-brand-soft text-brand flex items-center justify-center"><Users className="h-5 w-5" /></span>
                            {isLabAdmin && (
                              <button onClick={() => handleDeleteLab(lab)} className="icon-btn h-8 w-8 text-slate-400 hover:text-dead" title="Delete group">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                          <h3 className="text-[17px] font-medium text-slate-900 mb-1">{lab.name}</h3>
                          <p className="text-sm text-slate-500 mb-5">
                            Invite code <code className="ml-1 px-2 py-0.5 rounded-md bg-slate-100 font-mono text-slate-800">{lab.joinCode}</code>
                          </p>
                          <button onClick={() => setSelectedLabId(lab.id)} className="btn btn-soft w-full mt-auto">
                            View shared samples
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Results header */}
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center gap-3 min-h-[76px] print:hidden">
                  {selectedLab && (
                    <button onClick={() => setSelectedLabId(null)} className="icon-btn -ml-2" title="Back to lab groups">
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                  )}
                  <div className="mr-auto min-w-0">
                    <h2 className="text-[22px] leading-7 font-semibold text-slate-900">
                      {selectedSampleIds.length > 0
                        ? `${selectedSampleIds.length} selected`
                        : `${visibleCount} ${visibleCount === 1 ? 'sample' : 'samples'}`}
                    </h2>
                    <p className="text-sm text-slate-500 truncate">
                      {selectedLab ? `${selectedLab.name} · shared samples` : HUB_LABEL[activeHub]} · {projectName}
                    </p>
                  </div>

                  {selectedSampleIds.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 justify-end">
                      <select
                        className="field h-10 w-auto rounded-full pl-4 text-sm"
                        disabled={isActionLoading}
                        value=""
                        onChange={e => {
                          const val = e.target.value;
                          if (val !== '') handleBulkAssignProject(val === '__none__' ? null : val);
                        }}
                        aria-label="Assign to project"
                      >
                        <option value="" disabled>Assign to project…</option>
                        <option value="__none__">Remove from project</option>
                        {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      {userLabs.length > 0 && viewMode === 'private' && (
                        userLabs.length === 1 ? (
                          <button onClick={() => handleShareWithLab(userLabs[0].id)} disabled={isActionLoading} className="btn btn-secondary">
                            <Share2 className="h-4 w-4" /> Share
                          </button>
                        ) : (
                          <select
                            disabled={isActionLoading}
                            className="field h-10 w-auto rounded-full pl-4 text-sm"
                            onChange={e => e.target.value && handleShareWithLab(e.target.value)}
                            value=""
                            aria-label="Share with lab"
                          >
                            <option value="" disabled>Share with…</option>
                            {userLabs.map(lab => <option key={lab.id} value={lab.id}>{lab.name}</option>)}
                          </select>
                        )
                      )}
                      <button onClick={modals.openQR} className="btn btn-secondary">
                        <Smartphone className="h-4 w-4" /> Export
                      </button>
                      <button onClick={handleDeleteSelected} className="btn btn-danger">
                        <Trash2 className="h-4 w-4" /> Delete
                      </button>
                      {isQuant ? (
                        <button onClick={modals.openAnalyzing} className="btn btn-primary">
                          <Layers className="h-4 w-4" /> Overlay spectra
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            const selected = samples.filter(s => selectedSampleIds.includes(s.id!));
                            if (selected.length === 1) modals.openViewer(selected[0].id!);
                            else modals.openComparing(selected);
                          }}
                          className="btn btn-primary"
                        >
                          {selectedSampleIds.length === 1 ? 'View count' : 'Compare'}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      <button onClick={() => setAddDataOpen(true)} className="btn btn-primary mr-2">
                        <Plus className="h-4 w-4" /> Add data
                      </button>
                      <button onClick={() => window.print()} className="icon-btn" title="Print">
                        <Printer className="h-5 w-5" />
                      </button>
                      <button onClick={exportCsv} className="icon-btn" title="Export this list as CSV">
                        <Download className="h-5 w-5" />
                      </button>
                      <button onClick={cycleDensity} className="icon-btn" title={`Row density: ${density}`}>
                        <AlignJustify className={`h-5 w-5 transition-transform ${density === 'compact' ? 'scale-75' : density === 'spacious' ? 'scale-110' : ''}`} />
                      </button>
                    </div>
                  )}
                </div>

                {filters.filterGroupId && (
                  <div className="px-6 py-2.5 bg-brand-soft border-b border-slate-200 flex justify-between items-center text-sm print:hidden">
                    <div className="flex items-center gap-2 text-slate-800">
                      <Layers className="h-4 w-4 text-brand" />
                      <span>Showing one replicate group</span>
                    </div>
                    <div className="flex gap-1 items-center">
                      <button
                        onClick={() => {
                          const groupIds = samples.filter(s => s.replicateGroupId === filters.filterGroupId).map(s => s.id!);
                          setSelectedSampleIds(prev => Array.from(new Set([...prev, ...groupIds])));
                        }}
                        className="btn btn-ghost btn-sm"
                      >
                        Select all in group
                      </button>
                      <button onClick={() => filters.setFilterGroupId(null)} className="icon-btn h-8 w-8" title="Show all samples">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="text-[13px] text-slate-500 border-b border-slate-200">
                        <th className={`${tdPad} pl-6 w-12 font-normal`}>
                          <input type="checkbox" className="h-[18px] w-[18px] align-middle" checked={allSelected} onChange={toggleSelectAll} aria-label="Select all" />
                        </th>
                        <ThSortable label="Sample" field="sampleName" sortConfig={filters.sortConfig} onSort={filters.handleSort} pad={tdPad} />
                        {isQuant ? (
                          <>
                            <ThSortable label="Conc." field="concentration" sortConfig={filters.sortConfig} onSort={filters.handleSort} pad={tdPad} />
                            <ThSortable label="260/280" field="ratios" sortConfig={filters.sortConfig} onSort={filters.handleSort} pad={tdPad} />
                            <th className={`${tdPad} font-normal`}>260/230</th>
                            <th className={`${tdPad} font-normal text-center`}>Quality</th>
                          </>
                        ) : (
                          <>
                            <th className={`${tdPad} font-normal`}>Viability</th>
                            <th className={`${tdPad} font-normal`}>Total cells</th>
                            <th className={`${tdPad} font-normal`}>Mean diameter</th>
                          </>
                        )}
                        <ThSortable label="Measured" field="measuredAt" sortConfig={filters.sortConfig} onSort={filters.handleSort} pad={tdPad} />
                        <th className={`${tdPad} pr-6 print:hidden`} />
                      </tr>
                    </thead>
                    <tbody className="text-[15px]">
                      {filters.sortedSamples.map(sample => {
                        const isSelected = selectedSampleIds.includes(sample.id!);
                        const isExpanded = expandedRow === sample.id;
                        const date = convertFirestoreTimestampToDate(sample.measuredAt);
                        const caption = isQuant
                          ? [sample.application, TYPE_LABEL[sample.sampleType] ?? sample.sampleType].filter(Boolean).join(' · ')
                          : String(getFuzzy(sample.metadata, 'Protocol') || 'Default protocol');
                        return (
                          <React.Fragment key={sample.id}>
                            <tr className={`border-b border-slate-200 transition-colors ${isSelected ? 'bg-brand-soft' : 'hover:bg-slate-50'}`}>
                              <td className={`${tdPad} pl-6`}>
                                <input type="checkbox" className="h-[18px] w-[18px] align-middle" checked={isSelected} onChange={() => handleSelectSample(sample.id!)} aria-label={`Select ${sample.sampleName}`} />
                              </td>
                              <td className={`${tdPad} min-w-[200px]`}>
                                {editingId === sample.id ? (
                                  <input
                                    autoFocus
                                    className="field h-9 max-w-xs"
                                    defaultValue={sample.sampleName}
                                    onBlur={e => handleRename(sample.id!, e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleRename(sample.id!, e.currentTarget.value)}
                                  />
                                ) : (
                                  <div className="group min-w-0">
                                    <div className="flex items-center gap-2">
                                      <span className="font-medium text-slate-900">{sample.sampleName || 'Unnamed'}</span>
                                      {(sample.data?.wavelengths?.length ?? 0) > 0 && (
                                        <Sparkline wavelengths={sample.data!.wavelengths} absorbance={sample.data!.absorbance} />
                                      )}
                                      <button onClick={() => setEditingId(sample.id!)} className="opacity-0 group-hover:opacity-100 text-slate-400 transition-opacity hover:text-brand print:hidden" title="Rename">
                                        <Edit2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                    <div className="flex items-center flex-wrap gap-1.5 mt-0.5">
                                      <span className="text-[13px] text-slate-500">{caption}</span>
                                      {sample.replicateGroupId && (
                                        <button
                                          onClick={e => { e.stopPropagation(); filters.setFilterGroupId(sample.replicateGroupId!); }}
                                          className="badge h-5 bg-brand-soft text-brand hover:bg-blue-100"
                                          title="Show replicate group"
                                        >
                                          <Layers className="h-3 w-3" /> Replicates
                                        </button>
                                      )}
                                      {sample.sharedWithLabId && (
                                        <span className="badge h-5 bg-slate-100 text-slate-600"><Users className="h-3 w-3" /> Shared</span>
                                      )}
                                      {sample.projectId && (
                                        <span className="badge h-5 border border-slate-200 text-slate-600">
                                          <Folder className="h-3 w-3" /> {projects.find(p => p.id === sample.projectId)?.name || 'Project'}
                                        </span>
                                      )}
                                      {sample.pairedId && (
                                        <button onClick={e => { e.stopPropagation(); openPair(sample); }} className="badge h-5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100">
                                          <Beaker className="h-3 w-3" /> {sample.pairName || 'Matched'}
                                          {sample.qcMatchScore != null && <span>{sample.qcMatchScore.toFixed(1)}%</span>}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </td>
                              {isQuant ? (
                                <>
                                  <td className={`${tdPad} tabular-nums text-slate-900 whitespace-nowrap`}>
                                    {sample.concentration?.toFixed(2)} <span className="text-[13px] text-slate-500">{sample.metadata.unit}</span>
                                  </td>
                                  <td className={`${tdPad} tabular-nums`}>
                                    <RatioDisplay value={sample.ratios?.['260/280']} alert={sample.metadata['260/280 Alert'] || sample.metadata['260/280 alert']} />
                                  </td>
                                  <td className={`${tdPad} tabular-nums`}>
                                    <RatioDisplay value={sample.ratios?.['260/230']} alert={sample.metadata['260/230 Alert'] || sample.metadata['260/230 alert']} />
                                  </td>
                                  <td className={`${tdPad} text-center`}>
                                    {(() => {
                                      const violations = sampleViolations.get(sample.id!) ?? [];
                                      const hasInstrumentAlert = sample.alerts && sample.alerts.length > 0;
                                      if (!violations.length && !hasInstrumentAlert) {
                                        return <span className="inline-block h-2.5 w-2.5 rounded-full bg-live" title="No QC issues" />;
                                      }
                                      return (
                                        <div className="flex items-center justify-center gap-1">
                                          {violations.length > 0 && (
                                            <span title={violations.map(v => v.message).join('\n')}><AlertTriangle className="h-5 w-5 text-dead" /></span>
                                          )}
                                          {hasInstrumentAlert && (
                                            <span title={sample.alerts!.join(', ')}><AlertCircle className="h-5 w-5 text-amber-500" /></span>
                                          )}
                                        </div>
                                      );
                                    })()}
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className={tdPad}>
                                    {(() => {
                                      const val = sample.metadata?.cellCountData?.viability || getFuzzy(sample.metadata, 'Viability');
                                      const v = typeof val === 'number' ? val : parseFloat(String(val || ''));
                                      if (isNaN(v) || val === undefined || val === null) return <span className="text-slate-400">—</span>;
                                      return (
                                        <div className="flex items-center gap-2.5">
                                          <span className="font-medium tabular-nums text-slate-900 w-14">{v.toFixed(1)}%</span>
                                          <span className="hidden xl:flex h-1.5 w-20 rounded-full overflow-hidden bg-dead">
                                            <span className="bg-live h-full" style={{ width: `${Math.max(0, Math.min(100, v))}%` }} />
                                          </span>
                                        </div>
                                      );
                                    })()}
                                  </td>
                                  <td className={`${tdPad} tabular-nums text-slate-900`}>
                                    {(() => {
                                      const val = sample.metadata?.cellCountData?.totalCells || getFuzzy(sample.metadata, 'TotalCells/mL') || getFuzzy(sample.metadata, 'TotalCellCount');
                                      const num = Number(val);
                                      return isNaN(num) || val === undefined || val === null || val === '' ? <span className="text-slate-400">—</span> : num.toLocaleString();
                                    })()}
                                  </td>
                                  <td className={`${tdPad} tabular-nums text-slate-900 whitespace-nowrap`}>
                                    {String(getFuzzy(sample.metadata, 'MeanDiameter') || '—')} <span className="text-[13px] text-slate-500">µm</span>
                                  </td>
                                </>
                              )}
                              <td className={`${tdPad} text-slate-500 whitespace-nowrap tabular-nums`}>
                                {date?.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                                <span className="text-slate-400"> · {date?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                              </td>
                              <td className={`${tdPad} pr-6 text-right print:hidden`}>
                                <button
                                  onClick={() => {
                                    if (sample.pairedId && openPair(sample)) return;
                                    setExpandedRow(isExpanded ? null : sample.id!);
                                  }}
                                  className="icon-btn h-8 w-8 text-slate-400"
                                  title={sample.pairedId ? 'Open SmartQC pair' : isExpanded ? 'Hide details' : 'Show details'}
                                >
                                  {sample.pairedId ? (
                                    <Beaker className="h-4 w-4 text-live" />
                                  ) : isExpanded ? (
                                    <ChevronDown className="h-5 w-5" />
                                  ) : (
                                    <ChevronRight className="h-5 w-5" />
                                  )}
                                </button>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="bg-slate-50 border-b border-slate-200 print:hidden">
                                <td colSpan={9} className="pl-[72px] pr-6 py-3">
                                  <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm text-slate-700">
                                    {sample.metadata?.operator && (
                                      <div><span className="text-slate-500">Operator</span> {String(sample.metadata.operator)}</div>
                                    )}
                                    <div>
                                      <span className="text-slate-500">Uploaded</span>{' '}
                                      {convertFirestoreTimestampToDate(sample.createdAt)?.toLocaleString() ?? '—'}
                                    </div>
                                    {sample.lastModifiedBy && (
                                      <div className="flex items-center gap-1">
                                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                                        <span className="text-slate-500">Last edited by</span> {sample.lastModifiedBy}
                                        {sample.lastModifiedAt && (
                                          <span className="text-slate-500">, {convertFirestoreTimestampToDate(sample.lastModifiedAt)?.toLocaleString()}</span>
                                        )}
                                      </div>
                                    )}
                                    {sample.dilutionFactor && sample.dilutionFactor !== 1 && (
                                      <div><span className="text-slate-500">Dilution</span> {sample.dilutionFactor}×</div>
                                    )}
                                    <button onClick={() => modals.openViewer(sample.id!)} className="btn btn-soft btn-sm ml-auto">
                                      View details <ChevronRight className="h-4 w-4" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                  {visibleCount === 0 && (
                    <div className="py-16 text-center">
                      <Search className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                      <p className="text-[15px] text-slate-500">No samples match these filters.</p>
                    </div>
                  )}
                </div>

                {hasMore && (
                  <div className="py-5 flex justify-center print:hidden">
                    <button onClick={loadMore} disabled={loadingMore} className="btn btn-secondary">
                      {loadingMore ? 'Loading…' : <><ChevronsDown className="h-4 w-4" /> Load next {PAGE_SIZE} samples</>}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>

      {addDataOpen && (
        <Sheet title="Add data" subtitle="Upload an export, or set up automatic import" icon={<UploadCloud className="h-5 w-5" />} onClose={() => setAddDataOpen(false)}>
          <div className="p-6"><FileUpload /></div>
        </Sheet>
      )}

      {viewingSample && <SampleViewer sample={viewingSample} onClose={modals.closeAll} />}
      {modals.comparingSamples && <CellCountComparison samples={modals.comparingSamples} onClose={modals.closeAll} />}

      {modals.activeModal === 'qr' && (
        <QRReportModal
          samples={samples.filter(s => selectedSampleIds.includes(s.id!))}
          onClose={modals.closeAll}
          onBaseUrlChange={setQrBaseUrl}
          baseUrlOverride={qrBaseUrl}
        />
      )}

      {modals.activeModal === 'admin' && user && (
        <AdminPanel
          userId={user.uid}
          personalProfile={personalQCProfile}
          onPersonalSave={savePersonalQCProfile}
          userLabs={userLabs}
          refreshLabs={refreshLabs}
          samples={samples}
          onClose={modals.closeAll}
        />
      )}

      {modals.activeModal === 'driveSources' && user && (
        <CloudFoldersPanel user={user} labs={userLabs} protocols={protocols} onClose={modals.closeAll} />
      )}

      {modals.activeModal === 'ingestKeys' && user && (
        <IngestKeysPanel userId={user.uid} labs={userLabs} protocols={protocols} onClose={modals.closeAll} />
      )}

      {modals.activeModal === 'trend' && (
        <TrendChart samples={hubRawSamples} onClose={modals.closeAll} />
      )}

      {modals.activeModal === 'leveyJennings' && (
        <LeveyJenningsChart samples={hubRawSamples} onClose={modals.closeAll} />
      )}

      {modals.activeModal === 'protocol' && user && (
        <ProtocolManager userId={user.uid} protocols={protocols} onClose={modals.closeAll} />
      )}

      {modals.activeModal === 'batchReport' && (
        <BatchReportModal samples={hubRawSamples} protocols={protocols} onClose={modals.closeAll} />
      )}

      {modals.activeModal === 'spectralFingerprint' && user && (
        <SpectralFingerprintPanel
          userId={user.uid}
          samples={hubRawSamples}
          referenceSpectra={referenceSpectra}
          onClose={modals.closeAll}
        />
      )}

      {toast && (
        <div role="status" className="fixed bottom-8 left-1/2 -translate-x-1/2 pl-4 pr-5 h-12 rounded-full bg-surface-inverse text-white text-[15px] font-medium shadow-2xl z-[100] flex items-center gap-3">
          {toast.type === 'success' && <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />}
          {toast.type === 'error' && <AlertCircle className="h-5 w-5 text-red-400 shrink-0" />}
          {toast.type === 'undo' && <RotateCcw className="h-4 w-4 text-slate-300 shrink-0" />}
          <span>{toast.message}</span>
          {toast.onUndo && (
            <button onClick={() => { toast.onUndo!(); setToast(null); }} className="ml-1 font-medium text-blue-200 hover:text-white">
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
};
