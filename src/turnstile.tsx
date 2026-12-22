import { useEffect, useRef, useState } from "react";
import { locale, t } from "./i18n";

type Widget = {
  render: (node: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Widget;
  }
}
let loading: Promise<Widget> | undefined;
function loadWidget() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  return (loading ??= new Promise<Widget>((resolve, reject) => {
    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    const fail = () => {
      script.remove();
      loading = undefined;
      reject(new Error("Challenge unavailable"));
    };
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : fail();
    script.onerror = fail;
    document.head.appendChild(script);
  }));
}

export function useChallenge(
  sitekey: string | undefined,
  action: "signup" | "signin" | "recovery",
) {
  const node = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [token, setToken] = useState("");
  const [failed, setFailed] = useState(false);
  function reset() {
    setToken("");
    setFailed(false);
    setAttempt((n) => n + 1);
  }
  useEffect(() => {
    if (!sitekey || !node.current) return;
    let cancelled = false;
    let id: string | undefined;
    function fail() {
      if (!cancelled) {
        setToken("");
        setFailed(true);
      }
    }
    loadWidget()
      .then((widget) => {
        if (cancelled || !node.current) return;
        id = widget.render(node.current, {
          sitekey,
          action,
          language: locale,
          size: "flexible",
          callback: (value: string) => {
            if (!cancelled) {
              setFailed(false);
              setToken(value);
            }
          },
          "expired-callback": () => {
            if (!cancelled) setToken("");
          },
          "error-callback": fail,
          "response-field": false,
        });
      })
      .catch(fail);
    return () => {
      cancelled = true;
      if (id) window.turnstile?.remove(id);
    };
  }, [sitekey, action, attempt]);
  return {
    reset,
    pending: Boolean(sitekey && !token),
    request: sitekey ? { headers: { "x-captcha-response": token } } : {},
    widget: sitekey && (
      <>
        <div ref={node} />
        {failed && (
          <div role="alert">
            {t("Verification failed. Please try again.")}{" "}
            <button type="button" className="secondary" onClick={reset}>
              {t("Retry")}
            </button>
          </div>
        )}
      </>
    ),
  };
}
