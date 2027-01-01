import React, { useEffect, useState } from 'react';
import { resolveMediaUrl } from '../api/client';
import {
  AlertCircle,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Info,
  ShieldAlert,
  Star,
  X,
} from 'lucide-react';
import { RatingSummary } from '../types';
import { Translations } from '../i18n/strings';

export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <img
      src="/dihadimaro-logo.webp"
      alt="DihadiMaro"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.24),
        objectFit: 'cover',
        background: '#fff',
        border: '1px solid rgba(255,255,255,0.2)',
        flexShrink: 0,
      }}
    />
  );
}

export function BrandWordmark({ height = 26 }: { height?: number }) {
  return (
    <img
      src="/dihadimaro-text.png"
      alt="DihadiMaro"
      style={{ height, width: 'auto', objectFit: 'contain', display: 'block' }}
    />
  );
}

/** Ravi Kisan icon for Pehchan / Profile section */
export function RaviKisanIcon({ size = 24 }: { size?: number }) {
  return (
    <img
      src="/ravi-kisan.ico"
      alt="Pehchan"
      style={{
        width: size,
        height: size,
        borderRadius: 6,
        objectFit: 'cover',
        flexShrink: 0,
      }}
    />
  );
}

/** Custom icon for Dihadi Dhundho tab */
export function DihadiDhundhoIcon({ size = 24 }: { size?: number }) {
  return (
    <img
      src="/dihadi_dhundho.jpg"
      alt="Dihadi Dhundho"
      style={{
        width: size,
        height: size,
        borderRadius: 6,
        objectFit: 'cover',
        flexShrink: 0,
      }}
    />
  );
}

/** Custom icon for Dihadi Graph tab */
export function DihadiGraphIcon({ size = 24 }: { size?: number }) {
  return (
    <img
      src="/dihadi_graph.webp"
      alt="Dihadi Graph"
      style={{
        width: size,
        height: size,
        borderRadius: 6,
        objectFit: 'cover',
        flexShrink: 0,
      }}
    />
  );
}

export function UserAvatar({
  photoUrl,
  name,
  size = 48,
  fallbackIcon,
}: {
  photoUrl?: string | null;
  name: string;
  size?: number;
  fallbackIcon?: React.ReactNode;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolved = resolveMediaUrl(photoUrl);

  useEffect(() => {
    setImgFailed(false);
  }, [resolved]);

  if (resolved && !imgFailed) {
    return (
      <img
        src={resolved}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        style={{
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.26),
          objectFit: 'cover',
          border: '2px solid rgba(255,255,255,0.25)',
          flexShrink: 0,
        }}
      />
    );
  }
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.26),
        background: 'var(--ink-900)',
        color: '#fff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 700,
        fontSize: Math.round(size * 0.4),
        flexShrink: 0,
      }}
    >
      {fallbackIcon || (name ? name.charAt(0).toUpperCase() : 'D')}
    </div>
  );
}

/** Custom icon: Man with an axe resting on his shoulder (per user request for Profile) */
export function AxeManIcon({ size = 22, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* Head */}
      <circle cx="10" cy="5.5" r="2.5" />
      {/* Body & legs */}
      <path d="M6.5 21v-7.5c0-1.4 1.1-2.5 2.5-2.5h2c1.1 0 2 .7 2.4 1.7L15 16" />
      <path d="M10 15.5V21" />
      {/* Arm holding axe handle */}
      <path d="M12.5 11.5l3.5-2" />
      {/* Axe handle across shoulder */}
      <path d="M7.5 12.5L19 4.5" />
      {/* Axe blade behind shoulder */}
      <path d="M17.5 3.5l3 1.5-1.4 2.6-2.4-1.2z" fill={color} />
    </svg>
  );
}

export function StatusChip({ status, t }: { status: string; t: Translations }) {
  const s = status.toUpperCase();
  if (s === 'CONFIRMED' || s === 'OPEN') {
    return (
      <span className={`chip ${s === 'OPEN' ? 'chip-teal' : 'chip-success'}`}>
        <CheckCircle2 size={12} /> {s === 'OPEN' ? t.statusOpen : t.statusConfirmed}
      </span>
    );
  }
  if (s === 'COMPLETED') {
    return (
      <span className="chip chip-success">
        <CheckCircle2 size={12} /> {t.statusCompleted}
      </span>
    );
  }
  if (s === 'PENDING') {
    return (
      <span className="chip chip-warning">
        <Clock size={12} /> {t.statusPending}
      </span>
    );
  }
  if (s === 'ACCEPTED_AWAITING_CONFIRM' || s === 'AWAITING_WORKER_CONFIRM') {
    return (
      <span className="chip chip-saffron">
        <Clock size={12} /> {t.statusAwaitingConfirm}
      </span>
    );
  }
  if (s === 'WORKER_MARKED_COMPLETE' || s === 'HIRER_MARKED_COMPLETE') {
    return (
      <span className="chip chip-warning">
        <Clock size={12} /> Completion Pending
      </span>
    );
  }
  if (s === 'FILLED') return <span className="chip chip-neutral">{t.statusFilled}</span>;
  if (s === 'PAUSED') return <span className="chip chip-warning">{t.statusPaused}</span>;
  if (s === 'CLOSED') return <span className="chip chip-neutral">{t.statusClosed}</span>;
  if (s === 'REJECTED') return <span className="chip chip-error">{t.statusRejected}</span>;
  if (s === 'CANCELLED') return <span className="chip chip-error">{t.statusCancelled}</span>;
  if (s === 'WITHDRAWN') return <span className="chip chip-neutral">{t.statusWithdrawn}</span>;
  if (s === 'EXPIRED') return <span className="chip chip-neutral">{t.statusExpired}</span>;
  return <span className="chip chip-neutral">{status}</span>;
}

