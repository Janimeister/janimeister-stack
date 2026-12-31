import { t, locale } from "./i18n";
import { readPreference, savePreference } from "./preferences";
import { appName } from "../shared/app";
import {
  type ReactNode,
  StrictMode,
  lazy,
  Suspense,
  useEffect,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Navigate,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { Moon, Sun, Monitor } from "lucide-react";
import { Information } from "./information";
import { accountQuery } from "./api";
import { returnPage } from "./return";
import type { TrainingPage } from "./training";
import { keepPlace } from "./lost-focus";

import { Recovery } from "./recovery";
import { ConfirmEmail } from "./email-change";
import { Toast } from "./feedback";
import { Login } from "./login";

import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";

const Dashboard = lazy(() =>
  import("./dashboard").then((m) => ({ default: m.Dashboard })),
);
const TrainingPages = lazy(() =>
  import("./training").then((m) => ({ default: m.TrainingPages })),
);
const OfflineWorkout = lazy(() =>
  import("./workout-form").then((m) => ({ default: m.OfflineWorkout })),
);
const Challenge = lazy(() =>
  import("./security").then((m) => ({ default: m.Challenge })),
);

function Shell() {
  const [theme, setTheme] = useState(() => {
    const saved = readPreference("theme");
    return saved === "light" || saved === "dark" ? saved : "system";
  });
  const [warning, setWarning] = useState({ id: 0, message: "" });
  function warn(message: string) {
    setWarning(({ id }) => ({ id: id + 1, message }));
  }
  useEffect(() => {
    const preference = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (preference.matches ? "dark" : "light") : theme;
    };
    apply();
    preference.addEventListener("change", apply);
    return () => preference.removeEventListener("change", apply);
  }, [theme]);
  return (
    <>
      <header>
        <button
          className="primary skip"
          onClick={() => {
            const main = document.querySelector("main");
            if (!main) return;
            main.tabIndex = -1;
            main.focus();
          }}
        >
          {t("Skip to content")}
        </button>
        <Link to="/" className="brand">
          <img alt="" src="/mark.svg" width="32" height="32" /> {appName}
        </Link>
        <div className="flex items-center gap-2">
          <button
            className="icon"
            lang={locale === "fi" ? "en" : "fi"}
            aria-label={locale === "fi" ? "EN · English" : "FI · Suomi"}
            onClick={() => {
              if (savePreference("language", locale === "fi" ? "en" : "fi")) {
                location.reload();
              } else {
                warn(t("Could not save language."));
              }
            }}
          >
            {locale === "fi" ? "EN" : "FI"}
          </button>
          <div className="icon theme-picker">
            {theme === "light" ? (
              <Sun />
            ) : theme === "dark" ? (
              <Moon />
            ) : (
              <Monitor />
            )}
            <select
              aria-label={t("Theme")}
              value={theme}
              onChange={(event) => {
                const value = event.target.value;
                setTheme(value);
                if (savePreference("theme", value)) {
                  setWarning({ id: 0, message: "" });
                } else {
                  warn(t("Theme changed but could not be saved."));
                }
              }}
            >
              <option value="system">{t("System")}</option>
              <option value="light">{t("Light")}</option>
              <option value="dark">{t("Dark")}</option>
            </select>
          </div>
        </div>
        <p id="page-name" className="sr-only" tabIndex={-1} />
      </header>
      {warning.message && (
        <Toast key={warning.id} role="alert">
          {warning.message}
        </Toast>
      )}
      <Suspense
        fallback={
          <main className="notice" role="status">
            {t("Loading account…")}
          </main>
        }
      >
        <Outlet />
      </Suspense>
      <footer>
        <Link to="/privacy">{t("Privacy")}</Link>
        <Link to="/terms">{t("Terms")}</Link>
      </footer>
    </>
  );
}

