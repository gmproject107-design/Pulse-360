import React from 'react';
import { ShieldAlert } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected application error' };
  }

  render() {
    if (this.state.hasError) {
      let parsedReason = this.state.message;
      try {
        const j = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
        if (j.error) {
          parsedReason = `${j.error}${j.operationType ? ` (${j.operationType} on ${j.path ?? 'unknown'})` : ''}`;
        }
      } catch {
        // plain error string
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
          <div className="w-full max-w-md rounded-xl border border-rose-200 bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3 text-rose-700">
              <ShieldAlert className="h-6 w-6" />
              <h2 className="text-base font-semibold">Security or Runtime Boundary</h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">{parsedReason}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 min-h-[44px] w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
