import { colors, hex, title, type Piece, type Metrics } from "../lib/api";
export function Pills({
  values,
  selected,
  change,
}: {
  values: string[];
  selected: string[];
  change: (s: string) => void;
}) {
  return (
    <div className="pills">
      {values.map((v) => (
        <button
          type="button"
          key={v}
          aria-pressed={selected.includes(v)}
          onClick={() => change(v)}
        >
          {title(v)}
        </button>
      ))}
    </div>
  );
}
export function Select({
  label,
  values,
  value,
  change,
  all,
}: {
  label: string;
  values: string[];
  value: string;
  change: (s: string) => void;
  all?: string;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => change(e.target.value)}>
        {all && <option value="">{all}</option>}
        {values.map((v) => (
          <option key={v} value={v}>
            {title(v)}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Timing({ m }: { m: Metrics }) {
  return <small className="metric">Relate · {m.elapsedMs.toFixed(1)} ms</small>;
}
export function CypherDrawer({ query, m }: { query: string; m: Metrics }) {
  return (
    <details>
      <summary>Inspect Cypher · {m.elapsedMs.toFixed(1)} ms</summary>
      <pre>{query}</pre>
      <p className="mono">
        Parse {m.parseMs.toFixed(2)} · Plan {m.planMs.toFixed(2)} · Execute{" "}
        {m.executeMs.toFixed(2)} ms
      </p>
    </details>
  );
}
export function GarmentCard({ g }: { g: Piece }) {
  return (
    <>
      <div className="plate">
        {g.photoUrl ? (
          <img src={g.photoUrl} alt={g.name} />
        ) : (
          <span>{title(g.category)}</span>
        )}
      </div>
      <small>
        <i style={{ background: hex[colors.indexOf(g.primaryColor)] }} />
        {title(g.slot)}
      </small>
      <h3>{g.name}</h3>
      <span className="mono">
        {[
          g.pitToPitCm && g.pitToPitCm + "cm P2P",
          g.lengthCm && g.lengthCm + "cm L",
          g.waistCm && g.waistCm + "cm waist",
          g.euSize && "EU " + g.euSize,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </>
  );
}
