import Link from "next/link";
export default function NotFound() {
  return (
    <main className="content-page">
      <h1>Page not found</h1>
      <Link href="/">Return to today’s challenge</Link>
    </main>
  );
}
