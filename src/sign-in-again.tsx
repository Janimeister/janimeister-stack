import { Button } from "./button";
import { useMutation } from "@tanstack/react-query";
import { auth, failureText, RequestError } from "./api";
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
      <Button
        type="button"
        className="secondary"
        disabled={leave.isPending}
        onClick={() => leave.mutate()}
      >
        {t("Sign in again")}
      </Button>
      {leave.isError && <p role="alert">{t("Sign out failed. Try again.")}</p>}
    </div>
  );
}

/** Offers a new sign-in only if that is what the Worker asked for. */
export function ChangeError({
  error,
  children,
}: {
  error: Error;
  children: string;
}) {
  if (
    error instanceof RequestError &&
    (error.status >= 500 || error.status === 429 || error.leaked)
  )
    return <p role="alert">{failureText(error, children)}</p>;

  return error instanceof RequestError && error.signIn ? (
    <SignInAgain>
      {t("For security, sign in again before this change.")}
    </SignInAgain>
  ) : (
    <p role="alert">{children}</p>
  );
}
