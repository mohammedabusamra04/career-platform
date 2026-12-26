export function SkeletonCard() {
  return (
    <div className="job-card" aria-hidden="true">
      <div className="skeleton-line" style={{ width: '78%', height: 18 }} />
      <div className="skeleton-line" style={{ width: '48%' }} />
      <div style={{ display: 'flex', gap: 8 }}>
        <div className="skeleton-line" style={{ width: 72, height: 22 }} />
        <div className="skeleton-line" style={{ width: 64, height: 22 }} />
      </div>
      <div className="skeleton-line" style={{ width: '92%' }} />
      <div className="skeleton-line" style={{ width: '40%', marginTop: 'auto' }} />
    </div>
  );
}

