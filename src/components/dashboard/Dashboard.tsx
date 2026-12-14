"use client";

// Home screen: an overview of whose data is in scope, split into the two
// analytical hubs, with what was imported recently, what needs review, and
// how the cloud folders are doing. The sample lists live on the hub pages.
import React, { useMemo, useState } from 'react';
import { Plus, UploadCloud, Users } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useScope, scopeTitle } from '@/lib/ScopeContext';
import { useSamples } from '@/hooks/useSamples';
import { useHubCounts } from '@/hooks/useHubCounts';
import { useProtocols } from '@/hooks/useProtocols';
import { usePersonalQCProfile } from '@/hooks/usePersonalQCProfile';
import { evaluateSampleQC } from '@/lib/qcService';
import { groupImports, qcAlerts } from '@/lib/dashboardStats';
import { seedDemoData } from '@/lib/demoData';
import { hubOfSample } from '@/lib/HubContext';
import type { LabSample } from '@/types';
import { LabPicker, ScopeSwitcher } from '../ScopeSwitcher';
import { LabGroupsPanel } from '../LabGroupsPanel';
import { CloudFoldersPanel } from '../CloudFoldersPanel';
import { AdminPanel } from '../AdminPanel';
import { FileUpload } from '../FileUpload';
import { Sheet } from '../ui/Sheet';
import { EmptyState } from '../SampleDashboard';
import { HubCard } from './HubCard';
import { RecentImports } from './RecentImports';
import { QcAlertsCard } from './QcAlertsCard';
import { CloudFoldersCard } from './CloudFoldersCard';

// Enough recent samples for 12 weeks of activity in most labs, at one read each.
const RECENT_LIMIT = 300;

type Panel = 'add' | 'labs' | 'folders' | 'qc' | null;

