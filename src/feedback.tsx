import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { t } from "./i18n";

export function Toast({ children }: { children: string }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timeout = setTimeout(() => setVisible(false), 6000);
    return () => clearTimeout(timeout);
  }, []);
  if (!visible) return null;
  return (
    <div className="toast">
      <Check aria-hidden size={18} />
      <span role="status">{children}</span>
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
