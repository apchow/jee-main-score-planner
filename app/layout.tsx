import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'JEE Main Score Planner',
    template: '%s | JEE Main Score Planner',
  },
  description: 'Explore historical JEE Main marks, percentiles, and planning estimates.',
};

const navigation = [
  { href: '/', label: 'Predictor' },
  { href: '/data', label: 'Data & Accuracy' },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f4f2ec] text-slate-900 antialiased">
        <header className="border-b border-white/10 bg-[#11130f] text-white">
          <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-4 sm:px-8 sm:flex-row sm:items-center sm:justify-between lg:px-10">
            <Link href="/" className="group flex w-fit items-center gap-3 rounded-lg">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#d7ff64] text-sm font-black tracking-tight text-[#11130f]">
                JM
              </span>
              <span>
                <span className="block font-serif text-lg leading-none tracking-tight text-[#f7f6ef]">JEE Main</span>
                <span className="mt-1 block text-[0.65rem] font-bold uppercase tracking-[0.18em] text-[#aeb5a4]">Score Planner</span>
              </span>
            </Link>
            <nav aria-label="Main navigation" className="flex flex-wrap gap-1">
              {navigation.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="rounded-full px-4 py-2 text-sm font-semibold text-[#c5c9bd] transition hover:bg-white/10 hover:text-[#d7ff64]"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="min-h-[calc(100vh-9rem)]">{children}</main>
        <footer className="border-t border-white/10 bg-[#11130f] text-[#aeb5a4]">
          <div className="mx-auto max-w-7xl px-5 py-8 text-xs leading-5 sm:px-8 lg:px-10">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <p className="max-w-xl font-semibold text-[#d5d8ce]">Historical estimates for planning only. Not an official NTA prediction.</p>
              <Link href="/data" className="w-fit font-semibold text-[#d7ff64] hover:underline">Data & accuracy</Link>
            </div>
            <details className="mt-5 border-t border-white/10 pt-4">
              <summary className="cursor-pointer font-semibold text-[#c5c9bd] hover:text-white">Campus image credits</summary>
              <ul className="mt-3 space-y-2">
                <li>
                  <a href="https://commons.wikimedia.org/wiki/File:Iit_Delhi_campus.jpg" target="_blank" rel="noreferrer" className="text-[#d7ff64] hover:underline">IIT Delhi campus</a>
                  {' '}by Manishontop02, <a href="https://creativecommons.org/licenses/by-sa/4.0" target="_blank" rel="noreferrer" className="hover:underline">CC BY-SA 4.0</a>.
                </li>
                <li>
                  <a href="https://commons.wikimedia.org/wiki/File:IIT_Kanpur_4.jpg" target="_blank" rel="noreferrer" className="text-[#d7ff64] hover:underline">IIT Kanpur 4</a>
                  {' '}by NiteshSingh6789, <a href="https://creativecommons.org/publicdomain/zero/1.0/deed.en" target="_blank" rel="noreferrer" className="hover:underline">CC0</a>.
                </li>
                <li>
                  <a href="https://commons.wikimedia.org/wiki/File:IIT_Madras_campus_main_gate.jpg" target="_blank" rel="noreferrer" className="text-[#d7ff64] hover:underline">IIT Madras campus main gate</a>
                  {' '}by Tester051005, <a href="https://creativecommons.org/licenses/by-sa/4.0" target="_blank" rel="noreferrer" className="hover:underline">CC BY-SA 4.0</a>.
                </li>
              </ul>
              <p className="mt-3">Images resized for this site. Delhi and Madras image derivatives are shared under CC BY-SA 4.0.</p>
            </details>
          </div>
        </footer>
      </body>
    </html>
  );
}
