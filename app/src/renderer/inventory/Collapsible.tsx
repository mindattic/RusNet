import { useState, type ReactNode } from "react";

/**
 * A header that folds its body away. The kit has no expander control yet, so this one is the app's own; it belongs
 * in @mindattic/electron-react once a second app wants it.
 */
export function Collapsible({
  title,
  aside,
  level = "section",
  defaultOpen = true,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  level?: "section" | "group" | "sub";
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`rn-inv-fold rn-inv-fold--${level}${open ? "" : " is-collapsed"}`}>
      <button
        type="button"
        className="rn-inv-fold__head"
        aria-expanded={open}
        onClick={() => {
          setOpen((v) => !v);
        }}
      >
        <svg className="rn-inv-fold__chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="rn-inv-fold__title">{title}</span>
        {aside}
      </button>
      {open ? <div className="rn-inv-fold__body">{children}</div> : null}
    </div>
  );
}
