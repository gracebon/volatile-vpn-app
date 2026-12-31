// Kill switch and split tunnelling for one device: its platform's steps, in the
// app its connection uses. The settings are the device's own; this only says
// where they are and what they do.
import { useId } from "react";
import { PLATFORM_INFO } from "../devices";
import { deviceGuide, GUIDE_INTRO, GUIDE_TITLE, type GuideConnection, SPLIT_LEAD, SPLIT_WARNING } from "../lib/deviceGuides";
import { PLATFORMS, type Platform } from "../lib/wallet";
import { Icon } from "./Icon";
import { CopyButton } from "./ui";

export function DeviceGuide({
  platform,
  connection,
  titled = false,
  splitOpen = true,
  onPlatform,
}: {
  platform: Platform;
  connection: GuideConnection;
  /** With its own heading, as on the ready screen; on a device card, the link that opens it names it. */
  titled?: boolean;
  /** Split tunnelling starts folded on the ready screen, to keep it short. */
  splitOpen?: boolean;
  /** Where a setup doesn't say which device it's on (a Dedicated IP), the customer picks it here. */
  onPlatform?: (platform: Platform) => void;
}) {
  const id = useId();
  const pickId = useId();
  const guide = deviceGuide(platform, connection);
  const kill = guide.killSwitch;
  return (
    <section className="guide" {...(titled ? { "aria-labelledby": id } : { "aria-label": GUIDE_TITLE })}>
      <div>
        {titled && (
          <h3 className="guide-title" id={id}>
            {GUIDE_TITLE}
          </h3>
        )}
        <p className="guide-intro">{GUIDE_INTRO}</p>
      </div>

      {onPlatform && (
        <div className="guide-pick">
          <label className="guide-pick-label" htmlFor={pickId}>
            Steps for
          </label>
          <select
            id={pickId}
            className="input guide-pick-select"
            value={platform}
            onChange={(e) => onPlatform(e.target.value as Platform)}
          >
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {PLATFORM_INFO[p].label}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="guide-part">
        <h4 className="guide-part-title">
          <Icon name="lock" size={18} /> Kill switch
        </h4>
        <p className="guide-lead">{kill.lead}</p>
        {kill.steps.length > 0 && (
          <ol className="setup-steps guide-steps">
            {kill.steps.map((s) => <li key={s}>{s}</li>)}
          </ol>
        )}
        {kill.code && <Code text={kill.code} />}
        {kill.notes.map((n) => (
          <p key={n} className="guide-note">
            <Icon name="info" size={16} /> {n}
          </p>
        ))}
      </div>

      <details className="guide-fold" open={splitOpen}>
        <summary className="guide-summary">
          <span className="guide-part-title">
            <Icon name="split" size={18} /> Split tunnelling
          </span>
          <Icon name="chevronDown" size={18} className="guide-chevron" />
        </summary>
        <div className="guide-fold-body">
          <p className="guide-lead">{SPLIT_LEAD}</p>
          <p className="guide-warning">
            <Icon name="alert" size={16} /> {SPLIT_WARNING}
          </p>
          <dl className="guide-list">
            {guide.split.map((s) => (
              <div key={s.title}>
                <dt>{s.title}</dt>
                <dd>
                  {s.text}
                  {s.code && <Code text={s.code} />}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </details>

      <p className="guide-note">
        <Icon name="refresh" size={16} /> {guide.again}
      </p>
    </section>
  );
}

/** Lines to add to a setup file: they scroll sideways rather than wrap, and copy in one tap. */
function Code({ text }: { text: string }) {
  return (
    <div className="guide-code">
      <pre tabIndex={0}>{text}</pre>
      <CopyButton text={text} label={text.includes("\n") ? "Copy lines" : "Copy line"} />
    </div>
  );
}
