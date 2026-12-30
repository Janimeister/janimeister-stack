import { Link } from "@tanstack/react-router";
import { ChartLine, Dumbbell, Settings } from "lucide-react";
import { t } from "./i18n";
import "./training.css";

const pages = [
  { id: "workouts", to: "/dashboard", icon: Dumbbell, label: "Workouts" },
  { id: "insights", to: "/insights", icon: ChartLine, label: "Insights" },
  {
    id: "settings",
    to: "/settings/profile",
    icon: Settings,
    label: "Settings",
  },
] as const;

export function MainNav({
  current,
}: {
  current: (typeof pages)[number]["id"];
}) {
  return (
    <nav className="tabs" aria-label={t("Main")}>
      {pages.map(({ id, to, icon: Icon, label }) => (
        <Link key={id} to={to} className={id === current ? "active" : ""}>
          <Icon aria-hidden />
          {t(label)}
        </Link>
      ))}
    </nav>
  );
}
