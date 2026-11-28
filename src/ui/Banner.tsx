import type { ReactNode } from 'react'

interface BannerProps {
  tone: 'info' | 'warn' | 'error' | 'success'
  children: ReactNode
  actions?: ReactNode
  onDismiss?: () => void
}

export function Banner({ tone, children, actions, onDismiss }: BannerProps) {
  return (
    <div className={`word-banner word-banner--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <div className="word-banner__text">{children}</div>
      {actions ? <div className="word-banner__actions">{actions}</div> : null}
      {onDismiss ? (
        <button type="button" className="word-banner__close" onClick={onDismiss} aria-label="关闭提示">
          ×
        </button>
      ) : null}
    </div>
  )
}
