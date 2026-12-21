import { StrictMode, useEffect, useState } from "react";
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
import { Moon, Sun } from "lucide-react";
import { accountQuery } from "./api";
import { Challenge } from "./security";
import { Recovery } from "./recovery";
import { Login } from "./login";
import { Dashboard } from "./dashboard";
import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";
import "./style.css";

function Shell() {
  const [dark, setDark] = useState(() =>
    localStorage.getItem("theme")
      ? localStorage.getItem("theme") === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  function toggle() {
    localStorage.setItem("theme", dark ? "light" : "dark");
    setDark(!dark);
  }
  return (
    <>
      <header>
        <Link to="/" className="brand">
          <img alt="" src="/mark.svg" width="32" height="32" /> Janimeister
          Stack
        </Link>
        <button
          className="icon"
          aria-label={dark ? "Use light theme" : "Use dark theme"}
          onClick={toggle}
        >
          {dark ? <Sun /> : <Moon />}
        </button>
      </header>
      <Outlet />
    </>
  );
}

function Screen({
  mode,
}: {
  mode:
    | "login"
    | "register"
    | "dashboard"
    | "sessions"
    | "account"
    | "security"
    | "admin";
}) {
  const me = useQuery(accountQuery);
  if (me.isPending)
    return (
      <main className="notice" role="status">
        Loading account…
      </main>
    );
  if (me.isError)
    return (
      <main className="notice">
        <h1>Account unavailable</h1>
        <p>Check your connection or server configuration.</p>
        <button className="primary" onClick={() => me.refetch()}>
          Retry
        </button>
      </main>
    );
  if (
    mode === "dashboard" ||
    mode === "sessions" ||
    mode === "account" ||
    mode === "security" ||
    mode === "admin"
  ) {
    if (!me.data) return <Navigate to="/login" replace />;
    if (mode === "admin" && !me.data.admin)
      return <Navigate to="/dashboard" replace />;
    return <Dashboard key={me.data.id} account={me.data} page={mode} />;
  }
  return me.data ? (
    <Navigate to="/dashboard" replace />
  ) : (
    <Login key={mode} register={mode === "register"} />
  );
}

const root = createRootRoute({
  component: Shell,
  notFoundComponent: () => (
    <main className="notice">
      <h1>Page not found</h1>
      <Link to="/">Return home</Link>
    </main>
  ),
});
const routeTree = root.addChildren([
  createRoute({
    getParentRoute: () => root,
    path: "/admin",
    component: () => <Screen mode="admin" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/settings/security",
    component: () => <Screen mode="security" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/challenge",
    component: Challenge,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/settings/account",
    component: () => <Screen mode="account" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/forgot-password",
    component: () => <Recovery reset={false} />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/reset-password",
    component: () => <Recovery reset />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/",
    component: () => <Screen mode="login" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/login",
    component: () => <Screen mode="login" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/register",
    component: () => <Screen mode="register" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/dashboard",
    component: () => <Screen mode="dashboard" />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: "/settings/sessions",
    component: () => <Screen mode="sessions" />,
  }),
]);
const router = createRouter({ routeTree });
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
const client = new QueryClient();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
