import { useId, useMemo, useRef, useState } from 'react';

/**
 * Small dependency-free SVG charts (bar, line/area, donut). They scale to the
 * container width and show a tooltip on hover/tap.
 */
interface Point { label: string; value: number; hint?: string }

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  return { tip, setTip, ref };
}

export function BarChart({ data, height = 220, format = (v) => String(v), ariaLabel }: { data: Point[]; height?: number; format?: (v: number) => string; ariaLabel: string }) {
  const W = 600, H = height, pl = 44, pb = 26, pt = 10;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const bw = (W - pl) / Math.max(1, data.length);
  const { tip, setTip, ref } = useTip();
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const y = pt + (H - pt - pb) * (1 - f);
          return <g key={f}><line className="grid-line" x1={pl} x2={W} y1={y} y2={y} /><text x={pl - 8} y={y + 4} textAnchor="end">{format(max * f)}</text></g>;
        })}
        {data.map((d, i) => {
          const h = ((H - pt - pb) * d.value) / max;
          const x = pl + i * bw + bw * 0.18;
          const y = H - pb - h;
          return (
            <g key={d.label}>
              <rect className="bar" x={x} y={y} width={bw * 0.64} height={Math.max(0, h)} rx={5}
                onMouseEnter={() => setTip({ x: ((x + bw * 0.32) / W) * 100, y: (y / H) * 100, text: `${d.label}: ${d.hint ?? format(d.value)}` })}
                onMouseLeave={() => setTip(null)} onClick={() => setTip({ x: ((x + bw * 0.32) / W) * 100, y: (y / H) * 100, text: `${d.label}: ${d.hint ?? format(d.value)}` })} />
              <text x={pl + i * bw + bw / 2} y={H - 8} textAnchor="middle">{d.label}</text>
            </g>
          );
        })}
      </svg>
      {tip && <div className="chart-tip" style={{ left: `${tip.x}%`, top: `${tip.y}%` }}>{tip.text}</div>}
    </div>
  );
}

export function LineChart({ data, height = 220, format = (v) => String(v), min, max: maxProp, ariaLabel }: { data: Point[]; height?: number; format?: (v: number) => string; min?: number; max?: number; ariaLabel: string }) {
  const W = 600, H = height, pl = 44, pb = 26, pt = 12, pr = 8;
  const gid = useId().replace(/:/g, '');
  const values = data.map((d) => d.value);
  const lo = min ?? Math.floor(Math.min(...values, 0));
  const hi = maxProp ?? niceMax(Math.max(...values, 1));
  const { tip, setTip, ref } = useTip();
  const pts = useMemo(() => data.map((d, i) => ({
    x: pl + (data.length <= 1 ? 0 : (i * (W - pl - pr)) / (data.length - 1)),
    y: pt + (H - pt - pb) * (1 - (d.value - lo) / Math.max(1e-9, hi - lo)),
    d,
  })), [data, lo, hi, H]);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = pts.length ? `${path} L${pts[pts.length - 1].x},${H - pb} L${pts[0].x},${H - pb} Z` : '';
  const step = Math.max(1, Math.ceil(data.length / 7));
  return (
    <div ref={ref} style={{ position: 'relative' }} onMouseLeave={() => setTip(null)}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const x = ((e.clientX - r.left) / r.width) * W;
          const near = pts.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a), pts[0]);
          if (near) setTip({ x: (near.x / W) * 100, y: (near.y / H) * 100, text: `${near.d.label}: ${near.d.hint ?? format(near.d.value)}` });
        }}>
        <defs>
          <linearGradient id={`g${gid}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((f) => {
          const y = pt + (H - pt - pb) * (1 - f);
          return <g key={f}><line className="grid-line" x1={pl} x2={W - pr} y1={y} y2={y} /><text x={pl - 8} y={y + 4} textAnchor="end">{format(lo + (hi - lo) * f)}</text></g>;
        })}
        <path d={area} fill={`url(#g${gid})`} />
        <path d={path} className="line" />
        {/* The last date is always shown; the one before it is skipped when they would overlap. */}
        {pts.map((p, i) => ((i % step === 0 && pts.length - 1 - i >= step * 0.6) || i === pts.length - 1) && <text key={i} x={p.x} y={H - 8} textAnchor="middle">{p.d.label}</text>)}
        {tip && pts.length > 0 && <circle cx={(tip.x / 100) * W} cy={(tip.y / 100) * H} r={4.5} fill="var(--surface)" stroke="var(--brand)" strokeWidth={2.5} />}
      </svg>
      {tip && <div className="chart-tip" style={{ left: `${tip.x}%`, top: `${tip.y}%` }}>{tip.text}</div>}
    </div>
  );
}

const DONUT_COLORS = ['var(--brand)', '#0ea5e9', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444'];

export function Donut({ data, size = 150, center, format = (v) => String(v) }: { data: Point[]; size?: number; center?: React.ReactNode; format?: (v: number) => string }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const r = 42, c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="row gap-16" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
        <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label="Breakdown">
          <circle cx="50" cy="50" r={r} fill="none" stroke="var(--surface-3)" strokeWidth="13" />
          {data.map((d, i) => {
            const len = (d.value / total) * c;
            const el = <circle key={d.label} cx="50" cy="50" r={r} fill="none" stroke={DONUT_COLORS[i % DONUT_COLORS.length]} strokeWidth="13"
              strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-acc} transform="rotate(-90 50 50)" />;
            acc += len;
            return el;
          })}
        </svg>
        {center && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>{center}</div>}
      </div>
      <div className="col gap-4 grow">
        {data.map((d, i) => (
          <div key={d.label} className="row small between">
            <span className="row"><i className="dot" style={{ color: DONUT_COLORS[i % DONUT_COLORS.length] }} />{d.label}</span>
            <span className="num bold">{format(d.value)} <span className="subtle">· {Math.round((d.value / total) * 100)}%</span></span>
          </div>
        ))}
      </div>
    </div>
  );
}
