import { AlertTriangle } from 'lucide-react';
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

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full min-h-[380px] flex-col items-center justify-center bg-slate-100 p-6 text-center">
          <AlertTriangle className="h-8 w-8 text-amber-600" aria-hidden="true" />
          <p className="mt-2 text-sm font-semibold text-slate-900">
            Interactive map could not be initialized
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-600">{this.state.message}</p>
        </div>
      );
    }
    return this.props.children;
  }
}
