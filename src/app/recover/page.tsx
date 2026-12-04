"use client";
import { Input } from "@/components/ui/input";
import Link from "next/link";
import { useEffect, useState } from "react";

export default function Recovery() {
  const [link, setLink] = useState<{ mode: string; token: string }>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    const mode = params.has("verify") ? "verify" : "reset";
    const token = params.get(mode);
    if (token) {
      queueMicrotask(() => setLink({ mode, token }));
      history.replaceState(null, "", location.pathname);
    }
  }, []);
  return (
    <main className="content-page account-page">
      <h1>{link?.mode === "verify" ? "Verify email" : "Account recovery"}</h1>
      {message && <p role="status">{message}</p>}
      {link && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const newPassword = new FormData(e.currentTarget).get("password");
            setBusy(true);
            try {
              const verify = link.mode === "verify";
              const res = await fetch(
                "/api/auth/" + (verify ? "verify-email" : "reset-password"),
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ token: link.token, newPassword }),
                },
              );
              if (!res.ok)
                throw new Error(
                  "This link could not be used. Request a new email and try again.",
                );
              setLink(undefined);
              setMessage(
                verify
                  ? "Email verified. You can sign in now."
                  : "Password changed. Sign in again on each device.",
              );
            } catch (e) {
              setMessage((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {link.mode === "reset" && (
            <label>
              New password
              <Input
                type="password"
                autoComplete="new-password"
                name="password"
                minLength={12}
                maxLength={128}
                required
              />
            </label>
          )}
          <button disabled={busy}>
            {link.mode === "verify"
              ? "Confirm email address"
              : "Change password"}
          </button>
        </form>
      )}
      {!link && !message && (
        <p>
          Open the link in your Cast Call email, or request another from your
          account.
        </p>
      )}
      <Link href="/?account=1">Return to account</Link>
    </main>
  );
}
