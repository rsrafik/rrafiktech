import { useEffect } from "react";
import type { CSSProperties } from "react";
import { useRouteError } from "react-router";
import { bio } from "../data/projects";

/**
 * What a visitor sees if the galaxy cannot load or throws: a blocked or failed
 * download, a stale tab after a new deploy, a bug. It stands in for React Router's
 * built-in "Unexpected Application Error!" screen.
 *
 * Everything here is styled inline with system fonts on purpose. The galaxy's own
 * stylesheet and typefaces arrive with the galaxy, and may be the very thing that
 * failed, so this page cannot lean on them.
 */

const INK = "#e8eef7";
const INK_DIM = "#93a1b5";
const LINK = "#9cc3ff";

const page: CSSProperties = {
  position: "fixed",
  inset: 0,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 18,
  padding: 32,
  overflowY: "auto",
  textAlign: "center",
  background: "#000",
  color: INK,
  fontFamily: '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
  fontSize: 16,
  lineHeight: 1.5,
};

const heading: CSSProperties = {
  margin: 0,
  fontSize: 28,
  fontWeight: 500,
  letterSpacing: "0.16em",
  textTransform: "uppercase",
};

const button: CSSProperties = {
  padding: "10px 22px",
  border: "1px solid rgba(160, 190, 230, 0.45)",
  borderRadius: 4,
  background: "transparent",
  color: INK,
  font: "inherit",
  letterSpacing: "0.08em",
  cursor: "pointer",
};

const links: CSSProperties = {
  display: "flex",
  gap: 24,
  margin: 0,
  padding: 0,
  listStyle: "none",
};

export function ErrorPage() {
  const error = useRouteError();

  useEffect(() => {
    console.error("The site could not load", error);
  }, [error]);

  return (
    <main style={page}>
      <h1 style={heading}>{bio.name}</h1>
      <p style={{ margin: 0, color: INK_DIM }}>{bio.role}</p>
      <p style={{ margin: 0, maxWidth: 440 }}>
        Something went wrong while loading this site. Reloading usually fixes it.
      </p>
      <button type="button" style={button} onClick={() => window.location.reload()}>
        Reload
      </button>
      <ul style={links}>
        {bio.links.map((link) => (
          <li key={link.href}>
            <a href={link.href} target="_blank" rel="noreferrer" style={{ color: LINK }}>
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
