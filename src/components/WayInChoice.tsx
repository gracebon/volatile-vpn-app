import { countryName } from "../lib/format";
import { DIRECT, type Relay, type WayIn } from "../lib/wayIn";
import { Explained } from "./Explained";
import { Icon } from "./Icon";

const place = (e: WayIn) => (e.city ? `${e.city}, ${countryName(e.country_code)}` : countryName(e.country_code));

/**
 * A Dedicated IP's way in: through a shared server (the best one, or one
 * picked) or directly. A change only reaches the device with its new setup,
 * so until then it says so.
 */
export function WayInChoice({ relay, choice, via, pending, label, onChange }: {
  relay: Relay | undefined;
  /** "direct", a shared server's id, or unset: the best shared server. */
  choice: string | undefined;
  /** The shared server the setup uses now, or null for direct. */
  via: WayIn | null;
  /** Changed since the device last took its setup. */
  pending: boolean;
  /** The control's name for screen readers. */
  label: string;
  onChange: (choice: string | undefined) => void;
}) {
  const shared = choice !== DIRECT;
  const entries = relay?.entries ?? [];
  return (
    <Explained topic="wayIn">
      {(info) => (
        <div className="device-filter">
          <span className="device-filter-label">
            <Icon name="lock" size={16} /> Way in
            {info}
          </span>
          <div className="segmented" role="radiogroup" aria-label={label}>
            <button type="button" role="radio" aria-checked={shared} disabled={entries.length === 0}
              onClick={() => onChange(undefined)}>
              Shared server
            </button>
            <button type="button" role="radio" aria-checked={!shared} onClick={() => onChange(DIRECT)}>
              Direct
            </button>
          </div>
          {shared && entries.length > 1 && (
            <select
              className="input guide-pick-select"
              aria-label="Shared server to come in through"
              value={via && choice ? via.id : ""}
              onChange={(e) => onChange(e.target.value || undefined)}
            >
              <option value="">Best: {entries[0].city ?? countryName(entries[0].country_code)}</option>
              {entries.map((e) => <option key={e.id} value={e.id}>{place(e)}</option>)}
            </select>
          )}
          {shared && entries.length === 1 && via && <span>Through {place(via)}</span>}
          {shared && entries.length === 0 && (
            <span className="device-filter-note">No shared server is available right now, so this setup connects directly.</span>
          )}
          {pending && <span className="device-filter-note">Takes effect once you set it up again</span>}
        </div>
      )}
    </Explained>
  );
}

export { place as wayInPlace };
