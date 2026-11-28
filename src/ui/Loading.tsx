interface LoadingProps {
  title: string
  detail?: string
  progress?: number
}

export function Loading({ title, detail, progress }: LoadingProps) {
  const determinate = typeof progress === 'number' && Number.isFinite(progress)
  const value = determinate ? Math.min(1, Math.max(0, progress)) : 0
  return (
    <div className="word-loading" role="status" aria-live="polite">
      <div className="word-loading__card">
        <div className="word-loading__title">{title}</div>
        {detail ? <div className="word-loading__detail">{detail}</div> : null}
        <div className={`word-loading__track${determinate ? '' : ' word-loading__track--indeterminate'}`}>
          <div className="word-loading__bar" style={determinate ? { width: `${value * 100}%` } : undefined} />
        </div>
      </div>
    </div>
  )
}
