import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Clock,
  Copy,
  Flag,
  IndianRupee,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  Phone,
  Plus,
  RefreshCw,
  Send,
  Share2,
  ThumbsDown,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, getCached, newIdempotencyKey, resolveMediaUrl, setCached } from '../api/client';
import { formatDuration, Locale, Translations } from '../i18n/strings';
import { ExtraCode, JobItem, UserMe } from '../types';
import {
  BottomSheet,
  DirectPayNotice,
  EmptyState,
  ErrorBanner,
  JobSkeleton,
  PhoneVerifiedTag,
  RatingBadge,
  SafetyBanner,
  StatusChip,
  UserAvatar,
} from '../components/UiKit';

const EXTRAS_LIST: { code: ExtraCode; labelKey: keyof Translations }[] = [
  { code: 'CHAI', labelKey: 'extraChai' },
  { code: 'LUNCH', labelKey: 'extraLunch' },
  { code: 'DRINKING_WATER', labelKey: 'extraWater' },
  { code: 'TRANSPORT_ALLOWANCE', labelKey: 'extraTransport' },
  { code: 'VIMAL', labelKey: 'extraVimal' },
  { code: 'CIGARETTE', labelKey: 'extraCigarette' },
];

export function WorkerFeed({
  user,
  t,
  locale,
  onToast,
  onOpenMyWork,
}: {
  user: UserMe;
  t: Translations;
  locale: Locale;
  onToast: (msg: string) => void;
  onOpenMyWork: () => void;
}) {
  const [jobs, setJobs] = useState<JobItem[]>(() => getCached<JobItem[]>('feed') || []);
  const [loading, setLoading] = useState(() => !getCached<JobItem[]>('feed'));
  const [error, setError] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [detectedArea, setDetectedArea] = useState<string>('');
  const [sortBy, setSortBy] = useState<'nearby' | 'wage_desc'>('nearby');
  const [manualArea, setManualArea] = useState('');
  const [draftArea, setDraftArea] = useState('');
  const [validatingArea, setValidatingArea] = useState(false);
  const [locGranted, setLocGranted] = useState<boolean>(false);
  const [locPromptDismissed, setLocPromptDismissed] = useState<boolean>(() => localStorage.getItem('hadimart_loc_dismissed') === '1');
  const [showManualInput, setShowManualInput] = useState(false);

  const [selectedJob, setSelectedJob] = useState<JobItem | null>(null);
  const [groupSize, setGroupSize] = useState<number>(1);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const [bhaavJob, setBhaavJob] = useState<JobItem | null>(null);
  const [reportJob, setReportJob] = useState<JobItem | null>(null);
  const [shareModalJob, setShareModalJob] = useState<JobItem | null>(null);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    if (jobs.length === 0) setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('sort', sortBy);
      if (coords) {
        params.set('lat', String(coords.lat));
        params.set('lng', String(coords.lng));
      }
      if (manualArea.trim()) {
        params.set('area', manualArea.trim());
      }
      const res = await apiFetch<{ items: JobItem[] }>(`/jobs/nearby?${params.toString()}`);
      setJobs(res.items);
      if (!manualArea.trim() && sortBy === 'nearby') {
        setCached('feed', res.items);
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [coords, manualArea, sortBy]);

  const sortedJobs = useMemo(() => {
    const copy = [...jobs];
    if (sortBy === 'wage_desc') {
      copy.sort((a, b) => {
        if (b.wage_per_day !== a.wage_per_day) return b.wage_per_day - a.wage_per_day;
        return (a.distance_km ?? 999999) - (b.distance_km ?? 999999);
      });
    } else {
      const areaTokens = (manualArea.trim() || detectedArea || user.worker_profile?.service_area || '')
        .toLowerCase()
        .split(/[\s,/]+/)
        .filter((w) => w.length >= 3);
      const areaMatchScore = (job: JobItem) => {
        if (areaTokens.length === 0) return 0;
        const jobArea = (job.approximate_area || '').toLowerCase();
        return areaTokens.some((tok) => jobArea.includes(tok)) ? 1 : 0;
      };
      const effectiveDist = (job: JobItem) => {
        if (job.distance_km !== null && job.distance_km !== undefined) return job.distance_km;
        return areaMatchScore(job) ? 0.5 : 999999;
      };
      copy.sort((a, b) => effectiveDist(a) - effectiveDist(b));
    }
    return copy;
  }, [jobs, sortBy, manualArea, detectedArea, user.worker_profile?.service_area]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  // Open shared job link directly if user landed on /jobs/:id
  useEffect(() => {
    const match = window.location.pathname.match(/^\/jobs\/([^/]+)/);
    if (!match || jobs.length === 0) return;
    const found = jobs.find((j) => j.id === match[1]);
    if (found) {
      setSelectedJob(found);
      window.history.replaceState({}, '', '/');
    }
  }, [jobs]);

  // Ask location permission first before accessing GPS; if already granted, start syncing
  useEffect(() => {
    if (!navigator.geolocation) return;
    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((perm) => {
          if (perm.state === 'granted') {
            setLocGranted(true);
            setLocPromptDismissed(true);
          } else if (perm.state === 'prompt') {
            setLocGranted(false);
          }
          perm.onchange = () => {
            if (perm.state === 'granted') {
              setLocGranted(true);
              setLocPromptDismissed(true);
            }
          };
        })
        .catch(() => {
          // Permissions API unavailable — rely on prompt card
        });
    }
  }, []);

  // Always keep real device GPS synced once permission is granted
  useEffect(() => {
    if (!navigator.geolocation || !locGranted) return;
    let lastLat: number | null = null;
    let lastLng: number | null = null;
    let geocoded = false;
    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        const lat = Math.round(pos.coords.latitude * 1000) / 1000;
        const lng = Math.round(pos.coords.longitude * 1000) / 1000;
        const moved =
          lastLat === null ||
          lastLng === null ||
          Math.abs(lastLat - lat) > 0.002 ||
          Math.abs(lastLng - lng) > 0.002;
        if (moved) {
          lastLat = lat;
          lastLng = lng;
          setCoords({ lat, lng });
        }
        setLocPromptDismissed(true);
        if (geocoded && !moved) return;
        geocoded = true;
        try {
          const resp = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
            { signal: AbortSignal.timeout(4000) },
          );
          const geo = await resp.json();
          const addr = geo?.address || {};
          const parts = [addr.suburb || addr.neighbourhood || addr.road, addr.city || addr.town || addr.state].filter(Boolean);
          if (parts.length > 0) {
            setDetectedArea(parts.join(', '));
          }
        } catch {
          // keep saved area name
        }
      },
      () => {
        // GPS denied or unavailable — keep user's saved area or manual input
      },
      { enableHighAccuracy: true, maximumAge: 60000, timeout: 8000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [locGranted]);

  async function reverseGeocodeArea(lat: number, lng: number) {
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
        { signal: AbortSignal.timeout(4000) },
      );
      const geo = await resp.json();
      const addr = geo?.address || {};
      const parts = [addr.suburb || addr.neighbourhood || addr.road, addr.city || addr.town || addr.state].filter(Boolean);
      if (parts.length > 0) {
        setDetectedArea(parts.join(', '));
      }
    } catch {
      // keep saved area name
    }
  }

  function requestBrowserLocation() {
    if (!navigator.geolocation) {
      setShowManualInput(true);
      setLocPromptDismissed(true);
      onToast('Location unavailable — pick your area manually.');
      return;
    }
    onToast('Fetching live location...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 1000) / 1000;
        const lng = Math.round(pos.coords.longitude * 1000) / 1000;
        setManualArea('');
        setShowManualInput(false);
        setCoords({ lat, lng });
        setLocGranted(true);
        setLocPromptDismissed(true);
        localStorage.setItem('hadimart_loc_dismissed', '1');
        void reverseGeocodeArea(lat, lng);
        onToast('Live location updated!');
      },
      () => {
        setShowManualInput(true);
        setLocPromptDismissed(true);
        localStorage.setItem('hadimart_loc_dismissed', '1');
        onToast('Location denied — type your area manually.');
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  async function applyToJob(job: JobItem, count = 1) {
    setBusyJobId(job.id);
    try {
      const app = await apiFetch(`/jobs/${job.id}/applications`, {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
        body: JSON.stringify({ group_size: count }),
      });
      onToast(
        count > 1
          ? `Applied for ${count} workers! ${t.statusPending}`
          : `Applied! Status: ${t.statusPending}`,
      );
      setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, my_application: app as any } : j)));
      if (selectedJob?.id === job.id) {
        setSelectedJob({ ...selectedJob, my_application: app as any });
      }
    } catch (e: any) {
      onToast(e.message);
    } finally {
      setBusyJobId(null);
    }
  }

  async function dismissJob(job: JobItem) {
    const prevJobs = jobs;
    setJobs((prev) => prev.filter((j) => j.id !== job.id));
    if (selectedJob?.id === job.id) setSelectedJob(null);
    try {
      await apiFetch(`/jobs/${job.id}/not-interested`, { method: 'POST' });
      onToast('Hidden from your feed.');
    } catch (e: any) {
      setJobs(prevJobs);
      onToast(e.message);
    }
  }

  async function withdrawApp(job: JobItem) {
    if (!job.my_application) return;
    setBusyJobId(job.id);
    try {
      const updated = await apiFetch(`/applications/${job.my_application.id}/withdraw`, { method: 'POST' });
      onToast('Application withdrawn.');
      setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, my_application: updated as any } : j)));
      if (selectedJob?.id === job.id) setSelectedJob({ ...selectedJob, my_application: updated as any });
    } catch (e: any) {
      onToast(e.message);
    } finally {
      setBusyJobId(null);
    }
  }

  function buildSharePayload(job: JobItem) {
    const url = `${window.location.origin}${job.share_url}`;
    const dur = formatDuration(job.duration_value, job.duration_unit, locale);
    const shortDesc = job.description.length > 110 ? `${job.description.slice(0, 107)}...` : job.description;
    const text = `*${job.title}* — ₹${job.wage_per_day}/day (${dur})\n📍 ${job.approximate_area}\n${shortDesc}\n\nApply on DihadiMaro:`;
    const fullText = `${text}\n${url}`;
    return { url, text, fullText, shortDesc, dur };
  }

  async function copyShareText(value: string, label = 'Job link copied!') {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
        onToast(label);
        return;
      }
    } catch {
      // fall through to textarea copy
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      onToast(label);
    } catch {
      onToast('Could not copy automatically. Long press the link to copy.');
    }
  }

  async function shareJob(job: JobItem) {
    const { url, text } = buildSharePayload(job);
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${job.title} — ₹${job.wage_per_day}/day | DihadiMaro`,
          text,
          url,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    setShareModalJob(job);
  }

  return (
    <div className="col" style={{ gap: 12 }}>
      {!locPromptDismissed && (
        <div className="card col" style={{ borderColor: '#bce2db', background: '#f2fbf9', gap: 10 }}>
          <div className="row" style={{ gap: 10 }}>
            <Navigation size={18} color="var(--brand-teal)" />
            <div style={{ flex: 1 }}>
              <div className="h3">{t.locationPermissionTitle}</div>
              <div className="small muted">{t.locationPermissionDesc}</div>
            </div>
          </div>
          <div className="grid-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={requestBrowserLocation}>
              {t.allowLocation}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setLocPromptDismissed(true);
                setShowManualInput(true);
                localStorage.setItem('hadimart_loc_dismissed', '1');
              }}
            >
              {t.useManualArea}
            </button>
          </div>
        </div>
      )}

      {/* 2 Filter Pills: Nearby Area (default) & Dihadi High to Low */}
      <div className="tab-strip">
        <button
          type="button"
          className={`tab-btn ${sortBy === 'nearby' ? 'active' : ''}`}
          onClick={() => setSortBy('nearby')}
        >
          <MapPin size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
          {t.filterNearby}
        </button>
        <button
          type="button"
          className={`tab-btn ${sortBy === 'wage_desc' ? 'active' : ''}`}
          onClick={() => setSortBy('wage_desc')}
        >
          <IndianRupee size={13} style={{ verticalAlign: 'middle', marginRight: 3 }} />
          {t.filterHighToLow}
        </button>
      </div>

      <div className="row-between">
        <div className="row" style={{ gap: 6, color: 'var(--ink-700)' }}>
          <MapPin size={15} />
          <span className="small" style={{ fontWeight: 700 }}>
            {manualArea.trim() || detectedArea || user.worker_profile?.service_area || 'Tap Area to set location'}
          </span>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={requestBrowserLocation}>
            <Navigation size={13} /> Area
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: '0 8px', minHeight: 36, fontSize: 12 }}
            onClick={() => setShowManualInput((v) => !v)}
          >
            Edit
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-dark"
            style={{ width: 40, height: 40, minWidth: 40, minHeight: 40 }}
            onClick={() => void loadJobs()}
            aria-label="Refresh jobs"
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {showManualInput && (
        <div className="card row" style={{ padding: 10, gap: 8 }}>
          <input
            type="text"
            className="input"
            style={{ minHeight: 42, flex: 1 }}
            placeholder="Type area (e.g. Andheri, Mumbai)"
            value={draftArea}
            onChange={(e) => setDraftArea(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={validatingArea || draftArea.trim().length < 2}
            onClick={async () => {
              const q = draftArea.trim();
              if (q.length < 2) return;
              setValidatingArea(true);
              try {
                const resp = await fetch(
                  `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in&q=${encodeURIComponent(q)}`,
                  { signal: AbortSignal.timeout(5000) },
                );
                const results = await resp.json();
                if (!Array.isArray(results) || results.length === 0) {
                  onToast('Please enter a valid area or city name (e.g. Andheri, Mumbai).');
                  return;
                }
                const place = results[0];
                const lat = Number(place.lat);
                const lon = Number(place.lon);
                const label = (place.display_name || q).split(',').slice(0, 2).join(',').trim();
                setManualArea(label || q);
                setDraftArea(label || q);
                if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
                  setCoords({ lat, lng: lon });
                }
                setShowManualInput(false);
                onToast(`Location updated to ${label || q}`);
              } catch {
                onToast('Could not verify address. Check internet and try again.');
              } finally {
                setValidatingArea(false);
              }
            }}
          >
            {validatingArea ? '...' : t.save}
          </button>
          {(draftArea || manualArea) && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setDraftArea('');
                setManualArea('');
              }}
            >
              Clear
            </button>
          )}
        </div>
      )}

      {error && <ErrorBanner message={error} onRetry={() => void loadJobs()} retryLabel={t.retry} />}

      {loading ? (
        <>
          <JobSkeleton />
          <JobSkeleton />
          <JobSkeleton />
        </>
      ) : jobs.length === 0 ? (
        <EmptyState
          icon={<Briefcase size={24} />}
          title={t.noJobsTitle}
          desc={t.noJobsDesc}
          action={
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setManualArea(''); void loadJobs(); }}>
              {t.retry}
            </button>
          }
        />
      ) : (
        sortedJobs.map((job) => {
          const applied =
            job.my_application &&
            ['PENDING', 'ACCEPTED_AWAITING_CONFIRM', 'CONFIRMED'].includes(job.my_application.status);
          return (
            <article key={job.id} className="card col" style={{ gap: 10 }}>
              <div
                onClick={() => {
                  setGroupSize(1);
                  setSelectedJob(job);
                }}
                style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 8 }}
              >
                <div className="row-between" style={{ alignItems: 'center', gap: 8 }}>
                  <div className="row" style={{ gap: 8, minWidth: 0, flex: 1 }}>
                    <UserAvatar photoUrl={job.hirer_photo_url} name={job.hirer_name} size={30} />
                    <span className="small" style={{ fontWeight: 700, color: 'var(--ink-900)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {job.hirer_name}
                    </span>
                  </div>
                  <span className={`chip ${(job.workers_required > 5 || job.hirer_type === 'CONTRACTOR') ? 'chip-saffron' : 'chip-teal'}`}>
                    {(job.workers_required > 5 || job.hirer_type === 'CONTRACTOR') ? t.contractorBadge : t.hirerBadge}
                  </span>
                </div>

                <div>
                  <h3 className="h3">{job.title}</h3>
                  <div className="row wrap small muted" style={{ gap: 6, marginTop: 3 }}>
                    <span className="row" style={{ gap: 3 }}>
                      <MapPin size={13} /> {job.approximate_area}
                    </span>
                    {job.distance_label && <span>· {job.distance_label}</span>}
                  </div>
                </div>

                {job.preferred_region && job.preferred_region !== 'Any' && (
                  <div>
                    <span className="chip chip-saffron">Preferred: {job.preferred_region}</span>
                  </div>
                )}

                <div className="row-between" style={{ background: 'var(--surface-bg)', padding: '10px 12px', borderRadius: 10 }}>
                  <div>
                    <div className="wage-hero">
                      <IndianRupee size={18} strokeWidth={2.5} />
                      <span className="wage-amount">{job.wage_per_day}</span>
                      <span className="wage-unit">/day</span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--ink-500)', fontWeight: 500 }}>
                      {t.rozKiMazdoori}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="row small" style={{ justifyContent: 'flex-end', fontWeight: 700, gap: 4 }}>
                      <Users size={13} /> {job.positions_remaining}/{job.workers_required} left
                    </div>
                    <div className="row small muted" style={{ justifyContent: 'flex-end', gap: 4, marginTop: 2 }}>
                      <Clock size={12} /> {formatDuration(job.duration_value, job.duration_unit, locale)}
                    </div>
                  </div>
                </div>
              </div>

              {applied ? (
                <div className="row-between wrap" style={{ gap: 8 }}>
                  <div className="row wrap" style={{ gap: 6 }}>
                    <StatusChip status={job.my_application!.status} t={t} />
                    {(job.my_application!.group_size || 1) > 1 && (
                      <span className="chip chip-teal">
                        {job.my_application!.group_size} workers
                      </span>
                    )}
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    {job.my_application!.status === 'PENDING' && !job.my_application!.active_counter_offer && (
                      <button type="button" className="btn btn-saffron btn-sm" onClick={() => setBhaavJob(job)}>
                        {t.bhaavLagao}
                      </button>
                    )}
                    {['PENDING', 'ACCEPTED_AWAITING_CONFIRM'].includes(job.my_application!.status) && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busyJobId === job.id}
                        onClick={() => void withdrawApp(job)}
                      >
                        {t.withdraw}
                      </button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenMyWork}>
                      {t.dihadiGraph}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid-2">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busyJobId === job.id}
                    onClick={() => void dismissJob(job)}
                  >
                    <ThumbsDown size={16} /> {t.notInterested}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busyJobId === job.id}
                    onClick={() => void applyToJob(job, 1)}
                  >
                    {t.accept}
                  </button>
                </div>
              )}
            </article>
          );
        })
      )}

      {/* Job Detail Bottom Sheet: Photos + Full Description + Bringing Friends */}
      {selectedJob && (
        <BottomSheet title={selectedJob.title} onClose={() => setSelectedJob(null)}>
          <div className="row wrap" style={{ gap: 6 }}>
            <span className={`chip ${(selectedJob.workers_required > 5 || selectedJob.hirer_type === 'CONTRACTOR') ? 'chip-saffron' : 'chip-teal'}`}>
              {(selectedJob.workers_required > 5 || selectedJob.hirer_type === 'CONTRACTOR') ? t.contractorBadge : t.hirerBadge}
            </span>
            {selectedJob.preferred_region && selectedJob.preferred_region !== 'Any' && (
              <span className="chip chip-saffron">Preferred: {selectedJob.preferred_region}</span>
            )}
            <PhoneVerifiedTag verified={selectedJob.hirer_phone_verified} />
            <RatingBadge rating={selectedJob.hirer_rating} fallbackLabel={t.newHirer} />
          </div>

          {selectedJob.photos.length > 0 ? (
            <div className="photo-strip">
              {selectedJob.photos.map((p) => (
                <img
                  key={p.id}
                  src={resolveMediaUrl(p.url)}
                  alt="Worksite"
                  className="photo-thumb"
                  style={{ width: 140, height: 105, cursor: 'pointer' }}
                  onClick={() => setPreviewPhoto(resolveMediaUrl(p.url))}
                />
              ))}
            </div>
          ) : (
            <div className="banner banner-neutral small">No worksite photos attached.</div>
          )}

          <div>
            <div className="h3" style={{ marginBottom: 4 }}>{t.workDescLabel}</div>
            <p style={{ margin: 0, fontSize: 14.5, color: 'var(--ink-700)', whiteSpace: 'pre-line' }}>
              {selectedJob.description}
            </p>
          </div>

          <div className="card" style={{ background: 'var(--surface-bg)', padding: 12 }}>
            <div className="row-between">
              <div>
                <div className="small muted">{t.rozKiMazdoori}</div>
                <div className="wage-amount">₹{selectedJob.wage_per_day}<span className="wage-unit"> /day</span></div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="small muted">{t.durationLabel}</div>
                <div className="h3">{formatDuration(selectedJob.duration_value, selectedJob.duration_unit, locale)}</div>
              </div>
            </div>
            <div className="divider" style={{ margin: '8px 0' }} />
            <div className="row-between small">
              <span><strong>Area:</strong> {selectedJob.approximate_area} {selectedJob.distance_label ? `(${selectedJob.distance_label})` : ''}</span>
              <span><strong>{selectedJob.positions_remaining}</strong> / {selectedJob.workers_required} open</span>
            </div>
          </div>

          <SafetyBanner text={`${t.safetyBanner} ${t.locationPrivacyPre}`} />

          {!selectedJob.my_application || ['REJECTED', 'WITHDRAWN', 'EXPIRED'].includes(selectedJob.my_application.status) ? (
            <div className="col" style={{ gap: 10 }}>
              {/* Bringing Friends Along selector when multiple positions are open */}
              {selectedJob.positions_remaining > 1 && (
                <div className="card col" style={{ gap: 8, background: '#fdfcf9', padding: 12 }}>
                  <div className="h3" style={{ fontSize: 13.5 }}>{t.bringingFriendsLabel}</div>
                  <div className="small muted">{t.bringingGroupNote}</div>
                  <div className="row-between">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setGroupSize((g) => Math.max(1, g - 1))}
                    >
                      <Minus size={15} />
                    </button>
                    <span className="h2">
                      {groupSize === 1 ? t.justMe : `${groupSize} workers (You + ${groupSize - 1})`}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setGroupSize((g) => Math.min(selectedJob.positions_remaining, g + 1))}
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                className="btn btn-primary btn-block"
                disabled={busyJobId === selectedJob.id}
                onClick={() => void applyToJob(selectedJob, groupSize)}
              >
                {t.applyNow} · ₹{selectedJob.wage_per_day}/day{groupSize > 1 ? ` × ${groupSize}` : ''}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-block"
                disabled={busyJobId === selectedJob.id}
                onClick={() => void dismissJob(selectedJob)}
              >
                {t.notInterested}
              </button>
            </div>
          ) : (
            <div className="col" style={{ gap: 8 }}>
              <div className="row-between">
                <StatusChip status={selectedJob.my_application.status} t={t} />
                {(selectedJob.my_application.group_size || 1) > 1 && (
                  <span className="chip chip-teal">
                    {selectedJob.my_application.group_size} workers
                  </span>
                )}
              </div>
              <div className="row wrap" style={{ gap: 8 }}>
                {selectedJob.my_application.status === 'PENDING' && !selectedJob.my_application.active_counter_offer && (
                  <button
                    type="button"
                    className="btn btn-saffron"
                    style={{ flex: 1 }}
                    onClick={() => {
                      const j = selectedJob;
                      setSelectedJob(null);
                      setBhaavJob(j);
                    }}
                  >
                    {t.bhaavLagao}
                  </button>
                )}
                {['PENDING', 'ACCEPTED_AWAITING_CONFIRM'].includes(selectedJob.my_application.status) && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ flex: 1 }}
                    disabled={busyJobId === selectedJob.id}
                    onClick={() => void withdrawApp(selectedJob)}
                  >
                    {t.withdraw}
                  </button>
                )}
              </div>
            </div>
          )}

      <div className="row-between">
            {selectedJob.hirer_phone && (
              <a href={`tel:${selectedJob.hirer_phone}`} className="btn btn-secondary btn-sm">
                <Phone size={14} /> Call Hirer
              </a>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void shareJob(selectedJob)}>
              <Share2 size={15} /> {t.shareJob}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ color: 'var(--error)' }}
              onClick={() => {
                setReportJob(selectedJob);
                setSelectedJob(null);
              }}
            >
              <Flag size={15} /> {t.report}
            </button>
          </div>
        </BottomSheet>
      )}

      {/* Bhaav Lagao Sheet */}
      {bhaavJob && bhaavJob.my_application && (
        <BhaavLagaoSheet
          job={bhaavJob}
          t={t}
          onClose={() => setBhaavJob(null)}
          onSubmitted={async () => {
            setBhaavJob(null);
            onToast('Bhaav Lagao request sent!');
            await loadJobs();
          }}
        />
      )}

      {reportJob && (
        <ReportSheet
          targetType="JOB"
          targetId={reportJob.id}
          title={`${t.report}: ${reportJob.title}`}
          onClose={() => setReportJob(null)}
          onSubmitted={() => {
            setReportJob(null);
            onToast('Report submitted for safety review.');
          }}
        />
      )}

      {shareModalJob && (() => {
        const { url, text, fullText, shortDesc, dur } = buildSharePayload(shareModalJob);
        return (
          <BottomSheet title="Sharing link" onClose={() => setShareModalJob(null)}>
            <div className="col" style={{ gap: 14 }}>
              {/* Rich Preview Card (like WhatsApp link preview) */}
              <div
                className="card col"
                style={{
                  background: '#0F1E2E',
                  color: '#fff',
                  border: 'none',
                  gap: 6,
                  padding: 14,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 15 }}>
                  {shareModalJob.title} — ₹{shareModalJob.wage_per_day}/day
                </div>
                <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.78)', lineHeight: 1.4 }}>
                  {shareModalJob.approximate_area} · {dur} · {shortDesc}
                </div>
                <div
                  className="row-between"
                  style={{
                    marginTop: 6,
                    background: 'rgba(255,255,255,0.1)',
                    borderRadius: 10,
                    padding: '8px 10px',
                    gap: 8,
                  }}
                >
                  <span
                    style={{
                      fontSize: 12,
                      color: '#60A5FA',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      flex: 1,
                    }}
                  >
                    {url}
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 32, height: 32, background: 'rgba(255,255,255,0.15)' }}
                    onClick={() => void copyShareText(url, 'Job link copied!')}
                    aria-label="Copy link"
                  >
                    <Copy size={15} color="#fff" />
                  </button>
                </div>
              </div>

              {/* Share targets grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: 10,
                  textAlign: 'center',
                }}
              >
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(fullText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="col"
                  style={{ alignItems: 'center', gap: 6, textDecoration: 'none', color: 'var(--ink-900)' }}
                >
                  <span
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 14,
                      background: '#25D366',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <MessageCircle size={24} color="#fff" />
                  </span>
                  <span className="small" style={{ fontSize: 11.5, fontWeight: 600 }}>WhatsApp</span>
                </a>

                <a
                  href={`sms:?body=${encodeURIComponent(fullText)}`}
                  className="col"
                  style={{ alignItems: 'center', gap: 6, textDecoration: 'none', color: 'var(--ink-900)' }}
                >
                  <span
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 14,
                      background: '#3B82F6',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <MessageCircle size={24} color="#fff" />
                  </span>
                  <span className="small" style={{ fontSize: 11.5, fontWeight: 600 }}>Messages</span>
                </a>

                <a
                  href={`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="col"
                  style={{ alignItems: 'center', gap: 6, textDecoration: 'none', color: 'var(--ink-900)' }}
                >
                  <span
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 14,
                      background: '#0088CC',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <Send size={22} color="#fff" />
                  </span>
                  <span className="small" style={{ fontSize: 11.5, fontWeight: 600 }}>Telegram</span>
                </a>

                <button
                  type="button"
                  onClick={() => {
                    void copyShareText(fullText, 'Job details & link copied!');
                    setShareModalJob(null);
                  }}
                  className="col"
                  style={{
                    alignItems: 'center',
                    gap: 6,
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    color: 'var(--ink-900)',
                  }}
                >
                  <span
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 14,
                      background: '#1E293B',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <Copy size={22} color="#fff" />
                  </span>
                  <span className="small" style={{ fontSize: 11.5, fontWeight: 600 }}>Copy All</span>
                </button>
              </div>
            </div>
          </BottomSheet>
        );
      })()}

      {previewPhoto && (
        <div
          className="sheet-overlay"
          style={{ alignItems: 'center', padding: 16 }}
          onClick={() => setPreviewPhoto(null)}
        >
          <div style={{ position: 'relative', maxWidth: 420, width: '100%' }} onClick={(e) => e.stopPropagation()}>
            <img
              src={resolveMediaUrl(previewPhoto)}
              alt="Preview"
              style={{ width: '100%', maxHeight: '75dvh', objectFit: 'contain', borderRadius: 14, background: '#000' }}
            />
            <button
              type="button"
              className="icon-btn"
              onClick={() => setPreviewPhoto(null)}
              aria-label={t.close}
              style={{ position: 'absolute', top: 10, right: 10, background: 'rgba(15,30,46,0.85)' }}
            >
              <X size={20} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function BhaavLagaoSheet({
  job,
  t,
  onClose,
  onSubmitted,
}: {
  job: JobItem;
  t: Translations;
  onClose: () => void;
  onSubmitted: () => Promise<void>;
}) {
  const maxIncrease = Math.min(300, Math.max(10, Math.floor((job.wage_per_day * 50) / 100 / 10) * 10));
  const [increase, setIncrease] = useState(0);
  const [extras, setExtras] = useState<ExtraCode[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestedTotal = job.wage_per_day + increase;
  const groupCount = job.my_application?.group_size || 1;

  function toggleExtra(code: ExtraCode) {
    setExtras((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  }

  async function submit() {
    if (!job.my_application) return;
    if (increase === 0 && extras.length === 0) {
      setError('Increase the daily wage or pick at least one extra.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/applications/${job.my_application.id}/counteroffers`, {
        method: 'POST',
        idempotencyKey: newIdempotencyKey(),
        body: JSON.stringify({ requested_wage: requestedTotal, extras }),
      });
      await onSubmitted();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet title={t.bhaavLagao} onClose={onClose}>
      <p className="small muted" style={{ margin: 0 }}>{t.bhaavLagaoHelper}</p>
      {error && <ErrorBanner message={error} />}

      <div className="card" style={{ background: 'var(--accent-saffron-soft)', borderColor: '#f2ccb2', textAlign: 'center' }}>
        <div className="small muted">
          Offered ₹{job.wage_per_day}/day{groupCount > 1 ? ` · For ${groupCount} workers` : ''}
        </div>
        <div style={{ fontSize: 30, fontWeight: 700, color: '#9c430e', marginTop: 2 }}>
          ₹{requestedTotal}<span style={{ fontSize: 15, fontWeight: 500 }}>/day</span>
        </div>
        <div className="small" style={{ color: '#9c430e', fontWeight: 700 }}>
          {increase > 0 ? `+₹${increase} above offered wage` : 'Same wage as offered'}
        </div>
      </div>

      <div className="col" style={{ gap: 8 }}>
      <div className="row-between">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIncrease((v) => Math.max(0, v - 10))}>
            <Minus size={16} /> ₹10
          </button>
          <span className="small muted">Step ₹10 · Max +₹{maxIncrease}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIncrease((v) => Math.min(maxIncrease, v + 10))}>
            <Plus size={16} /> ₹10
          </button>
        </div>

        <input
          type="range"
          className="bhaav-slider"
          min={0}
          max={maxIncrease}
          step={10}
          value={increase}
          onChange={(e) => setIncrease(Number(e.target.value))}
          aria-label="Counteroffer increase slider"
        />

        <div className="row wrap" style={{ gap: 8 }}>
          {[20, 50, 100].filter((c) => c <= maxIncrease).map((chip) => (
            <button
              key={chip}
              type="button"
              className={`select-chip saffron ${increase === chip ? 'selected' : ''}`}
              onClick={() => setIncrease(chip)}
            >
              +₹{chip}
            </button>
          ))}
        </div>
      </div>

      <div className="col" style={{ gap: 8 }}>
        <div className="h3">Optional extras</div>
        <div className="row wrap" style={{ gap: 8 }}>
          {EXTRAS_LIST.map((ex) => (
            <button
              key={ex.code}
              type="button"
              className={`select-chip saffron ${extras.includes(ex.code) ? 'selected' : ''}`}
              onClick={() => toggleExtra(ex.code)}
            >
              {t[ex.labelKey]}
            </button>
          ))}
        </div>
      </div>

      <button type="button" className="btn btn-saffron btn-block" disabled={busy} onClick={() => void submit()}>
        {busy ? t.loading : `${t.sendOffer} · ₹${requestedTotal}/day`}
      </button>
    </BottomSheet>
  );
}

export function ReportSheet({
  targetType,
  targetId,
  title,
  onClose,
  onSubmitted,
}: {
  targetType: 'JOB' | 'USER' | 'REVIEW';
  targetId: string;
  title: string;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [reason, setReason] = useState('Misleading listing');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reasons = [
    'Misleading listing',
    'Non-payment / wage dispute',
    'Unsafe work condition',
    'Harassment or abuse',
    'Fake / spam account',
  ];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/reports', {
        method: 'POST',
        body: JSON.stringify({ target_type: targetType, target_id: targetId, reason, details }),
      });
      onSubmitted();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet title={title} onClose={onClose}>
      <form onSubmit={submit} className="col" style={{ gap: 12 }}>
        {error && <ErrorBanner message={error} />}
        <div className="field">
          <label htmlFor="report-reason">Reason</label>
          <select id="report-reason" className="select" value={reason} onChange={(e) => setReason(e.target.value)}>
            {reasons.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="report-details">Details (optional)</label>
          <textarea
            id="report-details"
            className="textarea"
            placeholder="Describe what happened clearly..."
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-danger btn-block" disabled={busy}>
          {busy ? 'Submitting...' : 'Submit Safety Report'}
        </button>
      </form>
    </BottomSheet>
  );
}
