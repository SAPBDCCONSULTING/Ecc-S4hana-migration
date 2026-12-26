import type { Impact, ImpactNode } from '@migrax/contracts';
import { OBJECT_TYPE_LABEL } from '@/lib/format';
import styles from './ImpactMap.module.css';

const W = 210;
const H = 48;
const GX = 48;
const GY = 14;
/** Beyond this the drawing stops being readable; the table below still lists everything. */
export const MAX_DRAWN_NODES = 120;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const ROOT = '__change';

/**
 * Layered map, left to right: the SAP change, the objects that need work, then the objects that depend on them.
 * Server-rendered SVG; every object box is a link.
 */
export function ImpactMap({ impact }: { impact: Impact }) {
  const columns: string[][] = [[ROOT]];
  const node = new Map<string, ImpactNode>(impact.nodes.map((n) => [n.objectKey, n]));
  for (const n of impact.nodes) (columns[n.depth] ??= []).push(n.objectKey);
  const cols = columns.filter(Boolean);
  const colOf = new Map<string, number>();
  cols.forEach((c, i) => c.forEach((k) => colOf.set(k, i)));

  const tall = (c: string[]) => c.length * (H + GY) - GY;
  const height = Math.max(...cols.map(tall)) + GY * 2;
  const width = cols.length * (W + GX) - GX + 16;
  const pos = new Map<string, { x: number; y: number }>();
  cols.forEach((c, i) => {
    let y = (height - tall(c)) / 2;
    for (const k of c) {
      pos.set(k, { x: i * (W + GX) + 2, y });
      y += H + GY;
    }
  });

  const paths = impact.edges.flatMap((e, i) => {
    const a = pos.get(e.from ?? ROOT);
    const b = pos.get(e.to);
    if (!a || !b) return [];
    const x1 = a.x + W;
    const y1 = a.y + H / 2;
    const x2 = b.x;
    const y2 = b.y + H / 2;
    const mid = (x1 + x2) / 2;
    return [
      <path
        key={i}
        d={`M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2 - 6} ${y2}`}
        markerEnd="url(#impact-arrow)"
      />,
    ];
  });

  // Show what SAP changed (tables, transactions), not every field the code touched.
  // Customer objects (Z*, Y*, /NS/) are never "the SAP change"; fall back to the rule title.
  const changed = [...new Set(impact.targets.map((t) => t.split('-')[0]!))].filter(
    (t) => !/^([ZY]|\/)/i.test(t),
  );
  const changeLabel = changed.length ? changed.join(', ') : impact.title;
  return (
    <div
      className={styles.canvas}
      tabIndex={0}
      role="region"
      aria-label="Impact map (scroll to see all of it)"
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={styles.svg}
        aria-labelledby="impact-svg-title"
        role="img"
      >
        <title id="impact-svg-title">
          {`Impact of ${impact.ruleId}: ${impact.nodes.filter((n) => n.affected).length} objects need work, ${impact.nodes.filter((n) => !n.affected).length} depend on them`}
        </title>
        <defs>
          <marker
            id="impact-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M0 0 L10 5 L0 10 z" className={styles.arrowHead} />
          </marker>
        </defs>
        <g className={styles.edges}>{paths}</g>
        {[...pos.entries()].map(([key, p]) => {
          if (key === ROOT) {
            return (
              <g key={key} transform={`translate(${p.x},${p.y})`} className={`${styles.node} ${styles.root}`}>
                <title>{`${impact.ruleId}: ${impact.title}`}</title>
                <rect width={W} height={H} rx={8} />
                <text x={12} y={20}>
                  {clip(changeLabel, 26)}
                </text>
                <text x={12} y={37} className={styles.sub}>
                  SAP change · {impact.ruleId}
                </text>
              </g>
            );
          }
          const n = node.get(key)!;
          const type = OBJECT_TYPE_LABEL[n.type] ?? n.type;
          const sub = `${type} · ${n.affected ? 'needs work' : 'depends on it'}`;
          return (
            <a
              key={key}
              href={n.findingId ? `/findings/${n.findingId}` : `/objects/${n.id}`}
              className={styles.link}
            >
              <g
                transform={`translate(${p.x},${p.y})`}
                className={`${styles.node} ${n.affected ? styles.hit : ''}`}
              >
                <title>{`${n.name}: ${sub}`}</title>
                <rect width={W} height={H} rx={8} />
                <text x={12} y={20}>
                  {clip(n.name, 26)}
                </text>
                <text x={12} y={37} className={styles.sub}>
                  {clip(sub, 34)}
                </text>
              </g>
            </a>
          );
        })}
      </svg>
    </div>
  );
}
