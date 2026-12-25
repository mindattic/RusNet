import { useState, type ReactNode } from "react";
import { Pane } from "../a11y/panes";

/**
 * A header that folds its body away. The kit has no expander control yet, so this one is the app's own; it belongs
 * in @mindattic/electron-react once a second app wants it (M.COMP-T687). A section is a pane F6 stops at.
 */
export function Collapsible({
  title,
  aside,
  level = "section",
  defaultOpen = true,
  main,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  level?: "section" | "group" | "sub";
  defaultOpen?: boolean;
  /** The page's main pane; for a section only. */
  main?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const className = `rn-inv-fold rn-inv-fold--${level}${open ? "" : " is-collapsed"}`;
  const content = (
    <>
      {/* The aside sits beside the button, not in it: it can hold a control of its own. */}
      <div className="rn-inv-fold__row" role="heading" aria-level={level === "section" ? 2 : 3}>
        <button
          type="button"
          className="rn-inv-fold__head"
          aria-expanded={open}
          onClick={() => {
            setOpen((v) => !v);
          }}
        >
          <svg
            aria-hidden="true"
            className="rn-inv-fold__chev"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.5}
          >
            <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="rn-inv-fold__title">{title}</span>
        </button>
        {aside}
      </div>
      {open ? <div className="rn-inv-fold__body">{children}</div> : null}
    </>
  );
  return level === "section" && typeof title === "string" ? (
    <Pane label={title} main={main} className={className}>
      {content}
    </Pane>
  ) : (
    <div className={className}>{content}</div>
  );
}
