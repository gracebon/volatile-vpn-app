// The little Markdown the legal texts use, as React elements: "#" and "##"
// headings, paragraphs, "-" and "1." lists, **bold**, `code` and [links](#/terms).
// Built from text nodes only, never HTML, so a text can't inject markup.
import type { ReactNode } from "react";

/** Links may go to a page of the app, a website or an email address; anything else stays text. */
const SAFE_HREF = /^(#\/|https:\/\/|mailto:)/;

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`/g;
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}.${m.index}`;
    if (m[1] !== undefined) out.push(<strong key={k}>{m[1]}</strong>);
    else if (m[4] !== undefined) out.push(<code key={k}>{m[4]}</code>);
    else if (SAFE_HREF.test(m[3])) out.push(<a key={k} href={m[3]}>{m[2]}</a>);
    else out.push(m[2]);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Block =
  | { kind: "h1" | "h2" | "p"; text: string }
  | { kind: "ul" | "ol"; items: string[] };

function blocks(markdown: string): Block[] {
  const out: Block[] = [];
  for (const chunk of markdown.replace(/\r\n/g, "\n").split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    if (lines[0].startsWith("## ")) out.push({ kind: "h2", text: lines.join(" ").slice(3) });
    else if (lines[0].startsWith("# ")) out.push({ kind: "h1", text: lines.join(" ").slice(2) });
    else if (lines.every((l) => l.startsWith("- "))) out.push({ kind: "ul", items: lines.map((l) => l.slice(2)) });
    else if (lines.every((l) => /^\d+\. /.test(l))) out.push({ kind: "ol", items: lines.map((l) => l.replace(/^\d+\. /, "")) });
    else out.push({ kind: "p", text: lines.join(" ") });
  }
  return out;
}

export function Markdown({ text }: { text: string }) {
  return (
    <>
      {blocks(text).map((b, i) => {
        const key = String(i);
        switch (b.kind) {
          case "h1":
            return <h1 key={key}>{inline(b.text, key)}</h1>;
          case "h2":
            return <h2 key={key}>{inline(b.text, key)}</h2>;
          case "p":
            return <p key={key}>{inline(b.text, key)}</p>;
          case "ul":
            return <ul key={key}>{b.items.map((item, j) => <li key={j}>{inline(item, `${key}.${j}`)}</li>)}</ul>;
          case "ol":
            return <ol key={key}>{b.items.map((item, j) => <li key={j}>{inline(item, `${key}.${j}`)}</li>)}</ol>;
        }
      })}
    </>
  );
}
