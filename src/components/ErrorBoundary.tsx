import React from 'react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    };
  }

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          background: 'var(--surface-paper, #f7f6f3)',
          color: 'var(--text-primary, #37352f)',
        }}
      >
        <div
          className="neu-card"
          style={{ maxWidth: 520, width: '100%', display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>界面遇到意外异常，已自动拦截避免白屏</h1>
          <pre
            className="font-mono-tech"
            style={{
              margin: 0,
              padding: 12,
              borderRadius: 4,
              background: 'var(--surface-paper, #f7f6f3)',
              border: '1px solid var(--color-hairline, #e9e7e4)',
              fontSize: 12,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {this.state.errorMessage}
          </pre>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="neu-btn primary"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            >
              尝试恢复当前页面
            </button>
            <button
              type="button"
              className="neu-btn"
              onClick={() => window.location.reload()}
            >
              重新加载界面
            </button>
          </div>
        </div>
      </div>
    );
  }
}
