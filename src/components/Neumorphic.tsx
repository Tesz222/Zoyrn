import React from 'react';
import { Activity, Archive, Lock, AlertTriangle } from 'lucide-react';
import type { FileLifecycle } from '../types/slogan';

export const RaisedButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'default' | 'primary' | 'danger';
    active?: boolean;
  }
> = ({ variant = 'default', active = false, className = '', children, ...rest }) => {
  const variantCls = variant === 'primary' ? 'primary' : variant === 'danger' ? 'danger' : '';
  return (
    <button
      type={rest.type ?? 'button'}
      className={`neu-btn ${variantCls} ${active ? 'active' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
};

export const SoftCard: React.FC<
  React.HTMLAttributes<HTMLDivElement> & { clickable?: boolean }
> = ({ clickable = false, className = '', children, ...rest }) => (
  <div className={`neu-card ${clickable ? 'clickable' : ''} ${className}`.trim()} {...rest}>
    {children}
  </div>
);

export const RecessedInput: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className = '',
  ...rest
}) => <input className={`neu-input ${className}`.trim()} {...rest} />;

export const SoftToggle: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    className="neu-toggle-track"
    onClick={() => onChange(!checked)}
  >
    <span className="neu-toggle-knob" />
  </button>
);

export const LifecycleBadge: React.FC<{
  lifecycle: FileLifecycle;
  tampered?: boolean;
}> = ({ lifecycle, tampered }) => {
  if (tampered) {
    return (
      <span className="neu-pill" style={{ color: 'var(--color-coral-text)' }}>
        <AlertTriangle size={13} aria-hidden="true" />
        <span>定稿已篡改</span>
      </span>
    );
  }
  if (lifecycle === 'living') {
    return (
      <span className="neu-pill" style={{ color: 'var(--color-blurple-text)' }}>
        <Activity size={13} aria-hidden="true" />
        <span>活文件</span>
      </span>
    );
  }
  if (lifecycle === 'frozen') {
    return (
      <span className="neu-pill" style={{ color: 'var(--color-mint-text)' }}>
        <Lock size={13} aria-hidden="true" />
        <span>定稿基线</span>
      </span>
    );
  }
  return (
    <span className="neu-pill" style={{ color: 'var(--text-secondary)' }}>
      <Archive size={13} aria-hidden="true" />
      <span>静态记录</span>
    </span>
  );
};
