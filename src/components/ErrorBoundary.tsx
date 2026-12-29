import { Component, type ErrorInfo, type ReactNode } from 'react';
import { resetLocalDatabase } from '../db/db';

declare const __APP_VERSION__: string | undefined;

interface ErrorBoundaryProps {
  fallbackTitle?: string;
  fullScreen?: boolean;
  onReset?: () => void;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
  componentStack: string;
  resetting: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, componentStack: '', resetting: false };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack);
    if (this.props.fullScreen) {
      (window as { __pbMarkMounted?: () => void }).__pbMarkMounted?.();
    }
    if (info.componentStack) {
      this.setState({ componentStack: info.componentStack });
    }
  }

  private handleReset = () => {
    this.setState({ error: null, componentStack: '', resetting: false });
    this.props.onReset?.();
  };

  private handleRecover = () => {
    const fn = (window as { __pbRecoverAndReload?: (manual?: boolean) => void }).__pbRecoverAndReload;
    if (typeof fn === 'function') {
      fn(true);
    } else {
      window.location.reload();
    }
  };

  private handleResetDb = async () => {
    if (this.state.resetting) return;
    if (!window.confirm('仅清除本机异常的离线数据库并重新加载，云端已同步数据不受影响（若本机有未同步本地批注请先取消）。确定继续？')) {
      return;
    }
    this.setState({ resetting: true });
    try {
      await resetLocalDatabase();
    } catch {
      /* proceed to reload even if delete throws */
    }
    this.handleRecover();
  };

  render() {
    if (!this.state.error) return this.props.children;
    const baseTitle = this.props.fallbackTitle ?? '模块渲染异常';
    const appVer = typeof __APP_VERSION__ === 'string' ? `v${__APP_VERSION__}` : '';
    const title = this.props.fullScreen && appVer ? `${baseTitle} (${appVer})` : baseTitle;
    const err = this.state.error;
    const detailText = `${err.name || 'Error'}: ${err.message || '未知错误'}`;
    if (this.props.fullScreen) {
      const rawStack = (err.stack || this.state.componentStack || '').trim();
      const stackSnippet = rawStack ? rawStack.split('\n').slice(0, 8).join('\n') : '';
      return (
        <div className="crash" role="alert">
          <h1>{title}</h1>
          <p>{detailText}</p>
          {stackSnippet && <pre className="code scroll">{stackSnippet}</pre>}
          <div className="line wrap">
            <button type="button" className="btn primary" onClick={this.handleReset}>
              再试一次
            </button>
            <button type="button" className="btn" onClick={() => window.location.reload()}>
              重新加载
            </button>
            <button type="button" className="btn" onClick={this.handleRecover}>
              清理缓存再加载
            </button>
            <button type="button" className="btn danger" disabled={this.state.resetting} onClick={() => void this.handleResetDb()}>
              {this.state.resetting ? '正在重置' : '重置本机数据库'}
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="note-box err" role="alert">
        <div>
          <b>{baseTitle}</b>
          <p>{err.message || '未知错误'}</p>
          <button type="button" className="btn sm" onClick={this.handleReset}>
            再试一次
          </button>
        </div>
      </div>
    );
  }
}
