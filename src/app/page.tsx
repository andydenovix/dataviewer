import { SampleDashboard } from '../components/SampleDashboard';

export default function Home() {
  return (
    <main className="flex-1 w-full bg-surface-bg text-slate-900 print:bg-white">
      <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 py-5 print:p-0">
        <SampleDashboard />
      </div>
    </main>
  );
}
