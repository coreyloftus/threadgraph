import { useState } from "react";
import {
  api,
  colors,
  slots,
  useData,
  measurementNames,
  type Piece,
} from "../lib/api";
import { GarmentCard, Select, Pills } from "../components/UI";
function Detail({ g, close }: { g: Piece; close: () => void }) {
  const [unit, set] = useState("cm");
  const { data, error } = useData<{
    neighbors: {
      outgoing: boolean;
      type: string;
      name: string;
      slot: string;
      properties: { reason?: string; reasons?: string[] };
    }[];
    wearHistory: { date: string; occasion: string }[];
  }>("garments/" + g.id);
  return (
    <dialog
      open
      aria-label={g.name}
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      <div className="row">
        <h2>Piece details</h2>
        <button autoFocus onClick={close}>
          Close
        </button>
      </div>
      <GarmentCard g={g} />
      <Pills values={["cm", "in"]} selected={[unit]} change={set} />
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
            <dd>{g.shaftHeight}</dd>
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
      {error}
      {data && !data.wearHistory.length && "No wears recorded."}
      {data?.wearHistory.map((w, i) => (
        <p key={i}>
          {w.date} · {w.occasion}
        </p>
      ))}
      <h3>Direct connections</h3>
      {data?.neighbors
        .filter((n) => n.slot)
        .map((n, i) => (
          <p key={i}>
            <b>{n.name}</b> · {n.slot}
            <br />
            <small>
              {n.type === "LAYERS_OVER"
                ? `${n.outgoing ? "Layers over" : "Layers under"} ${n.name}`
                : n.properties.reason ||
                  n.properties.reasons?.join(", ") ||
                  {
                    WORN_WITH: "Worn together",
                    USER_LIKES_PAIR: "Liked together",
                  }[n.type] ||
                  n.type.toLowerCase().replaceAll("_", " ")}
            </small>
          </p>
        ))}
    </dialog>
  );
}
export default function ClosetPage({
  pieces,
  reload,
}: {
  pieces: Piece[];
  reload: () => void;
}) {
  const [slot, S] = useState(""),
    [color, C] = useState(""),
    [status, A] = useState(""),
    [detail, D] = useState<Piece>(),
    [error, E] = useState("");
  const filtered = pieces.filter(
    (g) =>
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
        <p>{pieces.length} garments in your wardrobe</p>
      </header>
      <div className="filters">
        <Select
          label="Slot"
          all="All slots"
          values={slots}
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
      <p role="status">{error}</p>
      <section className="grid">
        {filtered.map((g) => (
          <article className="card" key={g.id}>
            <button className="tile" onClick={() => D(g)}>
              <GarmentCard g={g} />
            </button>
            <button
              onClick={async () => {
                try {
                  await api(
                    "garments/" + g.id,
                    { available: !g.available },
                    "PATCH",
                  );
                  reload();
                } catch (e) {
                  E(String(e));
                }
              }}
            >
              {g.available ? "Send to laundry" : "Return to closet"}
            </button>
          </article>
        ))}
      </section>
      {!filtered.length && <p>No pieces match these filters.</p>}
      {detail && (
        <div className="overlay">
          <Detail g={detail} close={() => D(undefined)} />
        </div>
      )}
    </>
  );
}
