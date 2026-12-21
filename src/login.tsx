import { useState, type SubmitEventHandler } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Eye, EyeOff, MapPin, Terminal } from "lucide-react";
import { auth, providersQuery } from "./api";
import { profile } from "../shared/contracts";

export function Login({ register }: { register: boolean }) {
  const providers = useQuery(providersQuery);
  const [error, setError] = useState(
    new URLSearchParams(location.search).has("error")
      ? "Sign-in failed. Try again with the original provider."
      : "",
  );
  const [notice, setNotice] = useState(
    new URLSearchParams(location.search).has("verified")
      ? "Email verified. You can now sign in."
      : "",
  );
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const options = providers.data;
  async function social(provider: "google" | "github") {
    setBusy(true);
    try {
      const result = await auth.signIn.social({
        provider,
        callbackURL: "/dashboard",
        errorCallbackURL: "/login?error=oauth",
      });
      if (result.error) throw new Error();
    } catch {
      setError("Could not start sign-in. Please try again.");
      setBusy(false);
    }
  }
  const submit: SubmitEventHandler<HTMLFormElement> = async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = {
      email: String(form.get("email")),
      password: String(form.get("password")),
    };
    const input = profile.safeParse({ name: form.get("name") });
    if (register && !input.success) {
      setError("Please enter a display name.");
      return;
    }
    setBusy(true);
    try {
      const result = register
        ? await auth.signUp.email({ ...credentials, name: input.data!.name })
        : await auth.signIn.email(credentials);
      if (
        result.error?.code === "EMAIL_NOT_VERIFIED" ||
        (register && options?.email && !result.error)
      ) {
        setNotice(
          "Check your inbox for a verification link before signing in.",
        );
        setError("");
        setBusy(false);
        return;
      }
      if (result.error) throw new Error();
      if (
        result.data &&
        "twoFactorRedirect" in result.data &&
        result.data.twoFactorRedirect
      ) {
        location.replace("/challenge");
        return;
      }
      location.replace("/dashboard");
    } catch {
      setError(
        register
          ? "Could not create this account. Try another email."
          : "Check your email and password and try again.",
      );
      setBusy(false);
    }
  };
  return (
    <main className="entrance">
      <div className="landscape" aria-hidden="true">
        <div className="caption">
          <MapPin size={16} /> Kilpisjärvi, Finland
        </div>
      </div>
      <section className="login">
        {providers.isPending ? (
          <p role="status">Loading sign-in…</p>
        ) : !options ||
          !(
            options.github ||
            options.google ||
            options.email ||
            options.local
          ) ? (
          <>
            <h1>Sign-in unavailable</h1>
            <p>Ask the site owner to configure a sign-in provider.</p>
            <button className="primary" onClick={() => providers.refetch()}>
              Retry
            </button>
          </>
        ) : (
          <>
            <h1>
              {register
                ? "Create account"
                : options.local || options.email
                  ? "Welcome back"
                  : "Sign in"}
            </h1>
            <p>
              {register
                ? "Set up your personal workspace."
                : options.local || options.email
                  ? "Sign in to your workspace."
                  : "Choose a provider to sign in or create an account."}
            </p>
            {!register && typeof PublicKeyCredential !== "undefined" && (
              <button
                className="secondary mt-5 w-full"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const result = await auth.signIn.passkey();
                    if (result.error) throw new Error();
                    location.replace("/dashboard");
                  } catch {
                    setError("Passkey sign-in was cancelled or failed.");
                    setBusy(false);
                  }
                }}
              >
                Sign in with a passkey
              </button>
            )}
            {(options.github || options.google) && (
              <div className="grid gap-3 mt-7">
                {options.github && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => social("github")}
                  >
                    Continue with GitHub
                  </button>
                )}
                {options.google && (
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => social("google")}
                  >
                    Continue with Google
                  </button>
                )}
              </div>
            )}
            {(options.local || options.email) && (
              <>
                <form onSubmit={submit} className="grid gap-5 mt-7">
                  {register && (
                    <label>
                      Display name
                      <input
                        name="name"
                        required
                        maxLength={64}
                        autoComplete="name"
                        placeholder="Your name"
                      />
                    </label>
                  )}
                  <label>
                    Email address
                    <input
                      name="email"
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="you@example.com"
                    />
                  </label>
                  <div className="relative">
                    <label>
                      Password
                      <input
                        name="password"
                        type={show ? "text" : "password"}
                        required
                        minLength={12}
                        maxLength={128}
                        autoComplete={
                          register ? "new-password" : "current-password"
                        }
                        placeholder={
                          register
                            ? "At least 12 characters"
                            : "Enter your password"
                        }
                      />
                    </label>
                    <button
                      type="button"
                      className="eye"
                      aria-label={show ? "Hide password" : "Show password"}
                      onClick={() => setShow(!show)}
                    >
                      {show ? <EyeOff /> : <Eye />}
                    </button>
                  </div>
                  <button disabled={busy} className="primary mt-1">
                    {busy
                      ? "Please wait…"
                      : register
                        ? "Create account"
                        : "Sign in"}{" "}
                    <ArrowRight />
                  </button>
                </form>
                <p className="text-center text-sm mt-6">
                  {register ? "Already have an account?" : "New here?"}{" "}
                  <Link to={register ? "/login" : "/register"}>
                    {register ? "Sign in" : "Create account"}
                  </Link>
                </p>
                {options.email && !register && (
                  <p className="text-center text-sm mt-4">
                    <Link to="/forgot-password">Forgot password?</Link>
                  </p>
                )}
                {options.local && !options.email && (
                  <small className="local">
                    <Terminal size={15} />
                    Local development only
                  </small>
                )}
              </>
            )}
            {notice && (
              <p role="status" className="mt-4">
                {notice}
              </p>
            )}
            {error && <p role="alert">{error}</p>}
          </>
        )}
      </section>
    </main>
  );
}