function Screen({
  mode,
}: {
  mode:
    | "login"
    | "register"
    | TrainingPage
    | "profile"
    | "sessions"
    | "account"
    | "training"
    | "security"
    | "admin";
}) {
  const me = useQuery(accountQuery);
  if (
    (mode === "workouts" || mode === "new") &&
    !navigator.onLine &&
    !me.data &&
    (me.isPaused || me.isLoadingError)
  )
    return <OfflineWorkout />;
  if (me.isPending)
    return (
      <main className="notice" role="status">
        {t("Loading account…")}
      </main>
    );
  // Only when nothing has loaded yet. If a later check fails, the page stays,
  // because it can hold typed text or recovery codes that are shown once.
  if (me.isLoadingError)
    return (
      <main className="notice">
        <h1>{t("Account unavailable")}</h1>
        <p>{t("Check your connection or server configuration.")}</p>
        <button className="primary" onClick={() => me.refetch()}>
          {t("Retry")}
        </button>
      </main>
    );
  if (mode !== "login" && mode !== "register") {
    if (!me.data) return <Navigate to="/login" replace />;
    if (mode === "admin" && !me.data.admin)
      return <Navigate to="/dashboard" replace />;
    if (
      mode === "workouts" ||
      mode === "new" ||
      mode === "edit" ||
      mode === "insights"
    )
      return <TrainingPages key={me.data.id} account={me.data} page={mode} />;
    return <Dashboard key={me.data.id} account={me.data} page={mode} />;
  }
  return me.data ? (
    <Navigate to={returnPage()} replace />
  ) : (
    <Login key={mode} register={mode === "register"} />
  );
}

/**
 * A link inside the app doesn't load a new document, so the browser leaves
 * focus where it was and a screen reader says nothing. This moves focus to a
 * hidden name just before the page. It stays in place while the page loads.
 */
function usePageTitle(label: Parameters<typeof t>[0]) {
  useEffect(() => {
    const title = `${t(label)} · ${appName}`;
    // The document starts with only the app's name, until its first page is set.
    const moved = document.title !== appName && document.title !== title;
    document.title = title;
    const name = document.getElementById("page-name");
    if (!moved || !name) return;
    name.textContent = t(label);
    name.focus();
  }, [label]);
}

function titled(label: Parameters<typeof t>[0], page: ReactNode) {
  return function TitledPage() {
    usePageTitle(label);
    return page;
  };
}

const root = createRootRoute({
  component: Shell,
  notFoundComponent: titled(
    "Page not found",
    <main className="notice">
      <h1>{t("Page not found")}</h1>
      <Link to="/">{t("Return home")}</Link>
    </main>,
  ),
});
const routeTree = root.addChildren([
  createRoute({
    getParentRoute: () => root,
    path: "/terms",
    component: titled("Terms", <Information page="terms" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/privacy",
    component: titled("Privacy", <Information page="privacy" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/admin",
    component: titled("Administration", <Screen mode="admin" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/settings/security",
    component: titled("Security", <Screen mode="security" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/challenge",
    component: titled("Verify sign-in", <Challenge />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/settings/training",
    component: titled("Workout data", <Screen mode="training" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/settings/account",
    component: titled("Account", <Screen mode="account" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/forgot-password",
    component: titled("Reset password", <Recovery reset={false} />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/reset-password",
    component: titled("Choose a password", <Recovery reset />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/confirm-email",
    component: titled("Change email address", <ConfirmEmail />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/",
    component: titled("Sign in", <Screen mode="login" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/login",
    component: titled("Sign in", <Screen mode="login" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/register",
    component: titled("Create account", <Screen mode="register" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/dashboard",
    component: titled("Workouts", <Screen mode="workouts" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/workouts/new",
    component: titled("Log a workout", <Screen mode="new" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/workouts/$id",
    component: titled("Edit workout", <Screen mode="edit" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/insights",
    component: titled("Insights", <Screen mode="insights" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/settings/profile",
    component: titled("Profile", <Screen mode="profile" />),
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/settings/sessions",
    component: titled("Sessions", <Screen mode="sessions" />),
  }),
]);
// Also shown when a page was open during a deployment and its files are gone.
// Reloading is left to the user, so a lasting error cannot cause a reload loop.
function PageError() {
  usePageTitle("This page could not be shown");
  return (
    <main className="notice">
      <h1>{t("This page could not be shown")}</h1>
      <p role="alert">
        {t("The application may have been updated. Reload to try again.")}
      </p>
      <button className="primary" onClick={() => location.reload()}>
        {t("Reload page")}
      </button>
    </main>
  );
}
const router = createRouter({ routeTree, defaultErrorComponent: PageError });
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
const client = new QueryClient();
const page = document.getElementById("root")!;
keepPlace(page);
createRoot(page).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js").catch(() => {
    // The online app also works when the browser blocks storage.
  });
}
