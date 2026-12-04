import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class MapErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Map component failed to render.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('MapErrorBoundary caught error:', error, info.componentStack);
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full min-h-[380px] flex-col items-center justify-center bg-hc-bg p-6 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-300">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-hc-text">
            Interactive map could not be initialized
          </p>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-hc-muted">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-hc-accent px-3.5 py-2 text-xs font-semibold text-hc-accent-ink transition hover:bg-hc-accent-hover"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Reload Map
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
