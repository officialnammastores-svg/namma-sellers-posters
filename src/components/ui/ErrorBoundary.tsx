import { AlertTriangle } from 'lucide-react';
import React from 'react';
import { Button } from './Button';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(_error: Error, _info: React.ErrorInfo): void {
    // Error is rendered in fallback UI; never leak stack traces or secrets to external endpoints.
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#FAF8F3] px-4 py-12">
          <div className="w-full max-w-md rounded-xl border border-[#F0CACA] bg-white p-8 text-center shadow-sm">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#FDF0F0] text-[#991B1B]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h1 className="mt-4 text-base font-semibold text-[#17211C]">
              Something went wrong
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-[#5B6862]">{this.state.message}</p>
            <div className="mt-6 flex items-center justify-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.location.assign('/login');
                }}
              >
                Return to Sign In
              </Button>
              <Button size="sm" onClick={() => window.location.reload()}>
                Reload Page
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
