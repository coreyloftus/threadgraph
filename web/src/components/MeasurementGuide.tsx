import { measurementNames, type Piece } from "../lib/api";
import { useUnit, type Unit } from "../lib/units";
import { Pills } from "./UI";

type Key = keyof typeof measurementNames;

export default function MeasurementGuide({
  g,
  set,
}: {
  g: Partial<Piece>;
  set: (k: Key | "euSize", n: number | undefined) => void;
}) {
  const [unit, setUnit] = useUnit();
  const bottom = g.slot === "bottom",
    top = ["base_top", "mid_layer", "outerwear"].includes(g.slot || "");
  const keys: Key[] = bottom
    ? ["waistCm", "riseCm", "inseamCm", "hemOpeningCm"]
    : top
      ? ["pitToPitCm", "shoulderCm", "lengthCm", "sleeveCm"]
      : g.slot === "accessory"
        ? ["lengthCm"]
        : [];
  const lines = bottom
    ? [
        [60, 27, 140, 27],
        [101, 31, 101, 75],
        [98, 81, 79, 148],
        [53, 148, 79, 148],
      ]
    : [
        [68, 70, 132, 70],
        [73, 36, 126, 36],
        [99, 41, 99, 146],
        [133, 43, 153, 112],
      ];
  return (
    <section>
      <div className="row unit-pills">
        <h3>Flat measurements</h3>
        <Pills
          values={["cm", "in"]}
          selected={[unit]}
          change={(v) => setUnit(v as Unit)}
        />
      </div>
      <p className="muted">
        Optional. Lay the piece flat and measure straight across. Measurements
        make layering picks more accurate.
      </p>
      {(top || bottom) && (
        <svg
          className="guide"
          viewBox="0 0 300 170"
          aria-label="Flat-lay measurement guide"
        >
          <defs>
            <marker
              id="arrow"
              viewBox="0 0 8 8"
              refX="4"
              refY="4"
              markerWidth="4"
              markerHeight="4"
              orient="auto-start-reverse"
            >
              <path d="M0 0L8 4L0 8Z" fill="#326149" />
            </marker>
          </defs>
          <path
            fill="#e1d9c7"
            stroke="#b7ac96"
            d={
              bottom
                ? "M60 22H140L148 153H118L100 79L81 153H52Z"
                : "M72 34L87 25Q99 38 112 25L133 34L159 115L144 121L133 77V149H67V77L54 121L39 115Z"
            }
          />
          {lines.map(([x1, y1, x2, y2], i) => (
            <g key={i}>
              <line
                {...{ x1, y1, x2, y2 }}
                stroke="#326149"
                strokeWidth="2"
                markerStart="url(#arrow)"
                markerEnd="url(#arrow)"
              />
              <text x={x1 - 7} y={y1 - 4}>
                {i + 1}
              </text>
              <text x="176" y={53 + i * 22}>
                {i + 1}. {measurementNames[keys[i]]}
              </text>
            </g>
          ))}
        </svg>
      )}
      <div className="filters">
        {keys.map((k) => (
          <label key={k}>
            {measurementNames[k]} ({unit})
            <input
              type="number"
              step="any"
              min="0.1"
              value={
                g[k] == null
                  ? ""
                  : Number((g[k]! / (unit === "cm" ? 1 : 2.54)).toFixed(2))
              }
              onChange={(e) =>
                set(
                  k,
                  e.target.value
                    ? Number(e.target.value) * (unit === "cm" ? 1 : 2.54)
                    : undefined,
                )
              }
            />
          </label>
        ))}
        {g.slot === "footwear" && (
          <label>
            EU size
            <input
              type="number"
              value={g.euSize ?? ""}
              onChange={(e) =>
                set(
                  "euSize",
                  e.target.value ? e.target.valueAsNumber : undefined,
                )
              }
            />
          </label>
        )}
      </div>
    </section>
  );
}
