'use client';
import Image from 'next/image';
import { useState } from 'react';
import { experiences } from '@/content/site';

export function Showcase() {
  const [id, setId] = useState(experiences[0]!.id);
  const e = experiences.find((x) => x.id === id)!;
  const phone = e.width < e.height;
  return (
    <div className="mt-8">
      <div role="tablist" aria-label="Who uses it" className="flex flex-wrap gap-2">
        {experiences.map((x) => (
          <button key={x.id} role="tab" id={`tab-${x.id}`} aria-selected={x.id === id} aria-controls="showcase-panel" onClick={() => setId(x.id)}
            className={`btn ${x.id === id ? 'bg-brand text-white' : 'border border-slate-300 text-navy'}`}>{x.label}</button>
        ))}
      </div>
      <div id="showcase-panel" role="tabpanel" aria-labelledby={`tab-${e.id}`} className="mt-5">
        <p className="text-slate-600">{e.text}</p>
        <div className={`mt-4 overflow-hidden rounded-xl2 border border-slate-200 shadow-card ${phone ? 'mx-auto max-w-[290px]' : ''}`}>
          <Image src={e.image} alt={e.alt} width={e.width} height={e.height} sizes={phone ? '290px' : '(max-width: 1152px) 100vw, 1104px'} className="h-auto w-full" />
        </div>
      </div>
    </div>
  );
}
