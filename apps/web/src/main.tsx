import React from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import { ReviewerField, useApi } from "./components";
import { AgentPage } from "./pages/Agent";
import { DesignerPage } from "./pages/Designer";
import { ExecutionPage } from "./pages/Execution";
import { LocatorsPage } from "./pages/Locators";
import { AiPage, ApiTestingPage, DataPage, SettingsPage } from "./pages/Misc";
import { OverviewPage } from "./pages/Overview";
import { RecorderPage } from "./pages/Recorder";
import { ReportsPage } from "./pages/Reports";
import { RepositoryPage } from "./pages/Repository";

const NAV = [
  { path: "overview", label: "Overview", group: "Studio" },
  { path: "designer", label: "Feature-to-test designer", group: "Create" },
  { path: "recorder", label: "Record and replay", group: "Create" },
  { path: "agent", label: "Agentic exploration", group: "Create" },
  { path: "repository", label: "Test repository", group: "Run" },
  { path: "execution", label: "Execution center", group: "Run" },
  { path: "api-testing", label: "API testing", group: "Run" },
  { path: "data", label: "Test data & database", group: "Run" },
  { path: "locators", label: "Locator intelligence", group: "Analyse" },
  { path: "reports", label: "Reports & history", group: "Analyse" },
  { path: "ai", label: "AI providers", group: "Configure" },
  { path: "settings", label: "Settings", group: "Configure" }
];

function useRoute(): string[] {
  const read = () => (window.location.hash.replace(/^#\/?/, "") || "overview").split("/");
  const [route, setRoute] = React.useState(read);
  React.useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

function App() {
  const [page, arg] = useRoute();
  const providers = useApi<{ selected: string }>("/ai/providers", [page]);
  const mainRef = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    mainRef.current?.focus();
  }, [page]);

  let content: React.ReactNode;
  switch (page) {
    case "designer":
      content = <DesignerPage />;
      break;
    case "recorder":
      content = <RecorderPage />;
      break;
    case "agent":
      content = <AgentPage />;
      break;
    case "repository":
      content = <RepositoryPage specId={arg} key={arg ?? "list"} />;
      break;
    case "execution":
      content = <ExecutionPage runId={arg} key={arg ?? "home"} />;
      break;
    case "api-testing":
      content = <ApiTestingPage />;
      break;
    case "data":
      content = <DataPage />;
      break;
    case "locators":
      content = <LocatorsPage />;
      break;
    case "reports":
      content = <ReportsPage />;
      break;
    case "ai":
      content = <AiPage />;
      break;
    case "settings":
      content = <SettingsPage />;
      break;
    default:
      content = <OverviewPage />;
  }

  const groups = [...new Set(NAV.map((n) => n.group))];
  const provider = providers.data?.selected;
  return (
    <div className="studio">
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>
        Skip to content
      </a>
      <aside className="sidebar">
        <div className="logo">
          <span className="logo-mark" aria-hidden="true">◆</span>
          <div>
            <strong>Automation Studio</strong>
            <span>local-first · AI-assisted E2E</span>
          </div>
        </div>
        <nav aria-label="Studio sections">
          {groups.map((g) => (
            <div key={g} className="nav-group">
              <span className="nav-group-label">{g}</span>
              {NAV.filter((n) => n.group === g).map((n) => (
                <a key={n.path} href={`#/${n.path}`} className={page === n.path || (!page && n.path === "overview") ? "active" : ""} aria-current={page === n.path ? "page" : undefined}>
                  {n.label}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <p className="sidebar-foot">
          Demo target: <a href="/shop/" target="_blank" rel="noreferrer">local Demo Shop</a>
        </p>
      </aside>
      <div className="main-wrap">
        <header className="topbar">
          <span className={`ai-pill ai-${provider ?? "unknown"}`} title="Active AI provider">
            AI: {provider === "mock" ? "Mock (deterministic, offline)" : provider === "local" ? "Local LLM" : provider === "hosted" ? "Hosted LLM — external" : "…"}
          </span>
          <ReviewerField />
        </header>
        <main id="main" ref={mainRef} tabIndex={-1}>
          {content}
        </main>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
