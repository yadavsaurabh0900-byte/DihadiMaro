import React, { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Globe,
  Headphones,
  LogOut,
  Mail,
  MapPin,
  Phone,
  Star,
  UserCheck,
} from 'lucide-react';
import { apiFetch, getCached, resolveMediaUrl, setCached, uploadJobPhoto } from '../api/client';
import { Locale, Translations } from '../i18n/strings';
import { BookingItem, JobItem, UserMe } from '../types';
import {
  BottomSheet,
  ErrorBanner,
  PhoneVerifiedTag,
  RaviKisanIcon,
  UserAvatar,
} from '../components/UiKit';
import { ReviewCarousel } from './MyWork';

const SUPPORT_OPTIONS = {
  WORKER: [
    'Malik ne majdoori kam di',
    'Cigarette ya chai ya extras nahi mile',
    'Fraud kaam nikla',
    'Kaam kuch aur tha, karwaya kuch aur',
  ],
  HIRER: [
    'Majdoor bhag gaya',
    'Kaam adhura hai',
    'Majdoor wife leke bhag gaya',
    'Puri toli chai peene gayab ho gayi',
    'Late aaya / phone switch off',
  ],
};

export function ProfileSettings({
  user,
  t,
  locale,
  onToggleLocale,
  onUserUpdated,
  onLogout,
  onToast,
}: {
  user: UserMe;
  t: Translations;
  locale: Locale;
  onToggleLocale: (l: Locale) => void;
  onUserUpdated: (u: UserMe) => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
}) {
  const isWorker = user.role === 'WORKER';
  const fileRef = useRef<HTMLInputElement | null>(null);

  const currentPhoto = isWorker ? user.worker_profile?.photo_url : user.hirer_profile?.photo_url;
  const currentName = isWorker ? user.worker_profile?.display_name || '' : user.hirer_profile?.display_name || '';
  const currentEmail = isWorker ? user.worker_profile?.email || '' : user.hirer_profile?.email || '';
  const currentEmailVerified = isWorker
    ? Boolean(user.worker_profile?.email_verified)
    : Boolean(user.hirer_profile?.email_verified);

  const [name, setName] = useState(currentName);
  const [busy, setBusy] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Email verification (for BOTH Majdoor & Hirer!)
  const [contactPhone, setContactPhone] = useState(user.phone || '');
  const [email, setEmail] = useState(currentEmail || user.email || '');
  const [emailCode, setEmailCode] = useState('');
  const [emailStep, setEmailStep] = useState<'idle' | 'code'>('idle');
  const [devEmailCode, setDevEmailCode] = useState<string | null>(null);
  const [emailMsg, setEmailMsg] = useState<string | null>(null);

  // Support / Raise a Complaint sheet
  const [showSupport, setShowSupport] = useState(false);
  const [complaintReason, setComplaintReason] = useState(
    isWorker ? SUPPORT_OPTIONS.WORKER[0] : SUPPORT_OPTIONS.HIRER[0],
  );
  const [complaintDetails, setComplaintDetails] = useState('');
  const [complaintBusy, setComplaintBusy] = useState(false);

  // Task 5: Floating dynamic Pehchan sheet (Works Completed / Published & Received Reviews)
  const [showGraphDrawer, setShowGraphDrawer] = useState(false);
  const [graphBookings, setGraphBookings] = useState<BookingItem[]>([]);
  const [publishedJobs, setPublishedJobs] = useState<JobItem[]>([]);
  const [graphReviews, setGraphReviews] = useState<any[]>([]);
  const [graphSummary, setGraphSummary] = useState<any>(null);
  const [graphLoading, setGraphLoading] = useState(false);
  const [expandedWorkId, setExpandedWorkId] = useState<string | null>(null);

  // Refresh /me on Pehchan tab mount so ratings, completed counts, and reviews are always fresh
  useEffect(() => {
    apiFetch<UserMe>('/me')
      .then((fresh) => {
        onUserUpdated(fresh);
        setCached('me', fresh);
      })
      .catch(() => {});
  }, [onUserUpdated]);

  useEffect(() => {
    if (!showGraphDrawer) return;
    const cacheKey = isWorker ? `pehchan_worker_${user.id}` : `pehchan_hirer_${user.id}`;
    const cached = getCached<{ bookings?: BookingItem[]; jobs?: JobItem[]; reviews: any[]; summary?: any }>(cacheKey, 60 * 1000);
    if (cached) {
      if (isWorker && cached.bookings) setGraphBookings(cached.bookings);
      if (!isWorker && cached.jobs) setPublishedJobs(cached.jobs);
      setGraphReviews(cached.reviews || []);
      if (cached.summary) setGraphSummary(cached.summary);
      setGraphLoading(false);
    } else {
      setGraphLoading(true);
    }
    if (isWorker) {
      Promise.all([
        apiFetch<{ items: BookingItem[] }>('/me/bookings'),
        apiFetch<{ summary?: any; items: any[] }>(`/workers/${user.id}/reviews`),
      ])
        .then(([b, r]) => {
          setGraphBookings(b.items);
          setGraphReviews(r.items);
          if (r.summary) setGraphSummary(r.summary);
          setCached(cacheKey, { bookings: b.items, reviews: r.items, summary: r.summary });
        })
        .catch(() => {})
        .finally(() => setGraphLoading(false));
    } else {
      Promise.all([
        apiFetch<{ items: JobItem[] }>('/jobs/mine'),
        apiFetch<{ summary?: any; items: any[] }>(`/hirers/${user.id}/reviews`),
      ])
        .then(([j, r]) => {
          setPublishedJobs(j.items);
          setGraphReviews(r.items);
          if (r.summary) setGraphSummary(r.summary);
          setCached(cacheKey, { jobs: j.items, reviews: r.items, summary: r.summary });
        })
        .catch(() => {})
        .finally(() => setGraphLoading(false));
    }
  }, [showGraphDrawer, isWorker, user.id]);

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const uploaded = await uploadJobPhoto(file);
      if (isWorker) {
        const updated = await apiFetch<UserMe>('/me', {
          method: 'PATCH',
          body: JSON.stringify({ photo_url: uploaded.url }),
        });
        onUserUpdated(updated);
      } else {
        const updated = await apiFetch<UserMe>('/hirer-profile', {
          method: 'PATCH',
          body: JSON.stringify({ photo_url: uploaded.url }),
        });
        onUserUpdated(updated);
      }
      onToast('Profile photo updated!');
      localStorage.removeItem('hm_cache_feed');
      localStorage.removeItem('hm_cache_worker_work');
      localStorage.removeItem('hm_cache_hirer_work');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Name must be at least 2 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (isWorker) {
        const updated = await apiFetch<UserMe>('/me', {
          method: 'PATCH',
          body: JSON.stringify({ display_name: name.trim() }),
        });
        onUserUpdated(updated);
      } else {
        const updated = await apiFetch<UserMe>('/hirer-profile', {
          method: 'PATCH',
          body: JSON.stringify({ display_name: name.trim() }),
        });
        onUserUpdated(updated);
      }
      onToast('Name updated.');
      localStorage.removeItem('hm_cache_feed');
      localStorage.removeItem('hm_cache_worker_work');
      localStorage.removeItem('hm_cache_hirer_work');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function sendEmailVerify() {
    setError(null);
    setEmailMsg(null);
    try {
      const res = await apiFetch<{ dev_code?: string; message?: string }>('/profile/verify-email/request', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setEmailStep('code');
      setDevEmailCode(res.dev_code || null);
      setEmailMsg(res.message || null);
      if (res.dev_code) setEmailCode(res.dev_code);
      onToast(res.message || 'Verification code sent.');
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function saveContactPhone() {
    setError(null);
    try {
      const ep = isWorker ? '/me' : '/hirer-profile';
      const updated = await apiFetch<UserMe>(ep, {
        method: 'PATCH',
        body: JSON.stringify({ phone: contactPhone.trim() }),
      });
      onUserUpdated(updated);
      onToast('Contact phone saved.');
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function confirmEmailVerify() {
    setError(null);
    try {
      const updated = await apiFetch<UserMe>('/profile/verify-email/confirm', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), code: emailCode.trim() }),
      });
      onUserUpdated(updated);
      setEmailStep('idle');
      setDevEmailCode(null);
      onToast('Email verified!');
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function submitComplaint(e: React.FormEvent) {
    e.preventDefault();
    setComplaintBusy(true);
    try {
      await apiFetch('/reports', {
        method: 'POST',
        body: JSON.stringify({
          target_type: 'USER',
          target_id: user.id,
          reason: complaintReason,
          details: complaintDetails.trim() || `Support ticket from ${isWorker ? 'Majdoor' : 'Hirer'}`,
        }),
      });
      setShowSupport(false);
      setComplaintDetails('');
      onToast('Complaint submitted to DihadiMaro Support!');
    } catch (err: any) {
      onToast(err.message);
    } finally {
      setComplaintBusy(false);
    }
  }

  const complaintChoices = isWorker ? SUPPORT_OPTIONS.WORKER : SUPPORT_OPTIONS.HIRER;
  const ratingSummary = graphSummary || (isWorker ? user.worker_profile?.rating_summary : user.hirer_profile?.rating_summary);
  const completedList = graphBookings.filter((b) => b.status === 'COMPLETED');

  return (
    <div className="col" style={{ gap: 14 }}>
      {/* Pehchan Card: Tap photo to upload, tap right side to open Floating Dynamic Graph & Reviews */}
      <div className="card row" style={{ gap: 12, alignItems: 'center' }}>
        <div
          style={{ position: 'relative', cursor: 'pointer' }}
          onClick={() => fileRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter') fileRef.current?.click(); }}
          title={t.uploadPhotoHint}
        >
          <UserAvatar
            photoUrl={currentPhoto}
            name={currentName || 'User'}
            size={60}
            fallbackIcon={<RaviKisanIcon size={36} />}
          />
          <div
            style={{
              position: 'absolute',
              bottom: -2,
              right: -2,
              width: 22,
              height: 22,
              borderRadius: 99,
              background: 'var(--brand-teal)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '2px solid #fff',
            }}
          >
            <Camera size={11} />
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handlePhotoUpload}
            style={{ display: 'none' }}
          />
        </div>

        <div
          style={{ flex: 1, cursor: 'pointer' }}
          onClick={() => setShowGraphDrawer(true)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter') setShowGraphDrawer(true); }}
        >
          <div className="row-between">
            <div className="h2">{name || 'User'}</div>
            <ChevronRight size={20} color="var(--brand-teal)" />
          </div>
          <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
            <span className={`chip ${isWorker ? 'chip-teal' : 'chip-saffron'}`}>
              {ratingSummary && ratingSummary.review_count > 0 && ratingSummary.average_rating
                ? `★ ${Math.round(ratingSummary.average_rating)} Star ${isWorker ? t.majdoorBadge : t.hirerBadge}`
                : (isWorker ? t.majdoorBadge : t.hirerBadge)}
            </span>
            <PhoneVerifiedTag verified={user.phone_verified} />
          </div>
          <div className="small muted" style={{ marginTop: 4 }}>
            {uploadingPhoto ? t.loading : 'Tap name for Rating & Work Graph · Tap photo to change'}
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      {/* Edit Name (no numbering) */}
      <form onSubmit={saveName} className="card col" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <UserCheck size={18} color="var(--brand-teal)" />
          <h2 className="h3">{t.editName}</h2>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label={t.editName} />
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? '...' : t.save}
          </button>
        </div>
      </form>

      {/* Contact + Email for BOTH Majdoor & Hirer (no numbering) */}
      <div className="card col" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <Phone size={18} color="var(--brand-teal)" />
          <h2 className="h3">{t.contactLabel}</h2>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input
            type="tel"
            className="input"
            placeholder="10-digit contact phone (optional)"
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
          />
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void saveContactPhone()}>
            {t.save}
          </button>
        </div>

        <div className="col" style={{ gap: 8, marginTop: 4 }}>
          <div className="row-between">
            <span className="small" style={{ fontWeight: 700 }}>
              <Mail size={13} style={{ verticalAlign: 'middle' }} /> {t.verifyEmailLabel}
            </span>
            {currentEmailVerified && (
              <span className="chip chip-success">
                <CheckCircle2 size={11} /> Verified
              </span>
            )}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <input
              type="email"
              className="input"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void sendEmailVerify()}>
              Verify
            </button>
          </div>
          {emailStep === 'code' && (
            <div className="col" style={{ gap: 6 }}>
              {(emailMsg || devEmailCode) && (
                <div className="banner banner-warn small">
                  <span>
                    {emailMsg} {devEmailCode ? `Code: ${devEmailCode}` : ''}
                  </span>
                </div>
              )}
              <div className="row" style={{ gap: 8 }}>
                <input
                  className="input"
                  placeholder="Enter 6-digit code"
                  value={emailCode}
                  onChange={(e) => setEmailCode(e.target.value)}
                />
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void confirmEmailVerify()}>
                  Confirm
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Language Change (no numbering) */}
      <div className="card row-between">
        <div className="row" style={{ gap: 8 }}>
          <Globe size={18} color="var(--brand-teal)" />
          <div>
            <div className="h3">{t.languageLabel}</div>
            <div className="small muted">{locale === 'en' ? 'English' : 'हिन्दी'}</div>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onToggleLocale(locale === 'en' ? 'hi' : 'en')}
        >
          {t.switchLangBtn}
        </button>
      </div>

      {/* Support & Raise a Complaint */}
      <button type="button" className="btn btn-saffron btn-block" onClick={() => setShowSupport(true)}>
        <Headphones size={18} /> {t.supportBtn}
      </button>

      <button type="button" className="btn btn-secondary btn-block" onClick={onLogout}>
        <LogOut size={17} /> {t.logoutBtn}
      </button>

      {showGraphDrawer && (
        <BottomSheet title={`${name || 'User'} · ${t.pehchanTab}`} onClose={() => setShowGraphDrawer(false)}>
          <div className="col" style={{ gap: 14 }}>
            {/* Summary Header Card */}
            <div
              className="card col"
              style={{
                background: 'linear-gradient(135deg, #0F1E2E 0%, #163547 100%)',
                color: '#fff',
                border: 'none',
                gap: 14,
              }}
            >
              <div className="row" style={{ gap: 12, alignItems: 'center' }}>
                <UserAvatar
                  photoUrl={currentPhoto}
                  name={currentName || 'User'}
                  size={56}
                  fallbackIcon={<RaviKisanIcon size={34} />}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {currentName}
                  </div>
                  <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
                    <Star size={16} color="#F59E0B" fill="#F59E0B" />
                    <span style={{ fontSize: 15, fontWeight: 700 }}>
                      {ratingSummary && ratingSummary.review_count > 0 && ratingSummary.average_rating
                        ? `${Math.round(ratingSummary.average_rating)} Star ${isWorker ? t.majdoorBadge : t.hirerBadge}`
                        : (isWorker ? t.newWorker : t.newHirer)}
                    </span>
                    {ratingSummary && ratingSummary.review_count > 0 && ratingSummary.average_rating && (
                      <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.75)' }}>
                        ({ratingSummary.average_rating.toFixed(1)} · {ratingSummary.review_count} {ratingSummary.review_count === 1 ? 'review' : 'reviews'})
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    background: 'rgba(255,255,255,0.1)',
                    borderRadius: 12,
                    padding: '10px 12px',
                  }}
                >
                  <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.72)' }}>
                    {isWorker ? 'Works Completed' : 'Total Work Published'}
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>
                    {isWorker ? (ratingSummary?.completed_jobs ?? completedList.length) : publishedJobs.length}
                  </div>
                </div>
                <div
                  style={{
                    background: 'rgba(255,255,255,0.1)',
                    borderRadius: 12,
                    padding: '10px 12px',
                  }}
                >
                  <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.72)' }}>
                    Reviews Received
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>
                    {graphReviews.length}
                  </div>
                </div>
              </div>
            </div>

            {/* Interactive Work History Section */}
            <div className="col" style={{ gap: 8 }}>
              <div className="row-between">
                <span className="h3" style={{ fontSize: 14 }}>
                  <Briefcase size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  {isWorker ? 'Completed Work' : 'Published Work'}
                </span>
                <span className="small muted">
                  {isWorker ? `${completedList.length} total` : `${publishedJobs.length} total`}
                </span>
              </div>

              {graphLoading ? (
                <div className="banner banner-neutral small">Loading...</div>
              ) : isWorker ? (
                completedList.length === 0 ? (
                  <div className="banner banner-neutral small">
                    No completed work yet. Complete a job to build your Pehchan!
                  </div>
                ) : (
                  <div className="col" style={{ gap: 8, maxHeight: 220, overflowY: 'auto' }}>
                    {completedList.map((b) => {
                      const isOpen = expandedWorkId === b.id;
                      return (
                        <div
                          key={b.id}
                          className="card col"
                          style={{ padding: '10px 12px', gap: 6, cursor: 'pointer', background: '#faf9f5' }}
                          onClick={() => setExpandedWorkId(isOpen ? null : b.id)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => { if (e.key === 'Enter') setExpandedWorkId(isOpen ? null : b.id); }}
                        >
                          <div className="row-between" style={{ gap: 8 }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontWeight: 700, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {b.job_title}
                              </div>
                              <div className="small muted" style={{ fontSize: 11.5 }}>
                                <MapPin size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                                {b.approximate_area}
                              </div>
                            </div>
                            <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                              <span className="chip chip-teal" style={{ fontWeight: 700 }}>
                                ₹{b.final_wage}/day
                              </span>
                              {isOpen ? <ChevronUp size={16} color="#64748b" /> : <ChevronDown size={16} color="#64748b" />}
                            </div>
                          </div>
                          {isOpen && (
                            <div className="small muted" style={{ borderTop: '1px solid #e5e7eb', paddingTop: 6, display: 'flex', justifyContent: 'space-between' }}>
                              <span>Hirer: {b.hirer?.display_name || 'Hirer'}</span>
                              <span>Status: Completed</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                publishedJobs.length === 0 ? (
                  <div className="banner banner-neutral small">
                    No work published yet. Post a job from Kaam Dalo!
                  </div>
                ) : (
                  <div className="col" style={{ gap: 8, maxHeight: 220, overflowY: 'auto' }}>
                    {publishedJobs.map((j) => {
                      const isOpen = expandedWorkId === j.id;
                      return (
                        <div
                          key={j.id}
                          className="card col"
                          style={{ padding: '10px 12px', gap: 6, cursor: 'pointer', background: '#faf9f5' }}
                          onClick={() => setExpandedWorkId(isOpen ? null : j.id)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => { if (e.key === 'Enter') setExpandedWorkId(isOpen ? null : j.id); }}
                        >
                          <div className="row-between" style={{ gap: 8 }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontWeight: 700, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {j.title}
                              </div>
                              <div className="small muted" style={{ fontSize: 11.5 }}>
                                <MapPin size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                                {j.approximate_area}
                              </div>
                            </div>
                            <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                              <span className="chip chip-teal" style={{ fontWeight: 700 }}>
                                ₹{j.wage_per_day}/day
                              </span>
                              {isOpen ? <ChevronUp size={16} color="#64748b" /> : <ChevronDown size={16} color="#64748b" />}
                            </div>
                          </div>
                          {isOpen && (
                            <div className="small muted" style={{ borderTop: '1px solid #e5e7eb', paddingTop: 6, display: 'flex', justifyContent: 'space-between' }}>
                              <span>Workers: {j.workers_required - j.positions_remaining}/{j.workers_required} filled</span>
                              <span>Status: {j.status}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              )}
            </div>

            {/* Received Reviews Section */}
            {graphReviews.length > 0 ? (
              <ReviewCarousel
                reviews={graphReviews}
                title={isWorker ? 'Reviews Received' : 'Reviews Received (from Workers)'}
              />
            ) : (
              <div className="banner banner-neutral small">
                {isWorker
                  ? 'No reviews received yet. Complete work to receive Kaam Ki Rating!'
                  : 'No reviews received from workers yet. Workers can rate you after work completion.'}
              </div>
            )}
          </div>
        </BottomSheet>
      )}

      {showSupport && (
        <BottomSheet title={t.supportBtn} onClose={() => setShowSupport(false)}>
          <form onSubmit={submitComplaint} className="col" style={{ gap: 12 }}>
            <div className="col" style={{ gap: 8 }}>
              {complaintChoices.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  className={`select-chip saffron ${complaintReason === opt ? 'selected' : ''}`}
                  style={{ justifyContent: 'flex-start', borderRadius: 10, textAlign: 'left' }}
                  onClick={() => setComplaintReason(opt)}
                >
                  {opt}
                </button>
              ))}
            </div>
            <div className="field">
              <label htmlFor="support-details">Details (optional)</label>
              <textarea
                id="support-details"
                className="textarea"
                placeholder="Tell us what happened..."
                value={complaintDetails}
                onChange={(e) => setComplaintDetails(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-danger btn-block" disabled={complaintBusy}>
              {complaintBusy ? t.loading : 'Submit Complaint'}
            </button>
          </form>
        </BottomSheet>
      )}
    </div>
  );
}
