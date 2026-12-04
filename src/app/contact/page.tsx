"use client";
import { Input } from "@/components/ui/input";
import Link from "next/link";
import { useState } from "react";
export default function Contact() {
  const [message, setMessage] = useState("");
  const [reviews, setReviews] = useState<
    { day: string; round: number; status: string; resolution: string | null }[]
  >([]);
  return (
    <main className="content-page account-page">
      <Link href="/">Back to Cast Call</Link>
      <h1>Contact and answer reviews</h1>
      {process.env.NEXT_PUBLIC_CONTACT_EMAIL && (
        <p>
          <a href={"mailto:" + process.env.NEXT_PUBLIC_CONTACT_EMAIL}>
            Email the Cast Call team
          </a>{" "}
          for feedback or privacy requests.
        </p>
      )}
      <p>
        Use the browser or account that played the round. Include the performer
        and credited role. An editor can correct the catalog for future games.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          try {
            const res = await fetch("/api/review", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                day: f.get("day"),
                round: Number(f.get("round")),
                note: f.get("note"),
                appeal: f.has("appeal"),
              }),
            });
            setMessage(
              res.ok ? "Review request recorded." : (await res.json()).message,
            );
          } catch {
            setMessage("Request failed. Try again.");
          }
        }}
      >
        <label>
          Edition date in UTC
          <Input type="date" name="day" required />
        </label>
        <label>
          Round
          <Input type="number" name="round" min="1" max="7" required />
        </label>
        <label>
          Reason for review
          <textarea name="note" minLength={3} maxLength={300} required />
        </label>
        <label>
          <Input type="checkbox" name="appeal" /> Appeal a resolved decision
        </label>
        <button>Send review request</button>
        <p role="status">{message}</p>
      </form>
      <button
        onClick={async () => {
          try {
            const res = await fetch("/api/review", { cache: "no-store" });
            if (!res.ok)
              throw new Error("Use the account or browser that played.");
            const data = await res.json();
            setReviews(data);
            setMessage(
              data.length
                ? "Your reviews are listed below."
                : "No reviews on this account or browser.",
            );
          } catch (e) {
            setMessage((e as Error).message);
          }
        }}
      >
        Check my reviews
      </button>
      <ul>
        {reviews.map((r) => (
          <li key={r.day + r.round}>
            {r.day}, round {r.round} · {r.status} {r.resolution}
          </li>
        ))}
      </ul>
    </main>
  );
}
