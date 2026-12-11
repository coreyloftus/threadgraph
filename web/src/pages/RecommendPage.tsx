import ProfilePhoto from "../components/ProfilePhoto";
import { useEffect, useRef, useState } from "react";
import {
  api,
  occasions,
  weathers,
  title,
  type Piece,
  type Outfit,
  type Metrics,
} from "../lib/api";
import { capitalize, errorText, weatherHint } from "../lib/labels";
import { Pills, CypherDrawer, Timing } from "../components/UI";
import { CloudRain, Layers, Shuffle, Sparkles } from "lucide-react";
import OutfitCard from "../components/OutfitCard";
import FlipbookStudio from "../components/FlipbookStudio";

type Request = {
  prompt: string;
  occasion: string;
  weather: string;
  rain: boolean;
  anchorGarmentId: string | null;
};

type Response = {
  outfits: Outfit[];
  cypher: string;
  engineMetrics: Metrics;
  relaxed: string[];
};

const STORAGE_KEY = "tg.lastRequest";

const initial: Request = {
  prompt: "rainy autumn coffee date",
  occasion: "date_night",
  weather: "cool",
  rain: true,
  anchorGarmentId: null,
};

function loadInitialRequest(): Request {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return initial;
    const parsed = JSON.parse(raw) as Partial<Request>;
    if (
      typeof parsed.occasion === "string" &&
      occasions.includes(parsed.occasion) &&
      typeof parsed.weather === "string" &&
      weathers.includes(parsed.weather)
    ) {
      return {
        prompt: typeof parsed.prompt === "string" ? parsed.prompt : "",
        occasion: parsed.occasion,
        weather: parsed.weather,
        rain: Boolean(parsed.rain),
        anchorGarmentId:
          typeof parsed.anchorGarmentId === "string"
            ? parsed.anchorGarmentId
            : null,
      };
    }
  } catch {
    // Ignore storage read errors.
  }
  return initial;
}

