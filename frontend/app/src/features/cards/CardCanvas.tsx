import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

/**
 * A live picture of a card on which each part can be dragged. Positions are fractions of the card, the same
 * numbers the printed PDF uses, so what is placed here is where it prints. Sizes are in points (1 pt = S px).
 */
export type Spot = { x: number; y: number };
export type Spots = Record<string, Spot>;

export const ID_SPOTS: Spots = {
  logo: { x: 0.03, y: 0.026 }, school: { x: 0.128, y: 0.037 }, photo: { x: 0.038, y: 0.217 }, name: { x: 0.287, y: 0.217 },
  facts: { x: 0.287, y: 0.307 }, qr: { x: 0.038, y: 0.788 }, address: { x: 0.189, y: 0.857 }, sign: { x: 0.66, y: 0.931 },
};
export const ADMIT_SPOTS: Spots = { logo: { x: 0, y: 0 }, title: { x: 0.085, y: 0.006 }, student: { x: 0, y: 0.159 }, photo: { x: 0.893, y: 0.147 } };

export const ID_CARD = { w: 264.64, h: 188.97 };
export const ADMIT_CARD = { w: 523.28, h: 340 };

export interface Part { id: string; label: string; w: number; h: number; node: ReactNode }

interface Props {
  card: { w: number; h: number };
  scale: number;
  parts: Part[];
  spots: Spots;
  defaults: Spots;
  /** The card's own background: bands, borders and the like, drawn under the parts. */
  backdrop?: ReactNode;
  movable: boolean;
  /** Parts may not go below this many points from the top (the rest of the card is not theirs to use). */
  maxY?: number;
  onMove: (id: string, spot: Spot) => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

export function CardCanvas({ card, scale, parts, spots, defaults, backdrop, movable, maxY, onMove }: Props) {
  const [active, setActive] = useState<string | null>(null);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const W = card.w * scale;
  const H = card.h * scale;

  const place = (p: Part, px: number, py: number) => {
    const x = clamp(px / W, 0, (card.w - p.w) / card.w);
    const y = clamp(py / H, 0, ((maxY ?? card.h) - p.h) / card.h);
    onMove(p.id, { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
  };
  const down = (p: Part) => (e: PointerEvent<HTMLDivElement>) => {
    if (!movable) return;
    const r = box.current!.getBoundingClientRect();
    const s = spots[p.id] ?? defaults[p.id]!;
    drag.current = { id: p.id, dx: e.clientX - r.left - s.x * W, dy: e.clientY - r.top - s.y * H };
    e.currentTarget.setPointerCapture(e.pointerId);
    setActive(p.id);
  };
  const move = (p: Part) => (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.id !== p.id) return;
    const r = box.current!.getBoundingClientRect();
    place(p, e.clientX - r.left - drag.current.dx, e.clientY - r.top - drag.current.dy);
  };
  const up = () => { drag.current = null; setActive(null); };
  const key = (p: Part) => (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 10 : 1;
    const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = by[e.key];
    if (!movable || !d) return;
    e.preventDefault();
    const s = spots[p.id] ?? defaults[p.id]!;
    place(p, s.x * W + d[0] * scale, s.y * H + d[1] * scale);
  };

  // Parts that sit on top of each other print on top of each other, so say so.
  const rect = (p: Part) => { const s = spots[p.id] ?? defaults[p.id]!; return { l: s.x * card.w, t: s.y * card.h, r: s.x * card.w + p.w, b: s.y * card.h + p.h }; };
  const clash = new Set<string>();
  parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
    const A = rect(a), B = rect(b);
    if (A.l < B.r - 2 && B.l < A.r - 2 && A.t < B.b - 2 && B.t < A.b - 2) { clash.add(a.id); clash.add(b.id); }
  }));

  return (
    <div className="card-canvas-wrap">
      <div ref={box} className="card-canvas" style={{ width: W, height: H, fontSize: scale * 8 } as CSSProperties}>
        {backdrop}
        {parts.map((p) => {
          const s = spots[p.id] ?? defaults[p.id]!;
          return (
            <div
              key={p.id}
              className="card-part"
              data-active={active === p.id || undefined}
              data-movable={movable || undefined}
              data-clash={clash.has(p.id) || undefined}
              role={movable ? 'button' : undefined}
              tabIndex={movable ? 0 : undefined}
              aria-label={movable ? `${p.label}. Drag to move, or use the arrow keys.` : p.label}
              title={movable ? `${p.label} - drag to move` : undefined}
              style={{ left: s.x * W, top: s.y * H, width: p.w * scale, height: p.h * scale }}
              onPointerDown={down(p)}
              onPointerMove={move(p)}
              onPointerUp={up}
              onPointerCancel={up}
              onKeyDown={key(p)}
            >
              {p.node}
            </div>
          );
        })}
      </div>
      {clash.size > 0 && <div className="small card-clash" role="status">Some parts overlap and will print on top of each other. Move them apart.</div>}
    </div>
  );
}
