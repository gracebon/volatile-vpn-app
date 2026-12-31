import { type FormEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ApiError, type ChatMessage } from "../lib/api";
import { base64url } from "../lib/bytes";
import { accessToken, useApp } from "../services";
import { Icon } from "./Icon";

// A guest's chat is theirs by a key made here and kept in this browser; only
// its SHA-256 reaches the server. A signed-in customer's chat is their account's.
const KEY = "vvpn.chat";

// On phones the app's top bar holds the chat button, so nothing floats over the
// page or the tab bar. The bar marks the spot with <ChatSlot />; anywhere else
// (the public pages, tablets, computers) the button floats in the corner.
const PHONE = "(max-width: 767px)";
let slot: HTMLElement | null = null;
const slotWatchers = new Set<() => void>();

function placeSlot(el: HTMLElement | null) {
  slot = el;
  slotWatchers.forEach((tell) => tell());
}

function watchSlot(tell: () => void) {
  slotWatchers.add(tell);
  return () => {
    slotWatchers.delete(tell);
  };
}

function watchPhone(tell: () => void) {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", tell);
  return () => query.removeEventListener("change", tell);
}

export function ChatSlot() {
  return <span className="chat-slot" ref={placeSlot} />;
}
const OPEN_POLL_MS = 4_000;
const CLOSED_POLL_MS = 60_000;

function storedKey(): string | null {
  try {
    const key = localStorage.getItem(KEY);
    return key && /^[A-Za-z0-9_-]{43}$/.test(key) ? key : null;
  } catch {
    return null;
  }
}

function newKey(): string {
  const key = base64url(crypto.getRandomValues(new Uint8Array(32)));
  try {
    localStorage.setItem(KEY, key);
  } catch {
    // Not kept: this chat lasts as long as the page.
  }
  return key;
}

/** Anywhere in the app: window.dispatchEvent(new Event(OPEN_CHAT)) opens the chat. */
export const OPEN_CHAT = "vvpn:open-chat";

/** The support chat: a button in the corner that opens a conversation with us. */
export function SupportChat({ path }: { path: string }) {
  const { api, auth, session } = useApp();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(storedKey);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<"open" | "closed" | null>(null);
  const [unread, setUnread] = useState(0);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = useRef(0);
  const end = useRef<HTMLDivElement>(null);
  const userId = session?.user.id ?? null;
  // Nothing to fetch for a visitor who has never written.
  const active = !!key || !!userId;

  // A different account (or signing out) means a different conversation.
  useEffect(() => {
    last.current = 0;
    setMessages([]);
    setStatus(null);
    setUnread(0);
  }, [userId]);

  const token = useCallback(async () => (session ? accessToken(auth) : null), [auth, session]);

  const poll = useCallback(
    async (read: boolean) => {
      try {
        const state = await api.supportMessages(await token(), key, last.current, read);
        if (state.messages.length) {
          last.current = state.messages[state.messages.length - 1].id;
          setMessages((m) => [...m, ...state.messages.filter((x) => !m.some((y) => y.id === x.id))]);
        }
        setStatus(state.status);
        setUnread(read ? 0 : state.unread);
      } catch (e) {
        // The key's chat now belongs to an account other than this one: start afresh.
        if (e instanceof ApiError && e.code === "chat_key_used") {
          last.current = 0;
          setMessages([]);
          setKey(newKey());
        }
      }
    },
    [api, key, token],
  );

  useEffect(() => {
    if (!active) return;
    void poll(open);
    const timer = setInterval(() => void poll(open), open ? OPEN_POLL_MS : CLOSED_POLL_MS);
    return () => clearInterval(timer);
  }, [active, open, poll]);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_CHAT, onOpen);
    return () => window.removeEventListener(OPEN_CHAT, onOpen);
  }, []);

  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: "end" });
  }, [open, messages.length]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      const chatKey = key ?? (userId ? null : newKey());
      if (chatKey !== key) setKey(chatKey);
      const message = await api.supportSend(await token(), chatKey, body);
      setMessages((m) => [...m, message]);
      last.current = Math.max(last.current, message.id);
      setStatus("open");
      setDraft("");
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 429
          ? "You've sent a lot of messages. Please wait a few minutes."
          : "Your message wasn't sent. Check your connection and try again.",
      );
    } finally {
      setSending(false);
    }
  }

  const where = path.startsWith("/app/checkout") ? " chat-checkout" : path.startsWith("/app") ? " chat-in-app" : "";
  const inBar = useSyncExternalStore(watchSlot, () => slot);
  const phone = useSyncExternalStore(watchPhone, () => window.matchMedia(PHONE).matches);
  const bar = phone ? inBar : null;

  const launcher = bar ? (
    <button type="button" className="icon-btn chat-bar-btn" onClick={() => setOpen(true)} aria-label="Chat with us">
      <Icon name="chat" size={18} />
      {unread > 0 && <span className="chat-launcher-count">{unread}</span>}
    </button>
  ) : (
    <button type="button" className={`chat-launcher${where}`} onClick={() => setOpen(true)} aria-label="Chat with us">
      <Icon name="chat" size={22} />
      <span className="chat-launcher-label">Chat with us</span>
      {unread > 0 && <span className="chat-launcher-count">{unread}</span>}
    </button>
  );

  return (
    <>
      {!open && (bar ? createPortal(launcher, bar) : launcher)}
      {open && (
        <section className={`chat-panel${where}`} role="dialog" aria-label="Chat with us">
          <header className="chat-head">
            <div>
              <h2 className="chat-title">Chat with us</h2>
              <p className="chat-subtitle">We reply here as soon as we can.</p>
            </div>
            <button type="button" className="icon-btn" aria-label="Close chat" onClick={() => setOpen(false)}>
              <Icon name="x" size={18} />
            </button>
          </header>
          <div className="chat-body">
            {messages.length === 0 && (
              <div className="chat-empty">
                <p>Ask us anything about plans, setting up your devices or your order.</p>
                {!userId && <p className="muted small">You're not signed in, so this chat is kept in this browser.</p>}
              </div>
            )}
            <div className="thread-messages chat-messages">
              {messages.map((m) => (
                <div key={m.id} className={m.author === "customer" ? "bubble bubble-mine" : "bubble"}>
                  <p>{m.body}</p>
                  <span className="bubble-meta">
                    {m.author === "staff" ? "Volatile VPN, " : ""}
                    {new Date(m.created_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>
              ))}
              <div ref={end} />
            </div>
            {status === "closed" && <p className="muted small chat-note">This chat was closed. Write to open it again.</p>}
          </div>
          {error && <p className="chat-error" role="alert">{error}</p>}
          <form className="composer chat-composer" onSubmit={send}>
            <textarea
              className="input"
              rows={1}
              maxLength={2000}
              placeholder="Write a message"
              aria-label="Message"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button type="submit" className="btn btn-primary" disabled={sending || !draft.trim()} aria-label="Send">
              <Icon name="send" size={18} />
            </button>
          </form>
        </section>
      )}
    </>
  );
}
