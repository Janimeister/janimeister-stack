/**
 * Browsers drop focus when the focused control is removed, such as the button
 * of a session that was just signed out. Someone using a keyboard would start
 * again from the top, so this moves focus to the heading before that control.
 */
export function keepPlace(root: HTMLElement) {
  let control: Element | null = null;
  let heading: HTMLElement | undefined;
  root.addEventListener("focusin", (event) => {
    control = event.target as Element;
    // The last heading that comes before the control in the page.
    heading = [...root.querySelectorAll<HTMLElement>("h1, h2, h3")].findLast(
      (h) =>
        h.compareDocumentPosition(control!) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });
  // Forget a control that the person left. A removed one also loses focus, but
  // is gone by the time this runs, and switching windows keeps it active.
  root.addEventListener("focusout", () =>
    queueMicrotask(() => {
      if (control?.isConnected && document.activeElement !== control)
        control = null;
    }),
  );
  new MutationObserver(() => {
    if (!control || control.isConnected) return;
    const loading = control.matches('main[role="status"]');
    control = null;
    // Skip to content can land on the temporary account status before
    // there is a heading. Follow it only while it still had focus.
    if (loading && document.activeElement === document.body) {
      const main = root.querySelector("main");
      if (main) {
        main.tabIndex = -1;
        main.focus({ preventScroll: true });
      }
      return;
    }
    // Another page moves focus by itself. There this heading is gone too, so
    // this does nothing.
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
  }).observe(root, { childList: true, subtree: true });
}
