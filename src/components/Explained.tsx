import { type KeyboardEvent, type ReactNode, useId, useState } from "react";
import { HELP, type HelpTopic } from "../lib/help";
import { Icon } from "./Icon";

/**
 * A small "i" to put beside a label or choice (`info`), and the short
 * explanation it opens (`panel`), with a link to the FAQ answer. Put the panel
 * just below what it explains: it sits in the page's flow, so it never covers
 * anything or runs off a small screen. It works by tap, click and keyboard, and
 * Escape closes it.
 */
export function useExplained(topic: HelpTopic): { info: ReactNode; panel: ReactNode } {
  const [open, setOpen] = useState(false);
  const id = useId();
  const help = HELP[topic];
  const close = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };
  const info = (
    <button
      type="button"
      className="tip-btn"
      aria-expanded={open}
      aria-controls={id}
      aria-label={`About ${help.term}`}
      onClick={() => setOpen(!open)}
      onKeyDown={close}
    >
      <Icon name="info" size={16} />
    </button>
  );
  const panel = open && (
    <div id={id} className="tip-panel" role="note" onKeyDown={close}>
      <p>{help.tip}</p>
      {/* A new tab, so a half-finished form keeps its place. */}
      <a href={`#/faq/${help.faq}`} target="_blank" rel="noopener">
        More in the FAQ
      </a>
    </div>
  );
  return { info, panel };
}

/**
 * The same, for the usual case: the explanation opens right after the element.
 *
 *   <Explained topic="connection">{(info) => <span className="field-label">Connection {info}</span>}</Explained>
 */
export function Explained({ topic, children }: { topic: HelpTopic; children: (info: ReactNode) => ReactNode }) {
  const { info, panel } = useExplained(topic);
  return (
    <>
      {children(info)}
      {panel}
    </>
  );
}
