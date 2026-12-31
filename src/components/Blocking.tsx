import { DEFAULT_FILTER, filterLabel } from "../devices";
import type { DnsFilter } from "../lib/wireguard";
import { Icon } from "./Icon";

/**
 * What a setup's DNS blocks, and the switch that changes it. A change only
 * reaches the device with its new setup, so until then it says what will be.
 */
export function Blocking({ filter, pending, onChange }: {
  filter: DnsFilter | undefined;
  /** Changed since the device last took its setup. */
  pending: boolean;
  onChange: (filter: DnsFilter | null) => void;
}) {
  const name = filter ? filterLabel(filter) : "Shield";
  const state = filter ? (pending ? "will be on" : "is on") : pending ? "will be off" : "is off";
  return (
    <p className="device-meta">
      <Icon name="shield" size={16} />
      {`${name} ${state}${pending ? " once you set it up again" : ""}`}
      <button type="button" className="link-btn" onClick={() => onChange(filter ? null : DEFAULT_FILTER)}>
        {filter ? "Turn off" : "Turn on"}
      </button>
    </p>
  );
}
