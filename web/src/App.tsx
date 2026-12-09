import { useEffect, useState, type MouseEvent } from "react";
import { Editor } from "./editor/Editor";
import { Landing } from "./landing/Landing";

/**
 * Two screens: the landing page with upload ("/") and the editor ("/p/<project id>").
 * Uses the browser history API directly; a router library would be overkill for two routes.
 */
export function App() {
  const [path, setPath] = useState(location.pathname);

  // Back/forward buttons.
  useEffect(() => {
    const onPopState = () => setPath(location.pathname);
    addEventListener("popstate", onPopState);
    return () => removeEventListener("popstate", onPopState);
  }, []);

  function navigate(to: string) {
    history.pushState(null, "", to);
    setPath(to);
  }

  function goHome(e: MouseEvent) {
    e.preventDefault();
    navigate("/");
  }

  const projectId = path.match(/^\/p\/([a-z0-9]+)/)?.[1];

  if (!projectId) return <Landing onUploaded={(id) => navigate(`/p/${id}`)} />;

  return (
    <div className="app">
      <header className="top">
        <a className="logo" href="/" onClick={goHome}>
          caption<b>IT</b>
        </a>
        <span className="tagline">Hinglish captions that sound like you</span>
      </header>

      <Editor id={projectId} />
    </div>
  );
}
