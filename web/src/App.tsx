import { useEffect, useState, lazy, Suspense } from "react";
import {
  Layers,
  Shirt,
  CirclePlus,
  ChartNoAxesColumn,
  Network,
} from "lucide-react";
import { useData, type Piece } from "./lib/api";
import RecommendPage from "./pages/RecommendPage";
import ClosetPage from "./pages/ClosetPage";
import AddGarmentPage from "./pages/AddGarmentPage";
import InsightsPage from "./pages/InsightsPage";
const GraphExplorerPage = lazy(() => import("./pages/GraphExplorerPage"));
const tabs = [
  ["/", "Outfits", Layers],
  ["/closet", "Closet", Shirt],
  ["/add", "Add", CirclePlus],
  ["/insights", "Insights", ChartNoAxesColumn],
  ["/graph", "Graph", Network],
] as const;
export default function App() {
  const [path, P] = useState(location.pathname),
    [version, V] = useState(0);
  const { data, error } = useData<{ garments: Piece[] }>("garments", version);
  const pieces = data?.garments ?? [];
  const reload = () => V((x) => x + 1);
  useEffect(() => {
    const f = () => P(location.pathname);
    window.addEventListener("popstate", f);
    return () => window.removeEventListener("popstate", f);
  }, []);
  return (
    <>
      <aside>
        <div className="brand">
          <img src="/icon.svg" alt="" />
          Threadgraph
        </div>
        <nav>
          {tabs.map(([url, label, Icon]) => (
            <a
              aria-current={url === path ? "page" : undefined}
              key={url}
              href={url}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                e.preventDefault();
                history.pushState(null, "", url);
                P(url);
                scrollTo(0, 0);
              }}
            >
              <Icon size={19} />
              {label}
            </a>
          ))}
        </nav>
      </aside>
      <main>
        <div className="mast">
          <span>Personal wardrobe</span>
          <span>{pieces.length} pieces</span>
        </div>
        {error && <p role="alert">{error}</p>}
        {path === "/closet" ? (
          <ClosetPage {...{ pieces, reload }} />
        ) : path === "/add" ? (
          <AddGarmentPage reload={reload} />
        ) : path === "/insights" ? (
          <InsightsPage />
        ) : path === "/graph" ? (
          <Suspense fallback={<p>Loading graph…</p>}>
            <GraphExplorerPage />
          </Suspense>
        ) : (
          <RecommendPage pieces={pieces} />
        )}
      </main>
    </>
  );
}
