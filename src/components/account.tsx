import { Input } from "@/components/ui/input";
import { useState } from "react";
import type { State } from "@/lib/contracts";
import { Button } from "./ui/button";

export function Account({
  state,
  refresh,
  oauthFailed,
}: {
  state: State;
  refresh: () => Promise<State>;
  oauthFailed: boolean;
}) {
  const [register, setRegister] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState(
      oauthFailed
        ? "Google sign-in could not be completed. Try your original sign-in method."
        : "",
    );
  async function submit(path: string, data: object, success = "") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.message ?? "Please try again.");
      if (path.endsWith("/social") && result.url) {
        window.location.assign(result.url);
        return;
      }
      await refresh();
      setMessage(success);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="content-page account-page">
      <h1>{state.account ? "Account settings" : "Your account"}</h1>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {state.account ? (
        <>
          <p className="subtitle">{state.account.email}</p>
          {!state.account.emailVerified && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                submit(
                  "/api/auth/send-verification-email",
                  { email: state.account?.email },
                  "Check your email to verify your address.",
                )
              }
            >
              Send verification email
            </Button>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const values = new FormData(e.currentTarget);
              void submit(
                "/api/account",
                {
                  action: "settings",
                  name: values.get("name"),
                  publish: values.has("publish"),
                },
                "Settings saved.",
              );
            }}
          >
            <label>
              Display name
              <Input
                name="name"
                defaultValue={state.name}
                required
                minLength={2}
                maxLength={32}
              />
            </label>
            <label className="check">
              <Input
                type="checkbox"
                name="publish"
                defaultChecked={state.account.publishName}
              />
              Show my display name on leaderboards
            </label>
            <p>
              Your generated player alias appears publicly until you choose to
              share your display name.
            </p>
            <Button disabled={busy}>Save settings</Button>
          </form>
          <div className="account-actions">
            <a href="/api/account" download>
              Export my data
            </a>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                submit(
                  "/api/account",
                  { action: "revoke" },
                  "Other devices signed out.",
                )
              }
            >
              Sign out other devices
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => submit("/api/auth/sign-out", {})}
            >
              Sign out
            </Button>
          </div>
          <details>
            <summary>Delete account</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit("/api/account", {
                  action: "delete",
                  confirmation: new FormData(e.currentTarget).get(
                    "confirmation",
                  ),
                });
              }}
            >
              <p>
                Deletion permanently removes your account, games, scores, and
                sessions. Sign in within the last five minutes to continue.
              </p>
              <label>
                Type DELETE to confirm
                <Input
                  name="confirmation"
                  required
                  pattern="DELETE"
                  autoComplete="off"
                />
              </label>
              <Button variant="outline" disabled={busy}>
                Permanently delete account
              </Button>
            </form>
          </details>
        </>
      ) : (
        <>
          <p className="subtitle">
            Keep your progress across devices. Guest play is always available.
          </p>
          <div className="tabs">
            {["Sign in", "Register"].map((label, i) => (
              <button
                key={label}
                aria-pressed={register === Boolean(i)}
                onClick={() => {
                  setRegister(Boolean(i));
                  setError("");
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const values = new FormData(e.currentTarget);
              void submit(
                "/api/auth/" + (register ? "sign-up" : "sign-in") + "/email",
                {
                  email: values.get("email"),
                  password: values.get("password"),
                },
                register
                  ? "Check your email to verify your address, then sign in."
                  : "",
              );
            }}
          >
            <label>
              Email
              <Input
                type="email"
                name="email"
                autoComplete="email"
                required
                maxLength={254}
              />
            </label>
            <label>
              Password
              <Input
                type="password"
                name="password"
                autoComplete={register ? "new-password" : "current-password"}
                minLength={register ? 12 : 1}
                maxLength={128}
                required
              />
            </label>
            {register && <small>Use at least 12 characters.</small>}
            <Button disabled={busy}>
              {busy
                ? "Connecting…"
                : register
                  ? "Create account"
                  : "Continue with email"}
            </Button>
            {state.googleEnabled && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => submit("/api/auth/sign-in/social", {})}
              >
                Continue with Google
              </Button>
            )}
          </form>
          <details>
            <summary>Recover password or resend verification</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const email = new FormData(e.currentTarget).get("email");
                const button = (e.nativeEvent as SubmitEvent)
                  .submitter as HTMLButtonElement;
                void submit(
                  "/api/auth/" + button.value,
                  { email },
                  "If your account is eligible, check your email for the link.",
                );
              }}
            >
              <label>
                Account email
                <Input
                  type="email"
                  name="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                />
              </label>
              <button disabled={busy} value="request-password-reset">
                Send password reset
              </button>
              <button disabled={busy} value="send-verification-email">
                Resend verification
              </button>
            </form>
          </details>
          <details>
            <summary>How guest progress transfers</summary>
            <p>
              Signing in adds this browser’s games to your account. When both
              have played an edition, the first finished result counts. If both
              are unfinished, the earlier start keeps its original clock.
              Overlapping games remain in your data export.
            </p>
          </details>
        </>
      )}
    </section>
  );
}
