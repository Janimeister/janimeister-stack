import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { locale, t } from "./i18n";
import { numberText } from "./units";

export type ChartPoint = { label: string; short: string; value: number };

const height = 200;
const edge = { top: 24, right: 14, bottom: 26, left: 40 };

/** Round steps from zero, or from just under the lowest value of a line. */
function scale(values: number[], zero: boolean) {
  const high = Math.max(...values, zero ? 1 : 0);
  const low = zero ? 0 : Math.min(...values);
  const rough = (high - low || high || 1) / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(
    [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough)!,
    zero ? 1 : 0,
  );
  const start = Math.floor(low / step) * step;
  const count = Math.max(Math.ceil((high - start) / step - 1e-9), 1);
  return Array.from({ length: count + 1 }, (_, i) =>
    Number((start + i * step).toFixed(6)),
  );
}

/** One series, as bars or as a line, with the same values in a table. */
export function Chart({
  kind,
  title,
  labelHeading,
  points,
  format,
}: {
  kind: "bars" | "line";
  title: string;
  labelHeading: string;
  points: ChartPoint[];
  format: (value: number) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(entry.contentRect.width, 200)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const ticks = scale(
    points.map((p) => p.value),
    kind === "bars",
  );
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const inner = width - edge.left - edge.right;
  const base = height - edge.bottom;
  const slot = inner / points.length;
  const x = (i: number) => edge.left + slot * (i + 0.5);
  const y = (value: number) =>
    base - ((value - low) / (high - low)) * (base - edge.top);
  const bar = Math.min(slot * 0.7, 24);
  // As many dates as fit without touching, counted from the latest.
  const every = Math.ceil(points.length / Math.max(Math.floor(inner / 64), 1));
  const shown = active === null ? undefined : points[active];
  const last = points.length - 1;
  const move = (event: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    setActive((now) => Math.min(Math.max((now ?? last) + by, 0), last));
  };
  return (
    <figure className="chart">
      <div
        ref={box}
        className="relative"
        role="img"
        aria-label={`${title}. ${points[last].label}: ${format(points[last].value)}`}
        tabIndex={0}
        onKeyDown={move}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) setActive(last);
        }}
        onBlur={() => setActive(null)}
        onPointerMove={(event) => {
          const { left } = event.currentTarget.getBoundingClientRect();
          const i = Math.floor((event.clientX - left - edge.left) / slot);
          setActive(i >= 0 && i <= last ? i : null);
        }}
        onPointerLeave={() => setActive(null)}
      >
        <svg width={width} height={height} aria-hidden="true">
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                className="grid-line"
                x1={edge.left}
                x2={width - edge.right}
                y1={y(tick)}
                y2={y(tick)}
              />
              <text x={edge.left - 8} y={y(tick) + 4} textAnchor="end">
                {numberText(tick, locale)}
              </text>
            </g>
          ))}
          {points.map((point, i) =>
            (last - i) % every ? null : (
              <text key={i} x={x(i)} y={height - 6} textAnchor="middle">
                {point.short}
              </text>
            ),
          )}
          {kind === "bars" ? (
            points.map(({ value }, i) => {
              if (!value) return null;
              const [left, top] = [x(i) - bar / 2, y(value)];
              const r = Math.min(4, bar / 2, base - top);
              return (
                <path
                  key={i}
                  className={i === active ? "mark active" : "mark"}
                  d={`M${left} ${base}V${top + r}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}V${base}z`}
                />
              );
            })
          ) : (
            <>
              {active !== null && (
                <line
                  className="crosshair"
                  x1={x(active)}
                  x2={x(active)}
                  y1={edge.top}
                  y2={base}
                />
              )}
              <polyline
                className="series"
                points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")}
              />
              {points.map((p, i) =>
                // Dots only where they stay apart.
                slot < 14 && i !== last && i !== active ? null : (
                  <circle
                    key={i}
                    className="dot"
                    cx={x(i)}
                    cy={y(p.value)}
                    r={i === active ? 6 : 4.5}
                  />
                ),
              )}
            </>
          )}
        </svg>
        {shown && (
          <div
            className="chart-tip"
            style={{
              left: Math.min(Math.max(x(active!), 70), width - 70),
            }}
          >
            <strong>{format(shown.value)}</strong>
            <span>{shown.label}</span>
          </div>
        )}
      </div>
      <details>
        <summary>{t("Show as a table")}</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{labelHeading}</th>
              <th scope="col">{t("Value")}</th>
            </tr>
          </thead>
          <tbody>
            {[...points].reverse().map((point, i) => (
              <tr key={i}>
                <td>{point.label}</td>
                <td>{format(point.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
