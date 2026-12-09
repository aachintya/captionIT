// The landing page's sticky navbar: logo (back to top), links to the three sections, and the
// shared upload action. On phones the links fold into a small menu that closes after a tap.
import { useEffect, useState, type MouseEvent } from "react";

export const SECTIONS = [
  { id: "demo", label: "Demo" },
  { id: "voice-edits", label: "Voice edits" },
  { id: "how-it-works", label: "How it works" },
] as const;

interface LandingNavProps {
  onUpload: () => void;
  uploading: boolean;
}

export function LandingNav({ onUpload, uploading }: LandingNavProps) {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const active = useActiveSection();

  // The border shows once the page has scrolled under the bar.
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // The menu closes on Escape or a tap outside it.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    const onClick = (e: globalThis.MouseEvent) => {
      if (!(e.target as Element).closest(".l-nav")) setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
    };
  }, [menuOpen]);

  function goTo(e: MouseEvent, id: string) {
    e.preventDefault();
    setMenuOpen(false);
    // scroll-margin-top on each section keeps its heading clear of the bar.
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", `#${id}`);
  }

  function goTop(e: MouseEvent) {
    e.preventDefault();
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
    history.replaceState(null, "", location.pathname);
  }

  return (
    <header className={`l-nav${scrolled ? " scrolled" : ""}${menuOpen ? " open" : ""}`}>
      <nav className="l-nav-inner" aria-label="Main">
        <a className="l-logo" href="/" onClick={goTop}>
          caption<b>IT</b>
        </a>

        <ul className="l-links" id="l-links">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} onClick={(e) => goTo(e, s.id)} aria-current={active === s.id ? "true" : undefined}>
                {s.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="l-nav-end">
          <button className="btn small primary" onClick={onUpload} disabled={uploading}>
            Upload a reel
          </button>
          <button
            className="l-menu-btn"
            aria-expanded={menuOpen}
            aria-controls="l-links"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span />
            <span />
          </button>
        </div>
      </nav>
    </header>
  );
}

/**
 * The section being read, for marking its link: the last one whose top has passed a line a
 * third of the way down the screen, or the last section once the page can't scroll further.
 */
function useActiveSection(): string | undefined {
  const [active, setActive] = useState<string>();

  useEffect(() => {
    function update() {
      const line = window.innerHeight / 3;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      let current: string | undefined;
      for (const s of SECTIONS) {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= line) current = s.id;
      }
      if (atBottom) current = SECTIONS[SECTIONS.length - 1].id;
      // At the very top nothing is marked: the hero is the page itself.
      setActive(window.scrollY < 8 ? undefined : current);
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return active;
}
