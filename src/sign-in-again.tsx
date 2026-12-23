import { useMutation } from "@tanstack/react-query";
import { auth } from "./api";
import { t } from "./i18n";
import { rememberPage } from "./return";

/** An error that a new sign-in can solve, with a button that returns here after it. */
export function SignInAgain({ children }: { children: string }) {
  const leave = useMutation({
    mutationFn: async () => {
      if ((await auth.signOut()).error) throw new Error();
      rememberPage(location.pathname);
      location.replace("/login");
    },
  });
  return (
    <div className="grid gap-3">
      <p role="alert">{children}</p>
      <button
        type="button"
        className="secondary"
        disabled={leave.isPending}
        onClick={() => leave.mutate()}
      >
        {t("Sign in again")}
      </button>
      {leave.isError && <p role="alert">{t("Sign out failed. Try again.")}</p>}
    </div>
  );
}