export default function RecommendPage({
  pieces,
  navigate,
}: {
  pieces: Piece[];
  navigate: (url: string) => void;
}) {
  const [studioMode, setStudioMode] = useState<"recommend" | "flipbook">(
    "recommend",
  );
  const [photoRevision, refreshPhoto] = useState(0);
  const [startReq] = useState<Request>(loadInitialRequest);
  const [form, set] = useState<Request>(startReq),
    [used, use] = useState<Request>(startReq),
    [limit, setLimit] = useState(3),
    [result, show] = useState<Response>(),
    [busy, wait] = useState(true),
    [msg, say] = useState(""),
    [cardStatus, setCardStatus] = useState<
      Record<string, { worn?: boolean; liked?: boolean }>
    >({});
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!msg) return;
    const id = window.setTimeout(() => say(""), 4000);
    return () => window.clearTimeout(id);
  }, [msg]);

  async function generate(
    q: Request,
    opts: { notice?: string; nextLimit?: number; scroll?: boolean } = {},
  ) {
    const nextLimit = opts.nextLimit ?? 3;
    wait(true);
    if (opts.notice !== undefined) say(opts.notice);
    setCardStatus({});
    try {
      const data = await api<Response>("outfits/recommend", {
        ...q,
        limit: nextLimit,
      });
      show(data);
      use(q);
      setLimit(nextLimit);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(q));
      } catch {
        // Ignore storage write errors.
      }
      if (opts.scroll) {
        requestAnimationFrame(() =>
          resultsRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          }),
        );
      }
    } catch (e) {
      say(errorText(e));
    } finally {
      wait(false);
    }
  }

  useEffect(() => {
    void generate(startReq);
  }, []);

  async function act(
    path: string,
    o: Outfit,
    extra?: { verdict?: string; clashPair?: [string, string] },
  ) {
    const key = o.garmentIds.join("|");
    wait(true);
    try {
      await api("outfits/" + path, {
        garmentIds: o.garmentIds,
        ...(path === "log"
          ? { occasion: used.occasion, weather: used.weather }
          : extra),
      });
      if (path === "log") {
        setCardStatus((prev) => ({
          ...prev,
          [key]: { ...prev[key], worn: true },
        }));
        say("Logged. These pieces move down in your picks for a few days.");
        wait(false);
      } else if (extra?.verdict === "like") {
        setCardStatus((prev) => ({
          ...prev,
          [key]: { ...prev[key], liked: true },
        }));
        say("Saved. You will see more like this.");
        wait(false);
      } else {
        await generate(used, {
          notice: "Got it. We will not pair those together.",
          nextLimit: limit,
        });
      }
    } catch (e) {
      say(errorText(e));
      wait(false);
    }
  }

  const anchorUnavailable = result?.relaxed.some((r) =>
    /anchor|laundry|unavailable/i.test(r),
  );

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>Outfit studio</h1>
          <p>Build a look around your plans and your measurements.</p>
        </div>
      </header>
      <div className="mode-switch" role="tablist">
        <button
          role="tab"
          aria-selected={studioMode === "recommend"}
          aria-pressed={studioMode === "recommend"}
          onClick={() => setStudioMode("recommend")}
        >
          <Layers size={16} />
          Outfit picks
        </button>
        <button
          role="tab"
          aria-selected={studioMode === "flipbook"}
          aria-pressed={studioMode === "flipbook"}
          onClick={() => setStudioMode("flipbook")}
        >
          <Shuffle size={16} />
          Mix &amp; Match Flipbook
        </button>
      </div>
      {studioMode === "flipbook" ? (
        <FlipbookStudio pieces={pieces} />
      ) : (
        <>
      <section className="card composer">
        <label htmlFor="prompt">What are you dressing for?</label>
        <input
          id="prompt"
          value={form.prompt}
          onChange={(e) => set({ ...form, prompt: e.target.value })}
        />
        <label>Occasion</label>
        <Pills
          values={occasions}
          selected={[form.occasion]}
          change={(occasion) => set({ ...form, occasion })}
        />
        <label>Weather</label>
        <div className="actions">
          <Pills
            values={weathers}
            selected={[form.weather]}
            change={(weather) => set({ ...form, weather })}
          />
          <button
            type="button"
            aria-pressed={form.rain}
            onClick={() => set({ ...form, rain: !form.rain })}
          >
            <CloudRain size={15} /> Rain
          </button>
        </div>
        <small className="weather-hint">
          {capitalize(title(form.weather))}: {weatherHint[form.weather]}
        </small>
        <div className="row">
          <label>
            Build around a piece (optional)
            <select
              value={form.anchorGarmentId ?? ""}
              onChange={(e) =>
                set({ ...form, anchorGarmentId: e.target.value || null })
              }
            >
              <option value="">No preference</option>
              {pieces.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={busy}
            className="primary"
            onClick={() => generate(form, { nextLimit: 3, scroll: true })}
          >
            <Sparkles size={16} />
            {busy ? "Finding outfits…" : "Generate outfits"}
          </button>
        </div>
      </section>
      <section className="card profile-strip">
        <ProfilePhoto
          changed={() => {
            refreshPhoto((n) => n + 1);
            void generate(used, { nextLimit: limit });
          }}
        />
      </section>
      <p role="status" className="toast">
        {msg}
      </p>
      {busy && !result && (
        <section className="card">
          <p>Putting outfits together…</p>
        </section>
      )}
      {result && (
        <>
          <div className="row results-head" ref={resultsRef}>
            <h2>Your outfits</h2>
            <Timing m={result.engineMetrics} />
          </div>
          {!result.outfits.length && (
            <section className="card">
              {anchorUnavailable && (
                <p>
                  <strong>That piece is in the laundry.</strong>
                </p>
              )}
              <p>
                Nothing clean fits that plan. Try a different occasion or
                weather, or bring pieces back from the laundry.
              </p>
              <p>
                <a
                  href="/closet"
                  className="text-link"
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                    e.preventDefault();
                    navigate("/closet");
                  }}
                >
                  Open your closet
                </a>
              </p>
            </section>
          )}
          {result.outfits.map((o, i) => (
            <OutfitCard
              key={[photoRevision, o.lookbookUrl, ...o.garmentIds].join("|")}
              o={o}
              index={i}
              occasion={used.occasion}
              weather={used.weather}
              status={cardStatus[o.garmentIds.join("|")]}
              act={act}
              busy={busy}
            />
          ))}
          {result.outfits.length >= 3 && limit < 6 && (
            <div className="more-outfits">
              <button
                disabled={busy}
                onClick={() => generate(used, { nextLimit: 6 })}
              >
                {busy ? "Loading more…" : "Show more outfits"}
              </button>
            </div>
          )}
          <CypherDrawer query={result.cypher} m={result.engineMetrics} />
        </>
      )}
        </>
      )}
    </>
  );
}
