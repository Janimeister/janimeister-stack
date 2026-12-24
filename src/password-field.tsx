import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { t } from "./i18n";

/** A password that can be shown, so that typos in a new one are noticed. */
export function PasswordField({
  label,
  ...input
}: { label: string } & Omit<ComponentProps<"input">, "type">) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <label>
        {label}
        <input
          {...input}
          type={show ? "text" : "password"}
          required
          minLength={12}
          maxLength={128}
        />
      </label>
      <button
        type="button"
        className="eye"
        aria-label={show ? t("Hide password") : t("Show password")}
        onClick={() => setShow(!show)}
      >
        {show ? <EyeOff /> : <Eye />}
      </button>
    </div>
  );
}
