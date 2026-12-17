import { Component, type ReactNode } from 'react';

/** A failed lazy route must not remove navigation or the calling host. */
export default class RouteLoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="blink-guard" role="alert">
      <h1>This page could not load</h1>
      <p>Check your connection and reload Blink to try again.</p>
      <button type="button" onClick={() => window.location.reload()}>Reload Blink</button>
    </main>;
  }
}
