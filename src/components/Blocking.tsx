import { FILTER_CHOICES } from "../devices";
import type { DnsFilter } from "../lib/wireguard";
import { Explained } from "./Explained";
import { Icon } from "./Icon";

/**
 * What a setup's DNS blocks, and the control that changes it. A change only
 * reaches the device with its new setup, so until then it says so.
 */
export function Blocking({ filter, pending, label, onChange }: {
  filter: DnsFilter | undefined;
  /** Changed since the device last took its setup. */
  pending: boolean;
  /** The control's name for screen readers, like "Blocking on Pixel 8". */
  label: string;
  onChange: (filter: DnsFilter | null) => void;
}) {
  return (
    <Explained topic="blocking">
      {(info) => (
    <div className="device-filter">
      <span className="device-filter-label">
        <Icon name="shield" size={16} /> Blocking
        {info}
      </span>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {FILTER_CHOICES.map((c) => (
          <button
            key={c.label}
            type="button"
            role="radio"
            aria-checked={(filter ?? null) === c.filter}
            aria-label={c.label}
            onClick={() => onChange(c.filter)}
          >
            {c.short}
          </button>
        ))}
      </div>
      {pending && <span className="device-filter-note">Takes effect once you set it up again</span>}
    </div>
      )}
    </Explained>
  );
}
