import { Component, type ComponentType, lazy, type ReactNode, Suspense } from "react";
import { EmptyState, Spinner } from "./ui";

// The dashboard's pages download the first time they're opened, not with the site, so the
// landing page, the FAQ and sign-in start sooner. Once the service worker is installed it keeps
// them all, so they open at once and offline.

/** A page's code that couldn't be downloaded: offline, or replaced by a newer version of the site. */
class PageLoadError extends Error {}

/** A page component that downloads on first use. It keeps the page's own props type. */
export function lazyPage<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return lazy(() =>
    load().then(
      // lazy() takes a component of any props; the cast below gives back the page's own.
      (module) => ({ default: module[name] as ComponentType<any> }),
      (error: unknown) => {
        throw new PageLoadError(String(error));
      },
    ),
  ) as unknown as M[K];
}

/** Shows a page once its code is here, a spinner until then, and a way out if it can't come. */
export function PageLoader({ page, children }: { page: string; children: ReactNode }) {
  return (
    <LoadFailure page={page}>
      <Suspense
        fallback={
          <div className="page-loading">
            <Spinner label="Loading" />
          </div>
        }
      >
        {children}
      </Suspense>
    </LoadFailure>
  );
}

/**
 * Catches only a page that failed to download; any other error goes on up as before. Nothing
 * reloads on its own: the visitor chooses to, as with updates. Opening another page clears it.
 */
class LoadFailure extends Component<{ page: string; children: ReactNode }, { caught: boolean; error: unknown }> {
  state = { caught: false, error: undefined as unknown };

  static getDerivedStateFromError(error: unknown) {
    return { caught: true, error };
  }

  componentDidUpdate(previous: { page: string }) {
    if (this.state.caught && previous.page !== this.props.page) this.setState({ caught: false, error: undefined });
  }

  render() {
    if (!this.state.caught) return this.props.children;
    if (!(this.state.error instanceof PageLoadError)) throw this.state.error;
    return (
      <EmptyState
        icon="refresh"
        title="This page didn't load"
        action={
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Reload
          </button>
        }
      >
        Check your connection, then reload. If we've just updated the site, reloading also brings the new version.
      </EmptyState>
    );
  }
}