export function Dashboard() {
  const { user } = useAuth();
  const { scope, labId, labs, labsLoaded, refreshLabs, selectedLab } = useScope();
  const labIds = useMemo(() => labs.map(l => l.id), [labs]);
  const protocols = useProtocols(user);
  const { profile: personalQC, save: savePersonalQC } = usePersonalQCProfile(user?.uid);
  const [panel, setPanel] = useState<Panel>(null);
  const [demoLoading, setDemoLoading] = useState(false);

  const feed = useSamples(
    user,
    { scope, labId, labIds, ready: labsLoaded },
    { order: 'createdAt', pageSize: RECENT_LIMIT },
  );
  const newestId = feed.samples[0]?.id;
  const counts = useHubCounts(user?.uid ?? null, scope, labId, labIds, labsLoaded, `${feed.samples.length}:${newestId}`);

  const byHub = useMemo(() => ({
    quant: feed.samples.filter(s => hubOfSample(s) === 'quant'),
    cell: feed.samples.filter(s => hubOfSample(s) === 'cell'),
  }), [feed.samples]);

  // Each sample is checked against its lab's QC limits if it is shared into a
  // lab that has them, otherwise against mine.
  const qc = useMemo(() => {
    const labProfile = new Map(labs.map(l => [l.id, l.qcProfile]));
    const evaluate = (s: LabSample) => {
      const profile = (s.sharedWithLabId && labProfile.get(s.sharedWithLabId)) || personalQC;
      return profile ? evaluateSampleQC(s, profile) : [];
    };
    return qcAlerts(feed.samples, evaluate);
  }, [feed.samples, labs, personalQC]);
  const quantReview = useMemo(() => byHub.quant.filter(s => qc.flagged.has(s.id!)).length, [byHub.quant, qc.flagged]);
  const hasQCProfile = !!personalQC || labs.some(l => l.qcProfile);

  const batches = useMemo(() => groupImports(feed.samples, user?.uid ?? ''), [feed.samples, user?.uid]);

  if (!user) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="v2-card max-w-md p-8 text-center">
          <h1 className="text-[22px] font-semibold text-slate-900 mb-2">Data Vault</h1>
          <p className="text-[15px] text-slate-500">Sign in with the button at the top right to see your data.</p>
        </div>
      </div>
    );
  }

  const loading = feed.loading;

  const loadDemo = async () => {
    if (!window.confirm('Load demo data? This adds sample records and 3 protocols to your account. You can clear them at any time.')) return;
    setDemoLoading(true);
    try { await seedDemoData(user.uid); }
    catch (e) { console.error(e); alert('Failed to load demo data.'); }
    finally { setDemoLoading(false); }
  };

  // A brand-new account: show the getting-started card instead of empty widgets.
  if (!loading && feed.samples.length === 0 && scope === 'all' && counts && counts.cell + counts.quant === 0) {
    return <EmptyState onLoadDemo={loadDemo} isDemoLoading={demoLoading} />;
  }

  const labCount = labs.length;
  const subtitle = scope === 'all'
    ? labCount > 0 ? `Your data and ${labCount === 1 ? 'your lab' : `your ${labCount} labs`}` : 'Your data'
    : scope === 'mine' ? 'Samples you imported'
    : scope === 'shared' ? 'Samples colleagues shared into your labs'
    : `Everything shared into ${selectedLab?.name ?? 'this lab'}`;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="mr-auto min-w-0">
          <h1 className="text-[28px] leading-9 font-semibold text-slate-900">{scopeTitle(scope, selectedLab)}</h1>
          {scope === 'lab' && labs.length > 1 ? (
            // The lab dropdown lives here, not beside the scope switch, so the
            // controls on the right stay put when 'Lab' is chosen.
            <div className="h-8 flex items-center gap-2 text-[15px] text-slate-500">
              Everything shared into
              <LabPicker className="h-8 w-auto max-w-[260px] bg-white border-slate-200" />
            </div>
          ) : (
            <p className="h-8 flex items-center text-[15px] text-slate-500">{subtitle}</p>
          )}
        </div>
        <ScopeSwitcher labPicker={false} />
        <div className="flex gap-2">
          <button onClick={() => setPanel('labs')} className="btn btn-secondary">
            <Users className="h-4 w-4" aria-hidden="true" /> Lab groups
          </button>
          <button onClick={() => setPanel('add')} className="btn btn-primary">
            <Plus className="h-4 w-4" aria-hidden="true" /> Add data
          </button>
        </div>
      </header>

      {feed.error && (
        <div role="alert" className="px-4 py-3 rounded-2xl bg-red-50 text-dead text-sm">{feed.error}</div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {(['cell', 'quant'] as const).map(hub => (
          <HubCard
            key={hub}
            hub={hub}
            total={counts ? counts[hub] : null}
            samples={byHub[hub]}
            needsReview={quantReview}
            loading={loading}
            truncated={feed.hasMore}
          />
        ))}
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_400px] gap-4 items-start">
        <RecentImports batches={batches} loading={loading} approximate={feed.order !== 'createdAt'} />
        <div className="space-y-4">
          <QcAlertsCard
            alerts={qc.alerts}
            total={qc.total}
            hasProfile={hasQCProfile}
            loading={loading}
            onSetLimits={() => setPanel('qc')}
          />
          <CloudFoldersCard userId={user.uid} onManage={() => setPanel('folders')} />
        </div>
      </div>

      {panel === 'add' && (
        <Sheet title="Add data" subtitle="Upload an export, or set up automatic import" icon={<UploadCloud className="h-5 w-5" />} onClose={() => setPanel(null)}>
          <div className="p-6"><FileUpload /></div>
        </Sheet>
      )}
      {panel === 'labs' && <LabGroupsPanel onClose={() => setPanel(null)} onViewLab={() => setPanel(null)} />}
      {panel === 'folders' && (
        <CloudFoldersPanel user={user} labs={labs} protocols={protocols} onClose={() => setPanel(null)} />
      )}
      {panel === 'qc' && (
        <AdminPanel
          userId={user.uid}
          personalProfile={personalQC}
          onPersonalSave={savePersonalQC}
          userLabs={labs}
          refreshLabs={refreshLabs}
          samples={feed.samples}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  );
}
