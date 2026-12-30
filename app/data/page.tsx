import type { Metadata } from 'next';
import AccuracyDashboard from '@/components/AccuracyDashboard';

export const metadata: Metadata = {
  title: 'Data & Accuracy',
  description: 'Published dataset coverage and clearly labeled validation metrics for the JEE Main Score Planner.',
};

export default function DataPage() {
  return (
    <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-12 lg:px-10">
      <header className="mb-8 max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#4d7c0f]">Data & Accuracy</p>
        <h1 className="mt-3 font-serif text-4xl tracking-tight text-[#11130f] sm:text-5xl">Know what sits behind the estimate.</h1>
        <p className="mt-4 text-sm leading-6 text-slate-600 sm:text-base">
          Unofficial third-party thresholds. Missing years and shifts are not estimated.
        </p>
      </header>
      <AccuracyDashboard />
    </div>
  );
}
