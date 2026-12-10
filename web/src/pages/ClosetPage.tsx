import { useEffect, useState } from "react";
import {
  api,
  colors,
  slots,
  title,
  useData,
  measurementNames,
  type Piece,
} from "../lib/api";
import { capitalize, errorText, slotLabel } from "../lib/labels";
import { useUnit, type Unit } from "../lib/units";
import { GarmentCard, Select, Pills } from "../components/UI";

type Neighbor = {
  outgoing: boolean;
  type: string;
  name: string;
  slot: string;
  properties: { reason?: string; reasons?: string[] };
};

function formatNeighborReason(n: Neighbor): string {
  if (n.type === "LAYERS_OVER") {
    return n.outgoing ? "Layers over it" : "Layers under it";
  }
  if (n.type === "WORN_WITH") return "Worn together";
  if (n.type === "USER_LIKES_PAIR") return "You liked these together";
  if (n.type === "CLASHES_WITH") return "You said these clash";
  const raw =
    n.properties.reason ||
    n.properties.reasons?.[0] ||
    n.type.toLowerCase();
  return capitalize(raw.replaceAll("_", " "));
}

function formatWearDate(dateStr: string): string {
  const parsed = new Date(dateStr + "T12:00:00");
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function Detail({
  g,
  close,
  onDeleted,
}: {
  g: Piece;
  close: () => void;
  onDeleted: (name: string) => void;
}) {
  const [unit, setUnit] = useUnit();
  const [showAll, setShowAll] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const { data, error } = useData<{
    neighbors: Neighbor[];
    wearHistory: { date: string; occasion: string }[];
  }>("garments/" + g.id);

  useEffect(() => {
    setShowAll(false);
    setDeleteError("");
  }, [g.id]);

  // Group connections by neighbor name so each piece appears once.
  const groupedConnections: { name: string; slot: string; reason: string }[] =
    [];
  const seen = new Set<string>();
  for (const n of data?.neighbors ?? []) {
    if (!n.slot || seen.has(n.name)) continue;
    seen.add(n.name);
    groupedConnections.push({
      name: n.name,
      slot: slotLabel[n.slot] ?? title(n.slot),
      reason: formatNeighborReason(n),
    });
  }
  const visibleConnections = showAll
    ? groupedConnections
    : groupedConnections.slice(0, 8);

  async function handleDelete() {
    if (!window.confirm(`Delete ${g.name}? This cannot be undone.`)) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await api<void>("garments/" + g.id, undefined, "DELETE");
      onDeleted(g.name);
    } catch (e) {
      setDeleteError(errorText(e));
      setDeleting(false);
    }
  }

  return (
    <dialog
      open
      aria-label={g.name}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      <div className="row">
        <h2>Piece details</h2>
        <button autoFocus onClick={close}>
          Close
        </button>
      </div>
      <GarmentCard g={g} showSize />
      <div className="unit-row">
        <Pills
          values={["cm", "in"]}
          selected={[unit]}
          change={(v) => setUnit(v as Unit)}
        />
      </div>
      <dl>
        {Object.entries(measurementNames).map(([key, label]) => {
          const n = g[key as keyof Piece];
          return (
            typeof n === "number" && (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  {(n / (unit === "cm" ? 1 : 2.54)).toFixed(1)} {unit}
                </dd>
              </div>
            )
          );
        })}
        {g.shaftHeight && (
          <div>
            <dt>Shaft height</dt>
            <dd>{capitalize(g.shaftHeight)}</dd>
          </div>
        )}
        {g.euSize && (
          <div>
            <dt>EU shoe size</dt>
            <dd>{g.euSize}</dd>
          </div>
        )}
      </dl>
      <h3>Wear history</h3>
      {error && <p role="alert">{error}</p>}
      {data && !data.wearHistory.length && (
        <p className="muted">Not worn yet.</p>
      )}
      {data?.wearHistory.map((w, i) => (
        <p key={i}>
          {formatWearDate(w.date)} · {capitalize(title(w.occasion))}
        </p>
      ))}
      <h3>Goes with</h3>
      {data && !groupedConnections.length && (
        <p className="muted">No connections yet.</p>
      )}
      {visibleConnections.map((n) => (
        <p key={n.name} className="connection-row">
          <b>{n.name}</b> · {n.slot}
          <br />
          <small>{n.reason}</small>
        </p>
      ))}
      {groupedConnections.length > 8 && (
        <button type="button" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Show fewer" : `Show all ${groupedConnections.length}`}
        </button>
      )}
      <div className="danger-zone">
        {deleteError && <p role="alert">{deleteError}</p>}
        <button
          type="button"
          className="danger"
          disabled={deleting}
          onClick={handleDelete}
        >
          {deleting ? "Deleting…" : "Delete this piece"}
        </button>
      </div>
    </dialog>
  );
}

export default function ClosetPage({
  pieces,
  reload,
  loading,
}: {
  pieces: Piece[];
  reload: () => void;
  loading: boolean;
}) {
  const [query, Q] = useState(""),
    [slot, S] = useState(""),
    [color, C] = useState(""),
    [status, A] = useState(""),
    [detail, D] = useState<Piece>(),
    [toast, T] = useState("");

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => T(""), 4000);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    if (!detail) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") D(undefined);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [detail]);

  const search = query.trim().toLowerCase();
  const filtered = pieces.filter(
    (g) =>
      (!search || g.name.toLowerCase().includes(search)) &&
      (!slot || g.slot === slot) &&
      (!color ||
        [g.primaryColor, g.secondaryColor].includes(
          color as Piece["primaryColor"],
        )) &&
      (!status || g.available === (status === "Available")),
  );

  return (
    <>
      <header>
        <h1>Your closet</h1>
        <p>
          {loading
            ? "Loading your closet…"
            : `${pieces.length} ${pieces.length === 1 ? "piece" : "pieces"} in your wardrobe`}
        </p>
      </header>
      <div className="filters">
        <label>
          Search your closet
          <input
            type="search"
            placeholder="Search by name"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
        </label>
        <Select
          label="Type"
          all="All types"
          values={slots}
          labels={slotLabel}
          value={slot}
          change={S}
        />
        <Select
          label="Color"
          all="All colors"
          values={colors}
          value={color}
          change={C}
        />
        <Select
          label="Availability"
          all="All"
          values={["Available", "In laundry"]}
          value={status}
          change={A}
        />
      </div>
      <p role="status" className="toast">
        {toast}
      </p>
      <section className="grid">
        {filtered.map((g) => (
          <article className={"card" + (g.available ? "" : " away")} key={g.id}>
            <button className="tile" onClick={() => D(g)}>
              <GarmentCard g={g} showSize />
            </button>
            {!g.available && (
              <span className="relaxed status-chip">In laundry</span>
            )}
            <button
              className="card-action"
              onClick={async () => {
                try {
                  await api(
                    "garments/" + g.id,
                    { available: !g.available },
                    "PATCH",
                  );
                  T(
                    g.available
                      ? `${g.name} sent to laundry.`
                      : `${g.name} is back.`,
                  );
                  reload();
                } catch (e) {
                  T(errorText(e));
                }
              }}
            >
              {g.available ? "Send to laundry" : "Back from laundry"}
            </button>
          </article>
        ))}
      </section>
      {!loading && !filtered.length && <p>No pieces match these filters.</p>}
      {detail && (
        <div className="overlay" onClick={() => D(undefined)}>
          <Detail
            g={detail}
            close={() => D(undefined)}
            onDeleted={(name) => {
              D(undefined);
              reload();
              T(`${name} deleted.`);
            }}
          />
        </div>
      )}
    </>
  );
}
