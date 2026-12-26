import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

import { formatUserError } from '../lib/firebase.ts';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: formatUserError(error, 'An unexpected error occurred.'),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('PulseWatch UI ErrorBoundary caught:', error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#07090D] text-[#F8FAFC] flex items-center justify-center p-6">
          <div className="max-w-md w-full ops-panel rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-[#F87171]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="font-display text-lg font-semibold text-white">Something went wrong</h2>
            </div>
            <p className="text-sm text-[#94A3B8] leading-relaxed break-words">{this.state.message}</p>
            <button
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Try again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
