import { useState, type CSSProperties } from "react";
import { generateLookbook, title, type Outfit } from "../lib/api";
import { errorText } from "../lib/labels";

// Trace four pinked edges in clockwise order.
const points: string[] = [];
for (let i = 0; i < 32; i++)
  points.push((i * 100) / 32 + "% " + (i % 2 ? 2 : 0) + "%");
for (let i = 0; i < 24; i++)
  points.push((i % 2 ? 98 : 100) + "% " + (i * 100) / 24 + "%");
for (let i = 0; i < 32; i++)
  points.push(100 - (i * 100) / 32 + "% " + (i % 2 ? 98 : 100) + "%");
for (let i = 0; i < 24; i++)
  points.push((i % 2 ? 2 : 0) + "% " + (100 - (i * 100) / 24) + "%");
const clipPath = "polygon(" + points.join(",") + ")";

export default function LookbookCanvas({ o }: { o: Outfit }) {
  const [url, setUrl] = useState(o.lookbookUrl),
    [editorial, setEditorial] = useState(!!url),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [active, select] = useState("");
  const boardColors = Array.from(
    { length: 3 },
    (_, i) => o.swatches[i % o.swatches.length],
  ).filter(Boolean);
  const highlighted = o.swatches.find((s) => s.name === active);
  if (highlighted && !boardColors.includes(highlighted))
    boardColors[2] = highlighted;

  async function compose() {
    setBusy(true);
    setNotice("");
    try {
      const r = await generateLookbook(o.garmentIds, !!url);
      setUrl(
        r.lookbookUrl &&
          (r.cached ? r.lookbookUrl : r.lookbookUrl + "?v=" + Date.now()),
      );
      setEditorial(!!r.lookbookUrl);
      if (r.message?.includes("GEMINI_API_KEY")) {
        setNotice(
          "A photo try-on needs the optional AI key. Here is your color board.",
        );
      } else {
        setNotice(r.message ?? "");
      }
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="lookbook">
      <div
        className={"studio-frame" + (busy ? " composing" : "")}
        aria-busy={busy}
      >
        {editorial && url && !busy ? (
          <>
            <img
              className="portrait"
              src={url}
              alt={
                "Editorial lookbook featuring " +
                o.garments.map((g) => g.name).join(", ")
              }
            />
            <small
              className="book-badge"
              title={
                url.includes("/lb-")
                  ? "Gemini Try-On"
                  : "Relate Lookbook · Cached"
              }
            >
              {url.includes("/lb-") ? "AI try-on" : "Lookbook"}
            </small>
          </>
        ) : (
          <>
            {boardColors.map((s, i) => (
              <div
                key={i}
                className={
                  "fabric fabric-" + i + (active === s.name ? " selected" : "")
                }
                style={{ "--swatch": s.hex } as CSSProperties}
              >
                <div style={{ clipPath }}>
                  <div className="weave" style={{ clipPath }} />
                  <span>
                    RELATE COLOR
                    <br />
                    <b>{s.swatchCode}</b>
                    <br />
                    {title(s.name)}
                  </span>
                </div>
              </div>
            ))}
            {o.garments.map((g) => (
              <div
                key={g.id}
                className={
                  "flat-piece flat-" +
                  g.slot +
                  (active === g.primaryColor ? " selected" : "")
                }
              >
                {g.photoUrl ? (
                  <img src={g.photoUrl} alt={g.name} />
                ) : (
                  <span>{g.name}</span>
                )}
              </div>
            ))}
            {busy && (
              <span role="status" className="book-badge">
                Creating your lookbook…
              </span>
            )}
          </>
        )}
      </div>
      <div className="book-controls">
        <div className="book-modes">
          {url && (
            <button
              disabled={busy}
              aria-pressed={editorial}
              onClick={() => setEditorial(true)}
            >
              Editorial
            </button>
          )}
          <button
            disabled={busy}
            aria-pressed={!editorial}
            onClick={() => setEditorial(false)}
          >
            Swatch Board
          </button>
        </div>
        <button onClick={compose} disabled={busy}>
          {url ? "Regenerate" : "Generate Lookbook"}
        </button>
      </div>
      <div className="swatch-chips">
        {o.swatches.map((s) => (
          <button
            key={s.name}
            className="swatch-chip"
            disabled={busy}
            aria-pressed={active === s.name}
            onClick={() => {
              select(s.name === active ? "" : s.name);
              setEditorial(false);
            }}
          >
            <i style={{ background: s.hex }} />
            {title(s.name)}
          </button>
        ))}
      </div>
      {notice && <small role="status">{notice}</small>}
    </section>
  );
}
