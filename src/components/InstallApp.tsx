import { applyUpdate, install, usePwa } from "../lib/pwa";
import { Icon } from "./Icon";
import { Card } from "./ui";

/** A quiet bar when a newer version is ready: it loads only when the person chooses. */
export function UpdateNotice() {
  const { updateReady } = usePwa();
  if (!updateReady) return null;
  return (
    <div className="update-notice" role="status">
      <span>A new version of Volatile VPN is ready.</span>
      <button type="button" className="btn btn-primary btn-sm" onClick={applyUpdate}>
        Reload
      </button>
    </div>
  );
}

/** How to put Volatile VPN on this device's home screen or desktop, in the way this browser supports. */
export function InstallCard() {
  const { way } = usePwa();
  if (way === "installed") return null;
  return (
    <Card
      title="Install the app"
      description="Add Volatile VPN to your home screen or desktop. It opens in its own window, like any app, and starts even when you're offline."
    >
      {way === "prompt" && (
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={() => void install()}>
            <Icon name="plus" size={18} /> Install Volatile VPN
          </button>
        </div>
      )}
      {way === "share-menu" && (
        <p className="muted">
          In Safari, tap the Share button, then <strong>Add to Home Screen</strong>.
        </p>
      )}
      {way === "browser-menu" && (
        <p className="muted">
          Open your browser's menu and choose <strong>Install</strong> or <strong>Add to Home screen</strong>.
        </p>
      )}
    </Card>
  );
}
