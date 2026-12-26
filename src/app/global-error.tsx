"use client";

/** The last resort, when even the page frame failed. It cannot use the site's styles, so it brings its own. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en-AU">
      <body style={{ margin: 0, background: "#eff0f1", color: "#000", font: "18px/1.5 Arial, sans-serif" }}>
        <title>Something broke on our side</title>
        <main style={{ maxWidth: 640, margin: "12vh auto", padding: "40px 32px", background: "#fff", border: "3px solid #000", borderRadius: 12, boxShadow: "0 0 0 7px #fff" }}>
          <h1 style={{ margin: 0, fontSize: 40, lineHeight: 1.05 }}>Something broke on our side</h1>
          <p>It was not anything you did. Trying again often works.</p>
          <button type="button" onClick={retry} style={{ padding: "14px 24px", border: "2px solid #000", borderRadius: 8, background: "#ffc800", font: "bold 18px Arial, sans-serif", cursor: "pointer" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
