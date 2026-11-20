import { Component, ErrorInfo, ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || "Unexpected application error." };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error details remain sanitized in UI; avoid leaking sensitive session data to logs.
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="login-main" role="alert" style={{ minHeight: "100vh" }}>
          <div className="login-card">
            <h2>Control Room Interface Error</h2>
            <p className="muted">An unexpected rendering error occurred. Operational backend state is unaffected.</p>
            <p className="banner banner-error">{this.state.message}</p>
            <div className="row">
              <button type="button" className="btn-primary" onClick={() => this.setState({ hasError: false, message: "" })}>
                Try recovering view
              </button>
              <button type="button" className="btn-secondary" onClick={() => window.location.reload()}>
                Reload application
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
