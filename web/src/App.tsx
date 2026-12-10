import { useEffect, useState, lazy, Suspense } from "react";
import {
  Layers,
  Shirt,
  CirclePlus,
  ShoppingBag,
  ChartNoAxesColumn,
  Network,
} from "lucide-react";
import { useData, type Piece } from "./lib/api";
import RecommendPage from "./pages/RecommendPage";
import ClosetPage from "./pages/ClosetPage";
import AddGarmentPage from "./pages/AddGarmentPage";
import FittingRoomPage from "./pages/FittingRoomPage";
import InsightsPage from "./pages/InsightsPage";

const GraphExplorerPage = lazy(() => import("./pages/GraphExplorerPage"));

const mainTabs = [
  ["/", "Outfits", Layers],
  ["/closet", "Closet", Shirt],
  ["/try", "Try on", ShoppingBag],
  ["/add", "Add", CirclePlus],
  ["/insights", "Insights", ChartNoAxesColumn],
] as const;

const graphTab = ["/graph", "Graph", Network] as const;

export default function App() {
  const [path, P] = useState(location.pathname),
    [version, V] = useState(0);
  const { data, error } = useData<{ garments: Piece[] }>("garments", version);
  const loading = !data && !error;
  const pieces = data?.garments ?? [];
  const reload = () => V((x) => x + 1);

  function navigate(url: string) {
    history.pushState(null, "", url);
    P(url);
    scrollTo(0, 0);
  }

  useEffect(() => {
    const f = () => P(location.pathname);
    window.addEventListener("popstate", f);
    return () => window.removeEventListener("popstate", f);
  }, []);

  const renderLink = ([url, label, Icon]: readonly [
    string,
    string,
    typeof Layers,
  ]) => (
    <a
      aria-current={url === path ? "page" : undefined}
      key={url}
      href={url}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(url);
      }}
    >
      <Icon size={19} />
      {label}
    </a>
  );

  return (
    <>
      <aside>
        <div className="brand">
          <img src="/icon.svg" alt="" />
          Threadgraph
        </div>
        <nav>
          {mainTabs.map(renderLink)}
          <span className="nav-section">Under the hood</span>
          {renderLink(graphTab)}
        </nav>
      </aside>
      <main>
        <div className="mast">
          <span>My closet</span>
          <span>
            {loading
              ? "Loading…"
              : `${pieces.length} ${pieces.length === 1 ? "piece" : "pieces"}`}
          </span>
        </div>
        {error && <p role="alert">{error}</p>}
        {path === "/closet" ? (
          <ClosetPage {...{ pieces, reload, loading }} />
        ) : path === "/try" ? (
          <FittingRoomPage reload={reload} navigate={navigate} />
        ) : path === "/add" ? (
          <AddGarmentPage reload={reload} navigate={navigate} />
        ) : path === "/insights" ? (
          <InsightsPage />
        ) : path === "/graph" ? (
          <Suspense fallback={<p>Loading graph…</p>}>
            <GraphExplorerPage />
          </Suspense>
        ) : (
          <RecommendPage pieces={pieces} navigate={navigate} />
        )}
      </main>
    </>
  );
}
