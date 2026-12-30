'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

const campuses = [
  {
    name: 'IIT Delhi',
    detail: 'New Delhi · campus study',
    src: '/images/iit-delhi-campus.webp',
  },
  {
    name: 'IIT Kanpur',
    detail: 'Uttar Pradesh · campus study',
    src: '/images/iit-kanpur-campus.webp',
  },
  {
    name: 'IIT Madras',
    detail: 'Chennai · campus study',
    src: '/images/iit-madras-gate.webp',
  },
] as const;

type CampusHeroProps = {
  datasetVersion?: string;
  isDemo?: boolean;
  loading?: boolean;
};

export default function CampusHero({ datasetVersion, isDemo = false, loading = false }: CampusHeroProps) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const next = useCallback(() => {
    setActive((current) => (current + 1) % campuses.length);
  }, []);

  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(next, 6000);
    return () => window.clearInterval(timer);
  }, [next, paused]);

  const campus = campuses[active];

  return (
    <section
      aria-label="JEE Main Score Planner introduction"
      className="relative isolate overflow-hidden bg-[#11130f] text-white"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <div className="absolute inset-0" aria-hidden="true">
        {campuses.map((item, index) => (
          <Image
            key={item.src}
            src={item.src}
            alt=""
            fill
            priority={index === 0}
            sizes="100vw"
            className={`campus-image object-cover transition-opacity duration-1000 ${active === index ? 'opacity-100' : 'opacity-0'}`}
          />
        ))}
      </div>
      <div className="hero-shade absolute inset-0" aria-hidden="true" />

      <div className="relative mx-auto flex min-h-[32rem] max-w-7xl flex-col justify-between px-5 py-10 sm:px-8 sm:py-12 lg:min-h-[36rem] lg:px-10 lg:py-14">
        <div className="max-w-3xl">
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.24em] text-[#d7ff64] sm:text-xs">
            JEE Main · Paper 1 · B.E./B.Tech
          </p>
          <h1 className="mt-5 font-serif text-5xl leading-[0.98] tracking-[-0.055em] text-[#f7f6ef] sm:text-6xl lg:text-7xl">
            Your score.
            <span className="block italic text-[#d7ff64]">Your next move.</span>
          </h1>
          <p className="mt-6 max-w-xl text-sm leading-6 text-[#d5d8ce] sm:text-base sm:leading-7">
            Marks to percentile, or percentile to marks. Plan with shift-aware historical estimates for January and April.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a
              href="#planner"
              className="rounded-full bg-[#d7ff64] px-5 py-3 text-sm font-bold text-[#11130f] transition hover:bg-[#e5ff9a] focus-visible:outline-[#f7f6ef]"
            >
              Plan your score
            </a>
            <Link
              href="/data"
              className="rounded-full border border-white/30 px-5 py-3 text-sm font-semibold text-white transition hover:border-white/60 hover:bg-white/10"
            >
              Inspect the data
            </Link>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xs">
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.2em] text-[#aeb5a4]">Campus notes</p>
            <p className="mt-2 font-serif text-2xl italic text-white">{campus.name}</p>
            <p className="mt-1 text-xs text-[#aeb5a4]">{campus.detail}</p>
          </div>
          <div className="flex items-center gap-3" aria-label="Campus image carousel">
            <span className="mr-1 font-mono text-xs text-[#aeb5a4]">
              {String(active + 1).padStart(2, '0')} / {String(campuses.length).padStart(2, '0')}
            </span>
            {campuses.map((item, index) => (
              <button
                key={item.src}
                type="button"
                aria-label={`Show ${item.name}`}
                aria-current={active === index ? 'true' : undefined}
                onClick={() => setActive(index)}
                className={`h-2.5 rounded-full transition-all ${active === index ? 'w-8 bg-[#d7ff64]' : 'w-2.5 bg-white/40 hover:bg-white/70'}`}
              />
            ))}
            <button
              type="button"
              onClick={next}
              className="ml-2 flex h-9 w-9 items-center justify-center rounded-full border border-white/30 text-lg leading-none text-white transition hover:bg-white/10"
              aria-label="Next campus image"
            >
              →
            </button>
          </div>
        </div>
      </div>

      <div className="relative border-t border-white/15 bg-black/20">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3 text-[0.7rem] text-[#c5c9bd] sm:px-8 lg:px-10">
          <span className="font-semibold text-white">Historical estimate, not an official NTA prediction.</span>
          {datasetVersion && <span>Dataset: {datasetVersion}</span>}
          {isDemo && <span className="font-semibold text-[#ffd58a]">Demo dataset</span>}
          {loading && <span>Loading coverage…</span>}
        </div>
      </div>
    </section>
  );
}
