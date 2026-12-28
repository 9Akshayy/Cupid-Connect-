import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'Unexpected error' };
  }

  componentDidCatch(error) {
    console.error('[CupidConnect ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F6F2FF] p-6">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-xl border border-purple-100">
            <h2 className="text-lg font-extrabold text-[#1E1646]">Something went wrong</h2>
            <p className="mt-2 text-xs text-slate-500">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="btn-primary mt-5 w-full rounded-2xl py-3"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
