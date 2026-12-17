"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
export function ResetPassword({ open }: { open: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const form = new FormData(e.currentTarget);
    if (form.get("password") !== form.get("confirm")) {
      setError("The two passwords don’t match.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: form.get("code"),
          email: form.get("email"),
          password: form.get("password"),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setEmail(data.email);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to reset the password.");
    } finally {
      setBusy(false);
    }
  }
  if (email)
    return (
      <div className="login-form">
        <span className="eyebrow">ORGANISER ACCESS</span>
        <h1>Password changed.</h1>
        <p className="muted">
          You’re signed in. From now on, sign in with <strong>{email}</strong> and
          your new password. Keep both somewhere safe.
        </p>
        <Link className="button wide" href="/dashboard">
          Open the dashboard <ArrowRight size={18} />
        </Link>
      </div>
    );
  return (
    <form onSubmit={submit} className="login-form">
      <span className="eyebrow">ORGANISER ACCESS</span>
      <h1>Forgot your password?</h1>
      {open ? (
        <p className="muted">
          Enter the one-time recovery code from your web developer, then choose
          the owner account’s email and a new password.
        </p>
      ) : (
        <p className="notice">
          Password recovery isn’t open right now. Ask your web developer for a
          recovery code.
        </p>
      )}
      <label className="field">
        Recovery code
        <input name="code" autoComplete="off" spellCheck={false} required disabled={!open} />
      </label>
      <label className="field">
        Owner email
        <input name="email" type="email" autoComplete="username" maxLength={200} required disabled={!open} />
        <small>You’ll sign in with this email from now on.</small>
      </label>
      <label className="field">
        New password
        <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={256} required disabled={!open} />
        <small>At least 12 characters.</small>
      </label>
      <label className="field">
        Repeat new password
        <input name="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={256} required disabled={!open} />
      </label>
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <button className="button wide" disabled={busy || !open}>
        {busy ? "Saving…" : "Set new password"}
        <ArrowRight size={18} />
      </button>
      <small className="muted">
        <Link href="/login">Back to sign in</Link>
      </small>
    </form>
  );
}
