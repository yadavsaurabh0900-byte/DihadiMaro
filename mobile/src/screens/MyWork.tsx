import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Briefcase,
  CheckCircle2,
  Edit3,
  IndianRupee,
  MapPin,
  Phone,
  PhoneCall,
  ShieldAlert,
  Star,
  TrendingUp,
  Users,
} from 'lucide-react';
import { apiFetch, getCached, invalidateAppCaches, newIdempotencyKey, setCached } from '../api/client';
import { formatDuration, Locale, Translations } from '../i18n/strings';
import { ApplicationItem, BookingItem, ExtraCode, JobItem, RatingSummary, UserMe } from '../types';
import {
  BottomSheet,
  DirectPayNotice,
  EmptyState,
  ErrorBanner,
  PhoneVerifiedTag,
  RatingBadge,
  StatusChip,
  UserAvatar,
} from '../components/UiKit';
import { ReportSheet } from './WorkerFeed';

const REVIEW_TAGS = ['Work Quality', 'Punctuality', 'Communication', 'Reliability'];

const HIRER_EXTRAS: { code: ExtraCode; label: string }[] = [
  { code: 'CHAI', label: 'Chai' },
  { code: 'LUNCH', label: 'Lunch' },
  { code: 'DRINKING_WATER', label: 'Drinking Water' },
  { code: 'TRANSPORT_ALLOWANCE', label: 'Transport Allowance' },
];

interface PublicReview {
  id: string;
  rating: number;
  tags: string[];
  comment: string;
  reviewer_name: string;
  created_at: string;
}

export function MyWork({
  user,
  t,
  locale,
  onToast,
}: {
  user: UserMe;
  t: Translations;
  locale: Locale;
  onToast: (msg: string) => void;
}) {
  if (user.role === 'WORKER') {
    return <WorkerDihadiGraph user={user} t={t} onToast={onToast} />;
  }
  return <HirerDihadiGraph user={user} t={t} locale={locale} onToast={onToast} />;
}

