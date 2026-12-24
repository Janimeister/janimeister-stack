import type { ComponentProps } from "react";

/**
 * A button that can be unavailable for a while. Browsers take focus away from
 * an element with the real `disabled`, so someone using a keyboard would lose
 * their place each time. Enter in a field clicks the form's button, so an
 * unavailable one stops that too.
 */
export function Button({
  disabled,
  onClick,
  ...rest
}: ComponentProps<"button">) {
  return (
    <button
      {...rest}
      aria-disabled={disabled}
      onClick={(event) => {
        if (disabled) event.preventDefault();
        else onClick?.(event);
      }}
    />
  );
}
