"use client";

/** The last resort, when even the page frame failed. It cannot use the site's styles, so it brings its own. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en-AU">
      <body style={{ margin: 0, background: "#0f5c47 repeating-linear-gradient(90deg, transparent 0 23px, rgb(223 233 168 / .2) 23px 24px)", minHeight: "100vh", color: "#000", font: "18px/1.5 Arial, sans-serif" }}>
        <title>Something broke on our side</title>
        <main style={{ boxSizing: "border-box", width: "calc(100% - 32px)", maxWidth: 640, margin: "12vh auto", padding: "40px 32px", background: "#fff", borderRadius: 4, boxShadow: "1px 2px 3px rgb(0 0 0 / .3), 5px 7px 12px rgb(0 0 0 / .22)" }}>
          <h1 style={{ margin: 0, fontSize: 40, lineHeight: 1.05 }}>Something broke on our side</h1>
          <p>It was not anything you did. Trying again often works.</p>
          <button type="button" onClick={retry} style={{ padding: "14px 24px", border: "2px solid #000", borderRadius: 8, background: "#ffc800", font: "bold 18px Arial, sans-serif", cursor: "pointer" }}>Try again</button>
        </main>
      </body>
    </html>
  );
}