/* ==================== BLINKIT-STYLE AUTO-SLIDING REVIEW CAROUSEL ==================== */
export function ReviewCarousel({ reviews, title }: { reviews: PublicReview[]; title: string }) {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (reviews.length <= 1) return;
    const id = window.setInterval(() => {
      setIdx((i) => (i + 1) % reviews.length);
    }, 3400);
    return () => window.clearInterval(id);
  }, [reviews.length]);

  if (reviews.length === 0) return null;
  const current = reviews[idx % reviews.length];

  return (
    <div className="card col" style={{ gap: 8, background: '#fdfcf9', borderColor: '#e7e2d6' }}>
      <div className="row-between">
        <span className="small" style={{ fontWeight: 700, color: 'var(--ink-700)' }}>{title}</span>
        <div className="row" style={{ gap: 4 }}>
          {reviews.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setIdx(i)}
              aria-label={`Review ${i + 1}`}
              style={{
                width: i === idx ? 16 : 6,
                height: 6,
                borderRadius: 99,
                border: 'none',
                background: i === idx ? 'var(--accent-saffron)' : 'var(--ink-200)',
                cursor: 'pointer',
                transition: 'width 200ms ease',
                padding: 0,
              }}
            />
          ))}
        </div>
      </div>

      <div key={current.id} style={{ animation: 'sheetUp 220ms ease-out' }}>
        <div className="row-between">
          <strong style={{ fontSize: 13.5 }}>{current.reviewer_name}</strong>
          <span className="chip chip-warning">
            <Star size={11} fill="currentColor" /> {current.rating}/5
          </span>
        </div>
        {current.comment && (
          <p className="small" style={{ margin: '6px 0 0', color: 'var(--ink-700)' }}>
            “{current.comment}”
          </p>
        )}
        {current.tags.length > 0 && (
          <div className="row wrap" style={{ gap: 4, marginTop: 6 }}>
            {current.tags.map((tg) => (
              <span key={tg} className="chip chip-neutral" style={{ fontSize: 11 }}>{tg}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ==================== WORKER: DIHADI GRAPH (Task 5: Total Earnings only + live Work Sync) ==================== */
function WorkerDihadiGraph({ user, t, onToast }: { user: UserMe; t: Translations; onToast: (msg: string) => void }) {
  const cachedWorker = getCached<{ apps: ApplicationItem[]; bookings: BookingItem[] }>('worker_work');
  const [apps, setApps] = useState<ApplicationItem[]>(() => cachedWorker?.apps || []);
  const [bookings, setBookings] = useState<BookingItem[]>(() => cachedWorker?.bookings || []);
  const [loading, setLoading] = useState(!cachedWorker);
  const [error, setError] = useState<string | null>(null);
  const [ratingBooking, setRatingBooking] = useState<BookingItem | null>(null);
  const [viewReviewBooking, setViewReviewBooking] = useState<BookingItem | null>(null);
  const [cancelBooking, setCancelBooking] = useState<BookingItem | null>(null);
  const [reportTarget, setReportTarget] = useState<{ id: string; name: string } | null>(null);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent && !getCached('worker_work')) setLoading(true);
    setError(null);
    try {
      const [aRes, bRes] = await Promise.all([
        apiFetch<{ items: ApplicationItem[] }>('/me/applications'),
        apiFetch<{ items: BookingItem[] }>('/me/bookings'),
      ]);
      setApps(aRes.items);
      setBookings(bRes.items);
      setCached('worker_work', { apps: aRes.items, bookings: bRes.items });
    } catch (e: any) {
      if (!silent) setError(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const poll = window.setInterval(() => void loadAll(true), 8000);
    return () => window.clearInterval(poll);
  }, [loadAll]);

  async function confirmTerms(bk: BookingItem) {
    try {
      await apiFetch(`/bookings/${bk.id}/confirm-terms`, {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
      });
      onToast('Confirmed! Exact worksite address & contact unlocked.');
      await loadAll();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  async function withdrawApp(appId: string) {
    try {
      await apiFetch(`/applications/${appId}/withdraw`, { method: 'POST' });
      onToast('Application withdrawn.');
      await loadAll();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  async function withdrawOffer(coId: string) {
    try {
      await apiFetch(`/counteroffers/${coId}/withdraw`, { method: 'POST' });
      onToast('Bhaav Lagao withdrawn.');
      await loadAll();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  async function startWork(bk: BookingItem, code: string) {
    try {
      await apiFetch(`/bookings/${bk.id}/start`, {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      onToast('Work Started! Live Work Sync updated.');
      await loadAll();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  async function requestComplete(bk: BookingItem) {
    try {
      await apiFetch(`/bookings/${bk.id}/request-complete`, { method: 'POST' });
      onToast('Completion requested! Ask Hirer to confirm or enter PIN.');
      await loadAll();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  async function markComplete(bk: BookingItem, code?: string) {
    try {
      const res = await apiFetch<BookingItem>(`/bookings/${bk.id}/complete`, {
        method: 'POST',
        body: code ? JSON.stringify({ code }) : undefined,
      });
      onToast(res.status === 'COMPLETED' ? 'Work completed! Total Earnings & Pehchan updated.' : 'Marked complete — waiting for hirer.');
      await loadAll();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  const completedBookings = bookings.filter((b) => b.status === 'COMPLETED');
  const totalEarned = completedBookings.reduce((sum, b) => sum + (b.final_wage * (b.group_size || 1)), 0);
  const standaloneApps = apps.filter((a) => !a.booking_id);

  return (
    <div className="col" style={{ gap: 12 }}>
      {/* Clean Total Earnings Card ONLY (graph & reviews moved to Pehchan floating drawer!) */}
      <div
        className="card row-between"
        style={{
          background: 'linear-gradient(135deg, #0F1E2E 0%, #163547 100%)',
          color: '#fff',
          border: 'none',
          padding: '16px 18px',
        }}
      >
        <div className="row" style={{ gap: 10 }}>
          <div style={{ background: 'rgba(16,185,129,0.2)', padding: 10, borderRadius: 10, color: '#6ee7b7' }}>
            <TrendingUp size={22} />
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.75)', fontWeight: 500 }}>{t.totalEarnings}</div>
            <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em' }}>₹{totalEarned}</div>
          </div>
        </div>
        <span className="chip" style={{ background: 'rgba(255,255,255,0.12)', color: '#fff' }}>
          {completedBookings.length} {t.worksDone}
        </span>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void loadAll()} />}

      {loading ? (
        <div className="card small muted">{t.loading}</div>
      ) : bookings.length === 0 && standaloneApps.length === 0 ? (
        <EmptyState icon={<Briefcase size={22} />} title={t.noWorkTitle} desc={t.noWorkDesc} />
      ) : (
        <>
          {bookings.map((bk) =>
            bk.status === 'AWAITING_WORKER_CONFIRM' ? (
              <div key={bk.id} className="card col" style={{ borderColor: 'var(--accent-saffron)', borderWidth: 1.5 }}>
                <div className="row-between">
                  <h3 className="h3">{bk.job_title}</h3>
                  <StatusChip status={bk.status} t={t} />
                </div>
                <div className="banner banner-warn">
                  <span>
                    Hirer offered <strong>₹{bk.final_wage}/day</strong>
                    {bk.agreed_extras.length > 0 ? ` + ${bk.agreed_extras.map((e) => e.label).join(', ')}` : ''}.
                    Confirm now to lock your spot.
                  </span>
                </div>
                <div className="grid-2">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCancelBooking(bk)}>
                    Decline
                  </button>
                  <button type="button" className="btn btn-saffron btn-sm" onClick={() => void confirmTerms(bk)}>
                    {t.confirmTerms}
                  </button>
                </div>
              </div>
            ) : bk.status === 'CANCELLED' ? (
              <div key={bk.id} className="card col" style={{ gap: 6 }}>
                <div className="row-between">
                  <h3 className="h3">{bk.job_title}</h3>
                  <StatusChip status={bk.status} t={t} />
                </div>
                <div className="small muted">Reason: {bk.cancellation_reason || 'Cancelled'}</div>
              </div>
            ) : (
              <BookingCard
                key={bk.id}
                bk={bk}
                meRole="WORKER"
                t={t}
                onStartWork={(code) => void startWork(bk, code)}
                onRequestComplete={() => void requestComplete(bk)}
                onMarkComplete={(code) => void markComplete(bk, code)}
                onCancel={() => setCancelBooking(bk)}
                onRate={() => setRatingBooking(bk)}
                onViewReview={() => setViewReviewBooking(bk)}
                onReport={() => setReportTarget({ id: bk.hirer.id, name: bk.hirer.display_name })}
              />
            ),
          )}

          {standaloneApps.map((app) => (
            <div key={app.id} className="card col" style={{ gap: 8 }}>
              <div className="row-between">
                <div>
                  <h3 className="h3">{app.job?.title || 'Job'}</h3>
                  <div className="small muted">
                    {app.job?.approximate_area} · ₹{app.job?.wage_per_day}/day
                    {(app.group_size || 1) > 1 ? ` · ${app.group_size} workers` : ''}
                  </div>
                </div>
                <StatusChip status={app.status} t={t} />
              </div>
              {app.active_counter_offer && (
                <div className="banner banner-info row-between" style={{ alignItems: 'center' }}>
                  <span className="small">
                    <strong>{t.bhaavLagao}:</strong> ₹{app.active_counter_offer.requested_wage}/day
                    {app.active_counter_offer.extras.length > 0
                      ? ` + ${app.active_counter_offer.extras.map((e) => e.label).join(', ')}`
                      : ''}
                  </span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void withdrawOffer(app.active_counter_offer!.id)}>
                    {t.withdraw}
                  </button>
                </div>
              )}
              {app.status === 'PENDING' && (
                <button type="button" className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => void withdrawApp(app.id)}>
                  {t.withdraw}
                </button>
              )}
            </div>
          ))}
        </>
      )}

      {ratingBooking && (
        <RatingSheet
          bookingId={ratingBooking.id}
          targetName={ratingBooking.hirer.display_name}
          t={t}
          onClose={() => setRatingBooking(null)}
          onSubmitted={async () => {
            setRatingBooking(null);
            invalidateAppCaches();
            onToast('Kaam Ki Rating submitted!');
            await loadAll();
          }}
        />
      )}
      {viewReviewBooking && (
        <ViewEditReviewSheet
          bookingId={viewReviewBooking.id}
          targetName={viewReviewBooking.hirer.display_name}
          t={t}
          onClose={() => setViewReviewBooking(null)}
          onUpdated={async () => {
            setViewReviewBooking(null);
            invalidateAppCaches();
            onToast('Review updated!');
            await loadAll();
          }}
          onDeleted={async () => {
            setViewReviewBooking(null);
            invalidateAppCaches();
            onToast('Review deleted.');
            await loadAll();
          }}
        />
      )}
      {cancelBooking && (
        <CancelBookingSheet
          bookingId={cancelBooking.id}
          onClose={() => setCancelBooking(null)}
          onCancelled={async () => {
            setCancelBooking(null);
            onToast('Booking cancelled.');
            await loadAll();
          }}
        />
      )}
      {reportTarget && (
        <ReportSheet
          targetType="USER"
          targetId={reportTarget.id}
          title={`${t.report} ${reportTarget.name}`}
          onClose={() => setReportTarget(null)}
          onSubmitted={() => {
            setReportTarget(null);
            onToast('Report submitted.');
          }}
        />
      )}
    </div>
  );
}

/* ==================== HIRER: DIHADI GRAPH & APPLICATIONS INBOX ==================== */
function HirerDihadiGraph({
  user,
  t,
  locale,
  onToast,
}: {
  user: UserMe;
  t: Translations;
  locale: Locale;
  onToast: (msg: string) => void;
}) {
  const cachedHirer = getCached<{ jobs: JobItem[]; bookings: BookingItem[] }>('hirer_work');
  const [jobs, setJobs] = useState<JobItem[]>(() => cachedHirer?.jobs || []);
  const [bookings, setBookings] = useState<BookingItem[]>(() => cachedHirer?.bookings || []);
  const [loading, setLoading] = useState(!cachedHirer);
  const [error, setError] = useState<string | null>(null);

  const [inboxJob, setInboxJob] = useState<JobItem | null>(null);
  const [inboxApps, setInboxApps] = useState<ApplicationItem[]>([]);
  const [inboxLoading, setInboxLoading] = useState(false);

  // Worker Graph Modal when Hirer clicks an applicant
  const [workerInspect, setWorkerInspect] = useState<{
    display_name: string;
    photo_url: string | null;
    service_area: string;
    rating_summary: RatingSummary;
    recent_reviews: PublicReview[];
  } | null>(null);

  const [hirerBargainApp, setHirerBargainApp] = useState<{ app: ApplicationItem; job: JobItem } | null>(null);
  const [editJob, setEditJob] = useState<JobItem | null>(null);
  const [ratingBooking, setRatingBooking] = useState<BookingItem | null>(null);
  const [viewReviewBooking, setViewReviewBooking] = useState<BookingItem | null>(null);
  const [cancelBooking, setCancelBooking] = useState<BookingItem | null>(null);
  const [reportTarget, setReportTarget] = useState<{ id: string; name: string } | null>(null);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent && !getCached('hirer_work')) setLoading(true);
    setError(null);
    try {
      const [jRes, bRes] = await Promise.all([
        apiFetch<{ items: JobItem[] }>('/jobs/mine'),
        apiFetch<{ items: BookingItem[] }>('/me/bookings'),
      ]);
      setJobs(jRes.items);
      setBookings(bRes.items);
      setCached('hirer_work', { jobs: jRes.items, bookings: bRes.items });
    } catch (e: any) {
      if (!silent) setError(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const poll = window.setInterval(() => void loadAll(true), 8000);
    return () => window.clearInterval(poll);
  }, [loadAll]);

  async function openInbox(job: JobItem) {
    setInboxJob(job);
    setInboxLoading(true);
    try {
      const res = await apiFetch<{ job: Partial<JobItem>; items: ApplicationItem[] }>(
        `/hirer/jobs/${job.id}/applications`,
      );
      setInboxApps(res.items);
      setInboxJob((prev) => (prev ? { ...prev, ...res.job } : prev));
    } catch (e: any) {
      onToast(e.message);
    } finally {
      setInboxLoading(false);
    }
  }

  async function openWorkerGraph(workerId: string) {
    try {
      const data = await apiFetch<any>(`/workers/${workerId}/public`);
      setWorkerInspect(data);
    } catch (e: any) {
      onToast(e.message);
    }
  }

  async function handleAcceptApp(appId: string) {
    try {
      await apiFetch(`/applications/${appId}/accept`, {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
      });
      onToast('Worker confirmed! Worker notified with your phone number.');
      if (inboxJob) await openInbox(inboxJob);
      await loadAll();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  async function handleRejectApp(appId: string) {
    try {
      await apiFetch(`/applications/${appId}/reject`, { method: 'POST' });
      onToast('Application declined.');
      if (inboxJob) await openInbox(inboxJob);
      await loadAll();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  async function handleAcceptCounter(coId: string) {
    try {
      await apiFetch(`/counteroffers/${coId}/accept`, {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
      });
      onToast('Accepted Bhaav Lagao! Waiting for worker to confirm.');
      if (inboxJob) await openInbox(inboxJob);
      await loadAll();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  async function handleRejectCounter(coId: string) {
    try {
      await apiFetch(`/counteroffers/${coId}/reject`, { method: 'POST' });
      onToast('Counteroffer declined.');
      if (inboxJob) await openInbox(inboxJob);
      await loadAll();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  async function handleDiscussOnCall(app: ApplicationItem) {
    try {
      await apiFetch(`/applications/${app.id}/request-call`, { method: 'POST' });
    } catch {
      // still attempt dialer if number is available
    }
    const phone = app.worker?.phone;
    if (phone) {
      try {
        await navigator.clipboard.writeText(phone);
      } catch {
        // ignore clipboard block
      }
      onToast(`Calling ${phone} (copied to clipboard)`);
      window.location.href = `tel:${phone}`;
    } else {
      onToast('Worker has not added a contact number yet. Notification sent to worker.');
    }
  }

  async function closeJob(jobId: string) {
    try {
      await apiFetch(`/jobs/${jobId}/close`, { method: 'POST' });
      onToast('Listing closed.');
      await loadAll();
    } catch (e: any) {
      onToast(e.message);
    }
  }

  async function markComplete(bk: BookingItem) {
    try {
      const res = await apiFetch<BookingItem>(`/bookings/${bk.id}/complete`, { method: 'POST' });
      onToast(res.status === 'COMPLETED' ? 'Job completed! Rate your worker below.' : 'Marked complete — waiting for worker confirmation.');
      await loadAll();
      if (res.status === 'COMPLETED') {
        setRatingBooking(res);
      }
    } catch (e: any) {
      onToast(e.message);
    }
  }

  const completedCount = bookings.filter((b) => b.status === 'COMPLETED').length;
  const activeWorkersCount = bookings.filter((b) =>
    ['CONFIRMED', 'WORKER_MARKED_COMPLETE', 'HIRER_MARKED_COMPLETE'].includes(b.status),
  ).length;
  const hirerRating = user.hirer_profile?.rating_summary;

  // Keep total count intact, push closed jobs to bottom, and hide closed jobs older than 24h
  const nowMs = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;
  const isClosedLike = (s: JobItem['status']) => s === 'CLOSED' || s === 'CANCELLED';
  const visibleJobs = [...jobs]
    .filter((j) => {
      if (!isClosedLike(j.status)) return true;
      const closedAt = new Date(j.updated_at || j.created_at).getTime();
      return Number.isNaN(closedAt) || nowMs - closedAt < DAY_MS;
    })
    .sort((a, b) => {
      const aClosed = isClosedLike(a.status) ? 1 : 0;
      const bClosed = isClosedLike(b.status) ? 1 : 0;
      return aClosed - bClosed;
    });

  return (
    <div className="col" style={{ gap: 12 }}>
      <div
        className="card col"
        style={{
          background: 'linear-gradient(135deg, #0F1E2E 0%, #1B3B36 100%)',
          color: '#fff',
          border: 'none',
          gap: 10,
        }}
      >
        <div className="row" style={{ gap: 12, alignItems: 'center' }}>
          <UserAvatar
            photoUrl={user.hirer_profile?.photo_url}
            name={user.hirer_profile?.display_name || 'Hirer'}
            size={52}
          />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.7)', fontWeight: 700, textTransform: 'uppercase' }}>
              {t.dihadiGraph} · {t.hirerBadge}
            </div>
            <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
              <Award size={19} color="#F59E0B" />
              <span style={{ fontSize: 18, fontWeight: 700 }}>
                {hirerRating && hirerRating.review_count > 0 && hirerRating.average_rating
                  ? `${Math.round(hirerRating.average_rating)} Star ${t.hirerBadge}`
                  : t.newHirer}
              </span>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)' }}>
              {t.activeWorks} / Posted
            </div>
            <div style={{ fontSize: 20, fontWeight: 700 }}>
              {jobs.filter((j) => j.status === 'OPEN').length} / {jobs.length}
            </div>
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void loadAll()} />}

      {loading ? (
        <div className="card small muted">{t.loading}</div>
      ) : (
        <>
          {bookings.filter((b) => !['COMPLETED', 'CANCELLED'].includes(b.status) || b.can_rate).length > 0 && (
            <div className="col" style={{ gap: 10 }}>
              <div className="h3">{t.workersAndStatus}</div>
              {bookings
                .filter((b) => !['COMPLETED', 'CANCELLED'].includes(b.status) || b.can_rate)
                .map((bk) => (
                  <BookingCard
                    key={bk.id}
                    bk={bk}
                    meRole="HIRER"
                    t={t}
                    onMarkComplete={() => void markComplete(bk)}
                    onCancel={() => setCancelBooking(bk)}
                    onRate={() => setRatingBooking(bk)}
                    onViewReview={() => setViewReviewBooking(bk)}
                    onReport={() => setReportTarget({ id: bk.worker.id, name: bk.worker.display_name })}
                  />
                ))}
            </div>
          )}

          <div className="col" style={{ gap: 10 }}>
            <div className="h3">{t.postedJobs} ({jobs.length})</div>
            {visibleJobs.map((job) => (
              <div key={job.id} className="card col" style={{ gap: 10 }}>
                <div className="row-between" style={{ alignItems: 'flex-start' }}>
                  <div>
                    <h3 className="h3">{job.title}</h3>
                    <div className="small muted">
                      {job.approximate_area} · {formatDuration(job.duration_value, job.duration_unit, locale)} · v{job.version}
                    </div>
                  </div>
                  <StatusChip status={job.status} t={t} />
                </div>

                <div className="grid-3">
                  <div className="kpi-tile">
                    <div className="kpi-value">{job.workers_required}</div>
                    <div className="kpi-label">{t.workersReqLabel}</div>
                  </div>
                  <div className="kpi-tile" style={{ background: job.positions_remaining > 0 ? 'var(--accent-saffron-soft)' : 'var(--surface-subtle)' }}>
                    <div className="kpi-value" style={{ color: job.positions_remaining > 0 ? '#9c430e' : 'var(--ink-700)' }}>
                      {job.positions_remaining}
                    </div>
                    <div className="kpi-label">Remaining</div>
                  </div>
                  <div className="kpi-tile">
                    <div className="kpi-value">₹{job.wage_per_day}</div>
                    <div className="kpi-label">{t.rozKiMazdoori}</div>
                  </div>
                </div>

                <div className="row wrap" style={{ gap: 8 }}>
                  <button type="button" className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => void openInbox(job)}>
                    <Users size={15} /> {t.applicationsBtn}
                    {(job.pending_applications_count || 0) > 0 && ` (${job.pending_applications_count})`}
                  </button>
                  {['OPEN', 'PAUSED', 'FILLED'].includes(job.status) && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditJob(job)}>
                      <Edit3 size={15} /> Edit
                    </button>
                  )}
                  {job.status === 'OPEN' && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void closeJob(job.id)}>
                      {t.close}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {jobs.length === 0 && (
              <EmptyState icon={<Briefcase size={22} />} title={t.noWorkTitle} desc={t.noWorkDesc} />
            )}
          </div>

          {bookings.filter((b) => ['COMPLETED', 'CANCELLED'].includes(b.status) && !b.can_rate).length > 0 && (
            <div className="col" style={{ gap: 10 }}>
              <div className="h3">Completed History</div>
              {bookings
                .filter((b) => ['COMPLETED', 'CANCELLED'].includes(b.status) && !b.can_rate)
                .map((bk) => (
                  <BookingCard
                    key={bk.id}
                    bk={bk}
                    meRole="HIRER"
                    t={t}
                    onMarkComplete={() => void markComplete(bk)}
                    onCancel={() => setCancelBooking(bk)}
                    onRate={() => setRatingBooking(bk)}
                    onViewReview={() => setViewReviewBooking(bk)}
                    onReport={() => setReportTarget({ id: bk.worker.id, name: bk.worker.display_name })}
                  />
                ))}
            </div>
          )}
        </>
      )}

      {/* Applications Inbox Bottom Sheet */}
      {inboxJob && (
        <BottomSheet title={`${t.applicationsBtn} · ${inboxJob.title}`} onClose={() => setInboxJob(null)}>
          <div className="row-between small" style={{ background: 'var(--surface-bg)', padding: '8px 10px', borderRadius: 8 }}>
            <span><strong>{inboxJob.positions_remaining}</strong> / {inboxJob.workers_required} remaining</span>
            <span><strong>₹{inboxJob.wage_per_day}</strong>/day</span>
          </div>
          {inboxLoading ? (
            <div className="small muted">{t.loading}</div>
          ) : inboxApps.length === 0 ? (
            <EmptyState icon={<Users size={22} />} title={t.noAppsTitle} desc={t.noAppsDesc} />
          ) : (
            <div className="col" style={{ gap: 10 }}>
              {inboxApps.map((app) => (
                <div key={app.id} className="card col" style={{ gap: 8, padding: 12 }}>
                  {/* Click worker header to open Worker Graph & Recent Reviews */}
                  <div
                    className="row"
                    style={{ gap: 10, cursor: 'pointer', alignItems: 'flex-start' }}
                    onClick={() => void openWorkerGraph(app.worker_id)}
                  >
                    <UserAvatar
                      photoUrl={app.worker?.photo_url}
                      name={app.worker?.display_name || 'Majdoor'}
                      size={44}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="row-between" style={{ alignItems: 'flex-start', gap: 8 }}>
                        <div className="h3" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {app.worker?.display_name || 'Majdoor'}
                        </div>
                        <StatusChip status={app.status} t={t} />
                      </div>
                      <div className="row wrap" style={{ gap: 6, marginTop: 5 }}>
                        <RatingBadge rating={app.worker?.rating_summary} fallbackLabel={t.newWorker} roleLabel="Majdoor" />
                        <PhoneVerifiedTag verified={Boolean(app.worker?.phone_verified)} />
                        {(app.group_size || 1) > 1 && (
                          <span className="chip chip-teal">
                            Bringing {app.group_size - 1} friend(s) · {app.group_size} total
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {(app.worker?.phone || app.booking_id) && (
                    <div className="row wrap" style={{ gap: 8, alignItems: 'center', marginTop: 2 }}>
                      {app.worker?.phone && (
                        <a
                          href={`tel:${app.worker.phone}`}
                          className="chip"
                          style={{
                            textDecoration: 'none',
                            background: '#FFF7ED',
                            color: '#C85A17',
                            border: '1px solid #FDBA74',
                            fontWeight: 700,
                            padding: '5px 12px',
                          }}
                        >
                          <Phone size={12} /> Call {app.worker.phone}
                        </a>
                      )}

                      {app.booking_id && (() => {
                        const matchedBk = bookings.find((b) => b.id === app.booking_id);
                        if (!matchedBk) return null;
                        if (matchedBk.can_rate) {
                          return (
                            <button
                              type="button"
                              className="btn btn-saffron btn-sm"
                              style={{ minHeight: 34, padding: '0 12px' }}
                              onClick={() => {
                                setInboxJob(null);
                                setRatingBooking(matchedBk);
                              }}
                            >
                              <Star size={14} /> {t.rateWorker}
                            </button>
                          );
                        }
                        if (matchedBk.has_rated) {
                          return (
                            <button
                              type="button"
                              className="chip chip-success"
                              style={{
                                border: '1px solid #BBF7D0',
                                cursor: 'pointer',
                                fontWeight: 700,
                                padding: '5px 12px',
                              }}
                              onClick={() => {
                                setInboxJob(null);
                                setViewReviewBooking(matchedBk);
                              }}
                            >
                              Rated ✓
                            </button>
                          );
                        }
                        return null;
                      })()}
                    </div>
                  )}

                  {app.active_counter_offer && (
                    <div className="card col" style={{ background: 'var(--accent-saffron-soft)', borderColor: '#f2ccb2', padding: 10, gap: 8 }}>
                      <div className="row-between small" style={{ color: '#9c430e', fontWeight: 700 }}>
                        <span>{t.bhaavLagao}</span>
                        <span>₹{app.active_counter_offer.requested_wage}/day (+₹{app.active_counter_offer.difference})</span>
                      </div>
                      {app.active_counter_offer.extras.length > 0 && (
                        <div className="small" style={{ color: '#7a340b' }}>
                          Extras: {app.active_counter_offer.extras.map((e) => e.label).join(', ')}
                        </div>
                      )}
                      <div className="grid-2">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleRejectCounter(app.active_counter_offer!.id)}>
                          Decline
                        </button>
                        <button type="button" className="btn btn-saffron btn-sm" onClick={() => void handleAcceptCounter(app.active_counter_offer!.id)}>
                          Accept ₹{app.active_counter_offer.requested_wage}
                        </button>
                      </div>
                      <div className="grid-2">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setHirerBargainApp({ app, job: inboxJob })}
                        >
                          <IndianRupee size={13} /> {t.negotiateOffer}
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void handleDiscussOnCall(app)}
                        >
                          <PhoneCall size={13} /> {t.discussOnCall}
                        </button>
                      </div>
                    </div>
                  )}

                  {app.status === 'PENDING' && !app.active_counter_offer && (
                    <div className="row wrap" style={{ gap: 6 }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleRejectApp(app.id)}>
                        Reject
                      </button>
                      <button
                        type="button"
                        className="btn btn-saffron btn-sm"
                        onClick={() => setHirerBargainApp({ app, job: inboxJob })}
                      >
                        <IndianRupee size={13} /> {t.negotiateOffer}
                      </button>
                      <button type="button" className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => void handleAcceptApp(app.id)}>
                        {t.accept} · ₹{inboxJob.wage_per_day}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </BottomSheet>
      )}

      {/* Worker Profile & Graph Box when Hirer clicks an applicant */}
      {workerInspect && (
        <BottomSheet title={workerInspect.display_name} onClose={() => setWorkerInspect(null)}>
          <div
            className="card row"
            style={{
              gap: 12,
              alignItems: 'center',
              background: 'var(--ink-900)',
              color: '#fff',
              border: 'none',
              padding: 14,
              overflow: 'hidden',
            }}
          >
            <UserAvatar photoUrl={workerInspect.photo_url} name={workerInspect.display_name} size={56} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="h2" style={{ color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {workerInspect.display_name}
              </div>
              <div className="small" style={{ color: 'rgba(255,255,255,0.75)', marginTop: 2 }}>
                {workerInspect.service_area}
              </div>
              <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                <span className="chip chip-warning">
                  <Star size={12} fill="currentColor" />{' '}
                  {workerInspect.rating_summary.review_count > 0 && workerInspect.rating_summary.average_rating
                    ? `${Math.round(workerInspect.rating_summary.average_rating)} Star ${t.majdoorBadge} (${workerInspect.rating_summary.review_count})`
                    : t.newWorker}
                </span>
                <span className="chip chip-teal">
                  {workerInspect.rating_summary.completed_jobs} {t.worksDone}
                </span>
              </div>
            </div>
          </div>

          {workerInspect.recent_reviews.length > 0 ? (
            <ReviewCarousel reviews={workerInspect.recent_reviews} title={t.recentReviewsTitle} />
          ) : (
            <div className="banner banner-neutral small">No written reviews yet.</div>
          )}
        </BottomSheet>
      )}

      {hirerBargainApp && (
        <HirerCounterOfferSheet
          app={hirerBargainApp.app}
          job={hirerBargainApp.job}
          t={t}
          onClose={() => setHirerBargainApp(null)}
          onSent={async () => {
            setHirerBargainApp(null);
            onToast('Counter-offer sent to worker!');
            if (inboxJob) await openInbox(inboxJob);
            await loadAll();
          }}
        />
      )}

      {editJob && (
        <EditJobSheet
          job={editJob}
          onClose={() => setEditJob(null)}
          onSaved={async () => {
            setEditJob(null);
            onToast('Listing updated.');
            await loadAll();
          }}
        />
      )}

      {ratingBooking && (
        <RatingSheet
          bookingId={ratingBooking.id}
          targetName={ratingBooking.worker.display_name}
          t={t}
          onClose={() => setRatingBooking(null)}
          onSubmitted={async () => {
            setRatingBooking(null);
            invalidateAppCaches();
            onToast('Kaam Ki Rating submitted!');
            await loadAll();
          }}
        />
      )}

      {viewReviewBooking && (
        <ViewEditReviewSheet
          bookingId={viewReviewBooking.id}
          targetName={viewReviewBooking.worker.display_name}
          t={t}
          onClose={() => setViewReviewBooking(null)}
          onUpdated={async () => {
            setViewReviewBooking(null);
            invalidateAppCaches();
            onToast('Review updated!');
            await loadAll();
          }}
          onDeleted={async () => {
            setViewReviewBooking(null);
            invalidateAppCaches();
            onToast('Review deleted.');
            await loadAll();
          }}
        />
      )}

      {cancelBooking && (
        <CancelBookingSheet
          bookingId={cancelBooking.id}
          onClose={() => setCancelBooking(null)}
          onCancelled={async () => {
            setCancelBooking(null);
            onToast('Booking cancelled.');
            await loadAll();
          }}
        />
      )}

      {reportTarget && (
        <ReportSheet
          targetType="USER"
          targetId={reportTarget.id}
          title={`${t.report} ${reportTarget.name}`}
          onClose={() => setReportTarget(null)}
          onSubmitted={() => {
            setReportTarget(null);
            onToast('Report submitted.');
          }}
        />
      )}
    </div>
  );
}

function HirerCounterOfferSheet({
  app,
  job,
  t,
  onClose,
  onSent,
}: {
  app: ApplicationItem;
  job: JobItem;
  t: Translations;
  onClose: () => void;
  onSent: () => Promise<void>;
}) {
  const [wage, setWage] = useState(String(job.wage_per_day + 50));
  const [extras, setExtras] = useState<ExtraCode[]>(['CHAI']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleExtra(code: ExtraCode) {
    setExtras((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const w = parseInt(wage, 10);
    if (!w || w < 100 || w > 10000) {
      setError('Enter a valid wage between ₹100 and ₹10,000.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/applications/${app.id}/hirer-counteroffer`, {
        method: 'POST',
        body: JSON.stringify({ offered_wage: w, extras }),
      });
      await onSent();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet title={`${t.negotiateOffer} · ${app.worker?.display_name || 'Worker'}`} onClose={onClose}>
      <form onSubmit={submit} className="col" style={{ gap: 12 }}>
        {error && <ErrorBanner message={error} />}
        <div className="field">
          <label htmlFor="hirer-co-wage">{t.rozKiMazdoori} (₹/day)</label>
          <input
            id="hirer-co-wage"
            type="number"
            className="input"
            value={wage}
            onChange={(e) => setWage(e.target.value)}
          />
        </div>
        <div className="field">
          <label>Include Extras (optional)</label>
          <div className="row wrap" style={{ gap: 8 }}>
            {HIRER_EXTRAS.map((ex) => (
              <button
                key={ex.code}
                type="button"
                className={`select-chip saffron ${extras.includes(ex.code) ? 'selected' : ''}`}
                onClick={() => toggleExtra(ex.code)}
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>
        <button type="submit" className="btn btn-saffron btn-block" disabled={busy}>
          {busy ? t.loading : `${t.sendOffer} · ₹${wage}/day`}
        </button>
      </form>
    </BottomSheet>
  );
}

/* ==================== SHARED BOOKING / BLINKIT-STYLE LIVE WORK SYNC ==================== */
function BookingCard({
  bk,
  meRole,
  t,
  onStartWork,
  onRequestComplete,
  onMarkComplete,
  onCancel,
  onRate,
  onViewReview,
  onReport,
}: {
  bk: BookingItem;
  meRole: 'WORKER' | 'HIRER';
  t: Translations;
  onStartWork?: (code: string) => void;
  onRequestComplete?: () => void;
  onMarkComplete?: (code?: string) => void;
  onCancel?: () => void;
  onRate: () => void;
  onViewReview?: () => void;
  onReport: () => void;
}) {
  const [startOtpInput, setStartOtpInput] = useState('');
  const [compPinInput, setCompPinInput] = useState('');

  const counterparty = meRole === 'WORKER' ? bk.hirer : bk.worker;
  const isCompleted = bk.status === 'COMPLETED';
  const isStarted = ['IN_PROGRESS', 'COMPLETION_REQUESTED', 'WORKER_MARKED_COMPLETE', 'HIRER_MARKED_COMPLETE', 'COMPLETED'].includes(bk.status);
  const isCompletionRequested = bk.status === 'COMPLETION_REQUESTED' || bk.status === 'WORKER_MARKED_COMPLETE';

  return (
    <div className="card col" style={{ gap: 10 }}>
      <div className="row-between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h3 className="h3">{bk.job_title}</h3>
          <div className="small muted">
            {counterparty.display_name} · ₹{bk.final_wage}/day
            {(bk.group_size || 1) > 1 ? ` · ${bk.group_size} workers` : ''}
          </div>
        </div>
        {bk.status === 'IN_PROGRESS' ? (
          <span className="dig-badge">
            <span className="dig-worker" aria-hidden="true">⛏️</span>
            Working...
          </span>
        ) : (
          <StatusChip status={bk.status} t={t} />
        )}
      </div>

      {/* Blinkit-style 3-step Work Progress Bar */}
      {bk.status !== 'CANCELLED' && (
        <div className="sync-card">
          <div className="row-between">
            <span className="small" style={{ fontWeight: 700, color: 'var(--brand-teal-dark)' }}>
              🛡️ Dholakpur Security
            </span>
          </div>

          <div className="sync-track">
            <div className={`sync-step done`}>
              <div className="sync-dot">1</div>
              <span>{t.workSyncConfirmed}</span>
            </div>
            <div className={`sync-step ${isStarted ? 'done' : 'active'}`}>
              <div className="sync-dot">2</div>
              <span>{t.workSyncStarted}</span>
            </div>
            <div className={`sync-step ${isCompleted ? 'done' : isStarted ? 'active' : ''}`}>
              <div className="sync-dot">3</div>
              <span>{t.workSyncCompleted}</span>
            </div>
          </div>

          {/* Step 2 Handshake: Start Work OTP */}
          {bk.status === 'CONFIRMED' && meRole === 'HIRER' && bk.start_code && (
            <div className="banner banner-info small">
              <span>
                Share <strong>Start OTP: {bk.start_code}</strong> when worker arrives at site to start Work Sync.
              </span>
            </div>
          )}
          {bk.status === 'CONFIRMED' && meRole === 'WORKER' && onStartWork && (
            <div className="row" style={{ gap: 6 }}>
              <input
                className="input"
                style={{ minHeight: 40 }}
                maxLength={4}
                inputMode="numeric"
                placeholder="4-digit Start OTP from Hirer"
                value={startOtpInput}
                onChange={(e) => setStartOtpInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={startOtpInput.length !== 4}
                onClick={() => onStartWork(startOtpInput)}
              >
                Start Work
              </button>
            </div>
          )}

          {/* Step 3 Handshake: Completion PIN / Dual Confirmation */}
          {(bk.status === 'IN_PROGRESS' || isCompletionRequested) && meRole === 'HIRER' && (
            <div className="col" style={{ gap: 6 }}>
              {bk.completion_code && (
                <div className="small" style={{ color: 'var(--brand-teal-dark)', fontWeight: 700 }}>
                  Completion PIN: {bk.completion_code} (or tap Confirm Complete below)
                </div>
              )}
              {onMarkComplete && (
                <button type="button" className="btn btn-primary btn-sm btn-block" onClick={() => onMarkComplete()}>
                  <CheckCircle2 size={15} /> Confirm Work Completed
                </button>
              )}
            </div>
          )}

          {bk.status === 'HIRER_MARKED_COMPLETE' && meRole === 'HIRER' && (
            <div className="small muted" style={{ fontWeight: 600 }}>
              Waiting for Majdoor to confirm completion to unlock Rate Worker.
            </div>
          )}

          {bk.status === 'IN_PROGRESS' && meRole === 'WORKER' && onRequestComplete && (
            <button type="button" className="btn btn-saffron btn-sm btn-block" onClick={onRequestComplete}>
              <CheckCircle2 size={15} /> Request Work Complete
            </button>
          )}

          {isCompletionRequested && meRole === 'WORKER' && onMarkComplete && (
            <div className="row" style={{ gap: 6 }}>
              <input
                className="input"
                style={{ minHeight: 40 }}
                maxLength={4}
                inputMode="numeric"
                placeholder="Or enter Hirer's 4-digit PIN"
                value={compPinInput}
                onChange={(e) => setCompPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={compPinInput.length !== 4}
                onClick={() => onMarkComplete(compPinInput)}
              >
                Verify PIN
              </button>
            </div>
          )}
        </div>
      )}

      {bk.agreed_extras.length > 0 && (
        <div className="small" style={{ color: 'var(--accent-saffron)', fontWeight: 700 }}>
          Agreed extras: {bk.agreed_extras.map((e) => e.label).join(', ')}
        </div>
      )}

      <div className="card" style={{ background: '#FFF7ED', borderColor: '#FED7AA', padding: 10, gap: 6, display: 'flex', flexDirection: 'column' }}>
        <div className="small" style={{ fontWeight: 700, color: '#9A3412' }}>
          <MapPin size={13} style={{ verticalAlign: 'middle' }} /> {bk.exact_address || bk.approximate_area}
        </div>
        {counterparty.phone && (
          <a
            href={`tel:${counterparty.phone}`}
            className="btn btn-sm"
            style={{
              alignSelf: 'flex-start',
              maxWidth: '100%',
              minHeight: 42,
              padding: '8px 14px',
              background: '#C85A17',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: 10,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              textAlign: 'left',
              lineHeight: 1.25,
            }}
          >
            <Phone size={16} style={{ flexShrink: 0 }} />
            <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <span style={{ fontSize: 11.5, fontWeight: 600, opacity: 0.92, wordBreak: 'break-word' }}>
                Call {counterparty.display_name}
              </span>
              <span style={{ fontSize: 13.5, fontWeight: 700, letterSpacing: '0.01em', whiteSpace: 'nowrap' }}>
                {counterparty.phone}
              </span>
            </span>
          </a>
        )}
      </div>

      <div className="row wrap" style={{ gap: 8 }}>
        {bk.can_rate && (
          <button type="button" className="btn btn-saffron btn-sm" style={{ flex: 1 }} onClick={onRate}>
            <Star size={15} /> {meRole === 'HIRER' ? t.rateWorker : t.kaamKiRating}
          </button>
        )}
        {bk.has_rated && (
          <button
            type="button"
            className="chip chip-success"
            style={{
              border: '1px solid #BBF7D0',
              cursor: 'pointer',
              fontWeight: 700,
              padding: '5px 12px',
            }}
            onClick={() => onViewReview?.()}
          >
            Rated ✓
          </button>
        )}
        {['CONFIRMED', 'IN_PROGRESS'].includes(bk.status) && onCancel && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
            {t.cancel}
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--error)' }} onClick={onReport}>
          <ShieldAlert size={14} /> Dispute / {t.report}
        </button>
      </div>
    </div>
  );
}

const EDIT_REGION_OPTIONS = ['Any', 'UP / Purvanchal', 'Bihari', 'Gujarati', 'Marathi', 'Rajasthani', 'Local'];

function EditJobSheet({ job, onClose, onSaved }: { job: JobItem; onClose: () => void; onSaved: () => Promise<void> }) {
  const [title, setTitle] = useState(job.title);
  const [description, setDescription] = useState(job.description);
  const [wage, setWage] = useState(String(job.wage_per_day));
  const [workersRequired, setWorkersRequired] = useState(String(job.workers_required));
  const [preferredRegion, setPreferredRegion] = useState(job.preferred_region || 'Any');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/jobs/${job.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          wage_per_day: parseInt(wage, 10),
          workers_required: Math.max(1, parseInt(workersRequired, 10) || job.workers_required),
          preferred_region: preferredRegion,
        }),
      });
      await onSaved();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet title="Edit Job" onClose={onClose}>
      <form onSubmit={save} className="col" style={{ gap: 12 }}>
        {error && <ErrorBanner message={error} />}
        <div className="field">
          <label>Work Title</label>
          <input className="input" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="row" style={{ gap: 10 }}>
          <div className="field" style={{ flex: 1 }}>
            <label>Roz Ki Mazdoori (₹/day)</label>
            <input type="number" min={100} className="input" value={wage} onChange={(e) => setWage(e.target.value)} />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>Workers Required</label>
            <input
              type="number"
              min={1}
              max={500}
              className="input"
              value={workersRequired}
              onChange={(e) => setWorkersRequired(e.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <label>Worker Preference</label>
          <div className="chip-grid">
            {EDIT_REGION_OPTIONS.map((reg) => (
              <button
                key={reg}
                type="button"
                className={`select-chip ${preferredRegion === reg ? 'selected' : ''}`}
                onClick={() => setPreferredRegion(reg)}
              >
                {reg}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label>Description</label>
          <textarea className="textarea" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Saving...' : 'Save Revision'}
        </button>
      </form>
    </BottomSheet>
  );
}

function CancelBookingSheet({ bookingId, onClose, onCancelled }: { bookingId: string; onClose: () => void; onCancelled: () => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setError('Please enter a short reason.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/bookings/${bookingId}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
      await onCancelled();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet title="Cancel Booking" onClose={onClose}>
      <form onSubmit={submit} className="col" style={{ gap: 12 }}>
        {error && <ErrorBanner message={error} />}
        <div className="field">
          <label htmlFor="cancel-reason">Cancellation Reason</label>
          <textarea
            id="cancel-reason"
            className="textarea"
            placeholder="e.g. Health issue, schedule changed..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-danger btn-block" disabled={busy}>
          {busy ? 'Cancelling...' : 'Confirm Cancellation'}
        </button>
      </form>
    </BottomSheet>
  );
}

function RatingSheet({
  bookingId,
  targetName,
  t,
  onClose,
  onSubmitted,
}: {
  bookingId: string;
  targetName: string;
  t: Translations;
  onClose: () => void;
  onSubmitted: () => Promise<void>;
}) {
  const [stars, setStars] = useState(5);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleTag(tag: string) {
    setTags((prev) => (prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/bookings/${bookingId}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: stars, tags, comment: comment.trim() || undefined }),
      });
      await onSubmitted();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet title={`${t.kaamKiRating} · ${targetName}`} onClose={onClose}>
      <form onSubmit={submit} className="col" style={{ gap: 14 }}>
        {error && <ErrorBanner message={error} />}
        <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setStars(n)}
              aria-label={`${n} stars`}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 6 }}
            >
              <Star
                size={34}
                color={n <= stars ? '#C85A17' : '#CBD5E1'}
                fill={n <= stars ? '#C85A17' : 'none'}
              />
            </button>
          ))}
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          {REVIEW_TAGS.map((tag) => (
            <button
              key={tag}
              type="button"
              className={`select-chip ${tags.includes(tag) ? 'selected' : ''}`}
              onClick={() => toggleTag(tag)}
            >
              {tag}
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="rev-comment">Short comment (optional)</label>
          <textarea
            id="rev-comment"
            className="textarea"
            maxLength={500}
            placeholder="Share helpful feedback..."
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? t.loading : 'Submit Rating'}
        </button>
      </form>
    </BottomSheet>
  );
}

interface MyReviewData {
  id: string;
  booking_id: string;
  rating: number;
  tags: string[];
  comment: string;
  created_at: string | null;
  updated_at: string | null;
  can_edit: boolean;
  can_delete: boolean;
}

function ViewEditReviewSheet({
  bookingId,
  targetName,
  t,
  onClose,
  onUpdated,
  onDeleted,
}: {
  bookingId: string;
  targetName: string;
  t: Translations;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onDeleted: () => Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [review, setReview] = useState<MyReviewData | null>(null);
  const [stars, setStars] = useState(5);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [mode, setMode] = useState<'view' | 'edit' | 'confirm_delete'>('view');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<MyReviewData>(`/bookings/${bookingId}/my-review`);
      setReview(data);
      setStars(data.rating);
      setTags(data.tags || []);
      setComment(data.comment || '');
      setMode('view');
    } catch (err: any) {
      setReview(null);
      setError(err.message || 'Could not load your review.');
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  useEffect(() => {
    void loadReview();
  }, [loadReview]);

  function toggleTag(tag: string) {
    setTags((prev) => (prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]));
  }

  async function saveChanges(e: React.FormEvent) {
    e.preventDefault();
    if (!review?.can_edit) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await apiFetch<MyReviewData>(`/bookings/${bookingId}/reviews`, {
        method: 'PATCH',
        body: JSON.stringify({ rating: stars, tags, comment: comment.trim() || undefined }),
      });
      setReview(updated);
      setStars(updated.rating);
      setTags(updated.tags || []);
      setComment(updated.comment || '');
      setMode('view');
      await onUpdated();
    } catch (err: any) {
      setError(err.message || 'Could not update review.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/bookings/${bookingId}/reviews`, { method: 'DELETE' });
      await onDeleted();
    } catch (err: any) {
      setError(err.message || 'Could not delete review.');
      setMode('view');
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet title={`Your Review · ${targetName}`} onClose={onClose}>
      {loading ? (
        <div className="small muted">{t.loading}</div>
      ) : !review ? (
        <div className="col" style={{ gap: 12 }}>
          <ErrorBanner message={error || 'Could not load your review.'} onRetry={() => void loadReview()} />
        </div>
      ) : mode === 'edit' ? (
        <form onSubmit={saveChanges} className="col" style={{ gap: 14 }}>
          {error && <ErrorBanner message={error} />}

          <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                disabled={busy}
                onClick={() => setStars(n)}
                aria-label={`${n} stars`}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 6 }}
              >
                <Star
                  size={34}
                  color={n <= stars ? '#C85A17' : '#CBD5E1'}
                  fill={n <= stars ? '#C85A17' : 'none'}
                />
              </button>
            ))}
          </div>

          <div className="row wrap" style={{ gap: 8 }}>
            {REVIEW_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                disabled={busy}
                className={`select-chip ${tags.includes(tag) ? 'selected' : ''}`}
                onClick={() => toggleTag(tag)}
              >
                {tag}
              </button>
            ))}
          </div>

          <div className="field">
            <label htmlFor="edit-rev-comment">Edit your review</label>
            <textarea
              id="edit-rev-comment"
              className="textarea"
              maxLength={500}
              autoFocus
              placeholder="Write your review..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </div>

          <div className="grid-2">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={() => {
                setStars(review.rating);
                setTags(review.tags || []);
                setComment(review.comment || '');
                setError(null);
                setMode('view');
              }}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              {busy ? t.loading : 'Save'}
            </button>
          </div>
        </form>
      ) : (
        <div className="col" style={{ gap: 14 }}>
          {error && <ErrorBanner message={error} />}

          <div className="card col" style={{ gap: 10, background: '#fdfcf9', borderColor: '#e7e2d6' }}>
            <div className="row-between" style={{ alignItems: 'center' }}>
              <div className="row" style={{ gap: 4 }}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    size={22}
                    color={n <= review.rating ? '#C85A17' : '#CBD5E1'}
                    fill={n <= review.rating ? '#C85A17' : 'none'}
                  />
                ))}
              </div>
              <span className="chip chip-warning">{review.rating} / 5</span>
            </div>

            {review.tags && review.tags.length > 0 && (
              <div className="row wrap" style={{ gap: 6 }}>
                {review.tags.map((tg) => (
                  <span key={tg} className="chip chip-neutral" style={{ fontSize: 11.5 }}>{tg}</span>
                ))}
              </div>
            )}

            <p style={{ margin: 0, fontSize: 14.5, color: review.comment ? 'var(--ink-900)' : 'var(--ink-500)', whiteSpace: 'pre-line' }}>
              {review.comment ? `“${review.comment}”` : 'No written comment.'}
            </p>
          </div>

          {!review.can_edit && (
            <div className="small muted">
              Edit window (24h) has ended. You can still delete this review.
            </div>
          )}

          {mode === 'confirm_delete' ? (
            <div
              className="card col"
              style={{ gap: 10, background: '#FEF2F2', borderColor: '#FECACA', padding: 12 }}
            >
              <div className="small" style={{ color: '#991B1B', fontWeight: 700 }}>
                Are you sure you want to delete this review?
              </div>
              <div className="grid-2">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => setMode('view')}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={busy}
                  onClick={() => void confirmDelete()}
                >
                  {busy ? 'Deleting...' : 'Yes'}
                </button>
              </div>
            </div>
          ) : (
            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              {review.can_edit && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => {
                    setStars(review.rating);
                    setTags(review.tags || []);
                    setComment(review.comment || '');
                    setMode('edit');
                  }}
                >
                  <Edit3 size={14} /> Edit
                </button>
              )}
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={busy}
                onClick={() => setMode('confirm_delete')}
              >
                Delete
              </button>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
