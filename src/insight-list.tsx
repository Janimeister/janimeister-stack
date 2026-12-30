import {
  Award,
  CalendarDays,
  Clock,
  Flame,
  HeartPulse,
  Minus,
  TrendingUp,
  Zap,
} from "lucide-react";
import type { ReactNode } from "react";
import type { Insight, InsightKind } from "../shared/training";
import { locale, t } from "./i18n";
import { fill, valueText, weekdayText } from "./training-format";

const icons = {
  tired: HeartPulse,
  jump: Zap,
  record: Award,
  plateau: Minus,
  overdue: Clock,
  progress: TrendingUp,
  streak: Flame,
  rhythm: CalendarDays,
};

function text(insight: Insight): [title: string, detail: string] {
  switch (insight.kind) {
    case "tired":
      return [
        t("Take it easier?"),
        t(
          "Your last three workouts all felt hard. An easier one now can help you recover.",
        ),
      ];
    case "jump":
      return [
        t("A big week"),
        fill(
          "You have done {percent}% more sets this week than you usually do. Leave room for rest.",
          insight,
        ),
      ];
    case "record":
      return [
        fill("New best: {exercise}", insight),
        fill(
          insight.unit === "kg"
            ? "{value}, up from {previous}. This is your estimated one-rep max."
            : "{value}, up from {previous}.",
          {
            value: valueText(insight.value, insight.unit),
            previous: valueText(insight.previous, insight.unit),
          },
        ),
      ];
    case "plateau":
      return [
        fill("Levelled off: {exercise}", insight),
        fill(
          "No new best in {weeks} weeks. A small change can help, such as a little more weight, one more rep or an easier week.",
          insight,
        ),
      ];
    case "overdue":
      return [
        fill("It has been a while: {exercise}", insight),
        fill(
          "You last did this {days} days ago, which is longer than usual for you.",
          insight,
        ),
      ];
    case "progress":
      return [
        fill("Going up: {exercise}", insight),
        fill("About {percent}% in {weeks} weeks.", insight),
      ];
    case "streak":
      return [
        fill("{count} weeks in a row", { count: insight.weeks }),
        t("You have trained every week. Keep it going."),
      ];
    case "rhythm":
      return [
        t("Your usual days"),
        fill("Most weeks you train on these days: {days}.", {
          days: new Intl.ListFormat(locale).format(
            insight.days.map(weekdayText),
          ),
        }),
      ];
  }
}

export function InsightList({
  insights,
  action,
}: {
  insights: Insight[];
  action?: (kind: InsightKind, title: string) => ReactNode;
}) {
  if (!insights.length) return null;
  return (
    <ul className="insights">
      {insights.map((insight) => {
        const Icon = icons[insight.kind];
        const [title, detail] = text(insight);
        return (
          <li className="card" key={title}>
            <Icon aria-hidden />
            <div className="min-w-0">
              <h2>{title}</h2>
              <p>{detail}</p>
              {action?.(insight.kind, title)}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