export function formatStarLabel(rating: RatingSummary, roleLabel?: 'Majdoor' | 'Hirer'): string {
  const avg = rating.average_rating ?? 0;
  const rounded = Math.round(avg);
  return roleLabel ? `${rounded} Star ${roleLabel}` : `${rounded} Star`;
}

export function RatingBadge({
  rating,
  fallbackLabel,
  roleLabel,
}: {
  rating?: RatingSummary | null;
  fallbackLabel: string;
  roleLabel?: 'Majdoor' | 'Hirer';
}) {
  if (!rating || rating.review_count === 0 || rating.average_rating === null || rating.average_rating === undefined) {
    return (
      <span className="chip chip-neutral" title="New — no reviews yet">
        <Star size={12} /> {fallbackLabel}
        {rating && rating.completed_jobs > 0 ? ` · ${rating.completed_jobs} done` : ''}
      </span>
    );
  }
  const rounded = Math.round(rating.average_rating);
  return (
    <span className="chip chip-warning" title={`Average: ${rating.average_rating.toFixed(1)}/5 from ${rating.review_count} review(s)`}>
      <Star size={12} fill="currentColor" />{' '}
      {roleLabel ? `${rounded} Star ${roleLabel}` : `${rounded} Star (${rating.review_count})`}
    </span>
  );
}

export function PhoneVerifiedTag({ verified }: { verified: boolean }) {
  if (!verified) return null;
  return (
    <span className="chip chip-teal" title="Phone verified — not government ID verification">
      <BadgeCheck size={12} /> Phone Verified
    </span>
  );
}

export function DirectPayNotice({ text }: { text: string }) {
  return (
    <div className="banner banner-neutral" role="note">
      <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
      <span>{text}</span>
    </div>
  );
}

export function SafetyBanner({ text }: { text: string }) {
  return (
    <div className="banner banner-info" role="note">
      <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 1 }} />
      <span>{text}</span>
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
  retryLabel = 'Try again',
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="banner banner-error" role="alert">
      <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
      <div className="col" style={{ flex: 1, gap: 6 }}>
        <span>{message}</span>
        {onRetry && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry} style={{ alignSelf: 'flex-start' }}>
            {retryLabel}
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  desc,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="card col" style={{ alignItems: 'center', textAlign: 'center', padding: '28px 18px', gap: 10 }}>
      <div
        style={{
          width: 48,
          height: 48,
          borderRadius: 12,
          background: 'var(--surface-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--ink-700)',
        }}
      >
        {icon}
      </div>
      <div className="h3">{title}</div>
      <div className="small muted" style={{ maxWidth: 280 }}>{desc}</div>
      {action}
    </div>
  );
}

export function JobSkeleton() {
  return (
    <div className="card col" style={{ gap: 10 }} aria-hidden="true">
      <div className="row-between">
        <div className="skeleton" style={{ width: '58%', height: 18 }} />
        <div className="skeleton" style={{ width: '24%', height: 22, borderRadius: 99 }} />
      </div>
      <div className="skeleton" style={{ width: '40%', height: 14 }} />
      <div className="row-between">
        <div className="skeleton" style={{ width: '36%', height: 26 }} />
        <div className="skeleton" style={{ width: '30%', height: 14 }} />
      </div>
      <div className="grid-2">
        <div className="skeleton" style={{ height: 48, borderRadius: 10 }} />
        <div className="skeleton" style={{ height: 48, borderRadius: 10 }} />
      </div>
    </div>
  );
}

export function BottomSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const scrollContainers = Array.from(document.querySelectorAll<HTMLElement>('.app-scroll'));
    const prevScrollOverflows = scrollContainers.map((el) => el.style.overflow);

    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    scrollContainers.forEach((el) => {
      el.style.overflow = 'hidden';
    });
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      scrollContainers.forEach((el, i) => {
        el.style.overflow = prevScrollOverflows[i] || '';
      });
    };
  }, []);

  return (
    <div className="sheet-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="row-between">
          <h2 className="h2">{title}</h2>
          <button type="button" className="icon-btn icon-btn-dark" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
