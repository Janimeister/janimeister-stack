import { useMutation } from "@tanstack/react-query";
import { Copy as CopyIcon } from "lucide-react";
import { Button } from "./button";
import { t } from "./i18n";

export function Copy({ text, children }: { text: string; children: string }) {
  const copy = useMutation({
    mutationFn: async () => navigator.clipboard.writeText(text),
    // Copying needs no connection.
    networkMode: "always",
    // Copied text can be secret, so keep it only while it is on screen.
    gcTime: 0,
  });
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        className="secondary"
        disabled={copy.isPending}
        onClick={() => copy.mutate()}
      >
        <CopyIcon aria-hidden="true" size={18} />
        {children}
      </Button>
      {copy.isSuccess && <span role="status">{t("Copied")}</span>}
      {copy.isError && (
        <span role="alert">
          {t("Could not copy. Select the text and copy it yourself.")}
        </span>
      )}
    </div>
  );
}
