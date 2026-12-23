import { useEffect, useState } from "react";
import { Check, CircleAlert, X } from "lucide-react";
import { t } from "./i18n";

export function Toast({
  children,
  role = "status",
}: {
  children: string;
  role?: "status" | "alert";
}) {
  const Icon = role === "alert" ? CircleAlert : Check;
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timeout = setTimeout(() => setVisible(false), 6000);
    return () => clearTimeout(timeout);
  }, []);
  if (!visible) return null;
  return (
    <div className="toast">
      <Icon aria-hidden size={18} />
      <span role={role}>{children}</span>
      <button
        className="icon"
        type="button"
        aria-label={t("Dismiss")}
        onClick={() => setVisible(false)}
      >
        <X size={16} />
      </button>
    </div>
  );
}
