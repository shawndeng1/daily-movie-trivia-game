"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="content-page">
      <h1>The game could not load</h1>
      <p>Your recorded answers are saved.</p>
      <button onClick={reset}>Try again</button>
    </main>
  );
}
