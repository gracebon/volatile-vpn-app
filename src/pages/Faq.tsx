import { Fragment, useEffect } from "react";
import { Icon } from "../components/Icon";
import { OPEN_CHAT } from "../components/SupportChat";
import { faqGroups } from "../lib/help";
import { useApp } from "../services";
import { PublicHeader, SiteFooter } from "./Legal";

/** An answer: its lines as paragraphs, with "- " lines as a list. */
export function FaqAnswer({ text }: { text: string }) {
  const blocks: (string | string[])[] = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("- ")) {
      const last = blocks[blocks.length - 1];
      if (Array.isArray(last)) last.push(line.slice(2));
      else blocks.push([line.slice(2)]);
    } else blocks.push(line);
  }
  return (
    <>
      {blocks.map((b, i) =>
        Array.isArray(b) ? (
          <ul key={i} className="faq-list">
            {b.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ) : (
          <Fragment key={i}>
            <p>{b}</p>
          </Fragment>
        ),
      )}
    </>
  );
}

/** Every question, by topic, for anyone, signed in or not. #/faq/<id> opens that answer and goes to it. */
export function FaqPage({ open }: { open: string | null }) {
  const { prices } = useApp();
  const devices = prices.data ? Math.max(...prices.data.plans.map((p) => p.maxDevices ?? 0)) : null;
  const groups = faqGroups(devices);

  useEffect(() => {
    if (open) document.getElementById(`faq-${open}`)?.scrollIntoView({ block: "start" });
  }, [open]);

  return (
    <div className="legal-page">
      <PublicHeader />
      <main className="container narrow faq-page">
        <h1 className="faq-page-title">Frequently asked questions</h1>
        <p className="muted">Plain answers about the VPN, its options, payments and your privacy.</p>
        {groups.map((group) => (
          <section key={group.title} className="faq-group">
            <h2 className="faq-group-title">{group.title}</h2>
            <div className="faq">
              {group.items.map((item) => (
                <details key={item.id} id={`faq-${item.id}`} className="faq-item" open={item.id === open}>
                  <summary>
                    {item.q}
                    <Icon name="chevronDown" size={18} className="faq-chevron" />
                  </summary>
                  <FaqAnswer text={item.a} />
                </details>
              ))}
            </div>
          </section>
        ))}
        <p className="faq-more">
          Still have a question?{" "}
          <button type="button" className="link-button" onClick={() => window.dispatchEvent(new Event(OPEN_CHAT))}>
            Chat with us
          </button>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
