import { useRef } from 'preact/hooks';
import { fmtClimb, fmtDist, type Units } from '../format';

interface Props {
  profile: { dist: number[]; ele: number[] };
  units: Units;
  colour: string;
  /** Called with metres along the route while the pointer is over the chart, null when it leaves. */
  onProbe?: (dist: number | null) => void;
}

const W = 340;
const H = 96;
const PAD = { l: 4, r: 4, t: 14, b: 16 };

export function ElevationChart({ profile, units, colour, onProbe }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const { dist, ele } = profile;
  const total = dist[dist.length - 1] || 1;
  let min = Infinity;
  let max = -Infinity;
  for (const e of ele) {
    if (e < min) min = e;
    if (e > max) max = e;
  }
  // Keep gentle routes from looking like mountains.
  const span = Math.max(60, max - min);
  const base = min - span * 0.08;
  const x = (d: number) => PAD.l + (d / total) * (W - PAD.l - PAD.r);
  const y = (e: number) => H - PAD.b - ((e - base) / (span * 1.12)) * (H - PAD.t - PAD.b);
  let line = '';
  for (let i = 0; i < dist.length; i++) line += `${i ? 'L' : 'M'}${x(dist[i]).toFixed(1)},${y(ele[i]).toFixed(1)}`;
  const area = `${line}L${x(total).toFixed(1)},${H - PAD.b}L${x(0).toFixed(1)},${H - PAD.b}Z`;
  const iMax = ele.indexOf(max);

  const probe = (ev: PointerEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box || !onProbe) return;
    const f = ((ev.clientX - box.left) / box.width) * W;
    onProbe(Math.max(0, Math.min(total, ((f - PAD.l) / (W - PAD.l - PAD.r)) * total)));
  };

  return (
    <svg
      ref={ref}
      class="elev"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Elevation profile: lowest ${fmtClimb(min, units)}, highest ${fmtClimb(max, units)}`}
      onPointerMove={probe}
      onPointerDown={probe}
      onPointerLeave={() => onProbe?.(null)}
    >
      <path d={area} fill={colour} opacity="0.16" />
      <path d={line} fill="none" stroke={colour} stroke-width="1.8" stroke-linejoin="round" />
      <line x1={PAD.l} x2={W - PAD.r} y1={H - PAD.b} y2={H - PAD.b} class="elev-axis" />
      <circle cx={x(dist[iMax])} cy={y(max)} r="2.6" fill={colour} />
      <text x={Math.min(W - 40, Math.max(30, x(dist[iMax])))} y={Math.max(10, y(max) - 5)} text-anchor="middle" class="elev-label">
        {fmtClimb(max, units)}
      </text>
      <text x={PAD.l} y={H - 3} class="elev-tick">0</text>
      <text x={W / 2} y={H - 3} text-anchor="middle" class="elev-tick">{fmtDist(total / 2, units)}</text>
      <text x={W - PAD.r} y={H - 3} text-anchor="end" class="elev-tick">{fmtDist(total, units)}</text>
    </svg>
  );
}
