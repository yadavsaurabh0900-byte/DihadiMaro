import React, { useEffect, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Camera, CheckCircle2, Info, MapPin, Mic, MicOff, Trash2, X } from 'lucide-react';

const NativeSpeech = registerPlugin<{
  listen: () => Promise<{ text: string }>;
  stop: () => Promise<void>;
}>('NativeSpeech');
import { apiFetch, resolveMediaUrl, uploadJobPhoto } from '../api/client';
import { Translations } from '../i18n/strings';
import { DurationUnit, UserMe } from '../types';
import { DirectPayNotice, ErrorBanner } from '../components/UiKit';

const LEGACY_DRAFT_KEY = 'hadimart_job_draft_v1';
const getDraftKey = (userId: string) => `hadimart_job_draft_${userId}`;

interface UploadedPhoto {
  id: string;
  url: string;
}

export function HirerPostJob({
  user,
  t,
  onToast,
  onCreated,
}: {
  user: UserMe;
  t: Translations;
  onToast: (msg: string) => void;
  onCreated: () => void;
}) {
  const maxWorkers = 100;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const [workersRequired, setWorkersRequired] = useState('1');
  const [durationValue, setDurationValue] = useState('1');
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('DAYS');
  const [wagePerDay, setWagePerDay] = useState('700');
  const [preferredRegion, setPreferredRegion] = useState('Any');
  const [contactInfo, setContactInfo] = useState(
    user.phone || user.email || user.hirer_profile?.email || '',
  );
  const [approximateArea, setApproximateArea] = useState(user.hirer_profile?.service_area || '');
  const [exactAddress, setExactAddress] = useState('');
  const [coords, setCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: user.hirer_profile?.area_lat ?? null,
    lng: user.hirer_profile?.area_lng ?? null,
  });

  const [fetchingGps, setFetchingGps] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = React.useRef<any>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);

  const draftKey = getDraftKey(user.id);

  useEffect(() => {
    try {
      // Remove legacy shared draft key so old photos never leak across hirer accounts
      localStorage.removeItem(LEGACY_DRAFT_KEY);
      const raw = sessionStorage.getItem(draftKey);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d.title || d.description || (Array.isArray(d.photos) && d.photos.length > 0)) {
        setTitle(d.title || '');
        setDescription(d.description || '');
        setWorkersRequired(d.workersRequired || '1');
        setDurationValue(d.durationValue || '1');
        setDurationUnit(d.durationUnit || 'DAYS');
        setWagePerDay(d.wagePerDay || '700');
        if (d.preferredRegion) setPreferredRegion(d.preferredRegion);
        if (Array.isArray(d.photos)) setPhotos(d.photos);
        setApproximateArea(d.approximateArea || user.hirer_profile?.service_area || '');
        setExactAddress(d.exactAddress || '');
        setDraftRestored(true);
      }
    } catch {
      // ignore
    }
  }, [draftKey, user.hirer_profile?.service_area]);

  useEffect(() => {
    if (!title && !description && !exactAddress && photos.length === 0) return;
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({
          title,
          description,
          workersRequired,
          durationValue,
          durationUnit,
          wagePerDay,
          preferredRegion,
          photos,
          approximateArea,
          exactAddress,
        }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [draftKey, title, description, workersRequired, durationValue, durationUnit, wagePerDay, preferredRegion, photos, approximateArea, exactAddress]);

  async function startVoiceDescription() {
    if (Capacitor.isNativePlatform()) {
      if (listening) {
        setListening(false);
        void NativeSpeech.stop().catch(() => {});
        return;
      }
      setListening(true);
      try {
        const res = await NativeSpeech.listen();
        const transcript = (res?.text || '').trim();
        if (transcript) {
          setDescription((prev) => (prev ? `${prev} ${transcript}` : transcript).slice(0, 1000));
          onToast('Voice added to description!');
        }
      } catch (err: any) {
        const msg = err?.message || '';
        if (msg && msg !== 'Cancelled') {
          onToast(msg);
        }
      } finally {
        setListening(false);
      }
      return;
    }

    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }
    if (!window.isSecureContext) {
      onToast('Voice mic requires HTTPS on phone (blocked on plain http://). Type or use HTTPS.');
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      onToast('Voice input is not supported in this browser.');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = navigator.language && navigator.language.startsWith('hi') ? 'hi-IN' : 'en-IN';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      recRef.current = rec;
      setListening(true);
      let finalChunk = '';
      rec.onresult = (event: any) => {
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          if (event.results[i].isFinal) {
            finalChunk += `${event.results[i][0]?.transcript || ''} `;
          }
        }
        const cleaned = finalChunk.trim();
        if (cleaned) {
          setDescription((prev) => (prev ? `${prev} ${cleaned}` : cleaned).slice(0, 1000));
          finalChunk = '';
          onToast('Voice added to description!');
        }
      };
      rec.onerror = (ev: any) => {
        setListening(false);
        const code = ev?.error;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          onToast('Mic permission denied — allow microphone in browser settings.');
        } else if (code === 'audio-capture') {
          onToast('No microphone detected on this device.');
        } else if (code === 'network') {
          onToast('Speech service unavailable on this browser/network — please type.');
        } else if (code === 'no-speech') {
          onToast('No speech heard — tap Speak and talk clearly.');
        } else {
          onToast('Voice input unavailable — please type description.');
        }
      };
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
      onToast('Could not start microphone.');
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    if (photos.length + files.length > 5) {
      setError('Maximum 5 worksite photos allowed.');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      for (const file of files) {
        const uploaded = await uploadJobPhoto(file);
        setPhotos((prev) => [...prev, uploaded]);
      }
      onToast('Photo uploaded! Tap photo to preview.');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  function pinCurrentLocation() {
    const fallbackByIp = async () => {
      try {
        const res = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(3000) });
        const data = await res.json();
        if (data?.city) {
          const area = `${data.city}${data.region ? `, ${data.region}` : ''}`;
          setApproximateArea(area);
          if (!exactAddress) setExactAddress(`${area} (Near ${data.postal || 'city center'})`);
          if (data.latitude && data.longitude) {
            setCoords({ lat: Number(data.latitude), lng: Number(data.longitude) });
          }
          onToast('Approximate location fetched automatically!');
        } else {
          onToast('Could not detect location — please type area.');
        }
      } catch {
        onToast('Could not read GPS — please enter area manually.');
      } finally {
        setFetchingGps(false);
      }
    };

    if (!navigator.geolocation) {
      setFetchingGps(true);
      void fallbackByIp();
      return;
    }
    setFetchingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setCoords({ lat, lng });
        try {
          const resp = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
          );
          const geo = await resp.json();
          const addr = geo?.address || {};
          const areaParts = [
            addr.suburb || addr.neighbourhood || addr.road,
            addr.city || addr.town || addr.state_district || addr.state,
          ].filter(Boolean);
          setApproximateArea(
            areaParts.length > 0 ? areaParts.join(', ').slice(0, 130) : `GPS (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
          );
          setExactAddress(
            geo?.display_name ? String(geo.display_name).slice(0, 380) : `GPS Pin: ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          );
          onToast('Location fetched from Phone GPS!');
        } catch {
          setApproximateArea(`GPS (${lat.toFixed(3)}, ${lng.toFixed(3)})`);
          setExactAddress(`GPS Pin: ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
          onToast('GPS coordinates fetched!');
        } finally {
          setFetchingGps(false);
        }
      },
      () => {
        void fallbackByIp();
      },
      { timeout: 6000 },
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (title.trim().length < 2 || title.trim().length > 60) {
      setError('Work Title must be between 2 and 60 characters.');
      return;
    }
    if (description.trim().length < 10 || description.trim().length > 1000) {
      setError('Work Description must be between 10 and 1,000 characters.');
      return;
    }
    const workers = parseInt(workersRequired, 10);
    if (!workers || workers < 1 || workers > maxWorkers) {
      setError(`Workers Required must be between 1 and ${maxWorkers}.`);
      return;
    }
    const dur = parseInt(durationValue, 10);
    if (!dur || dur < 1) {
      setError('Enter a valid work duration.');
      return;
    }
    const wage = parseInt(wagePerDay, 10);
    if (!wage || wage < 100 || wage > 10000) {
      setError('Roz Ki Mazdoori must be between ₹100 and ₹10,000 per worker per day.');
      return;
    }
    if (approximateArea.trim().length < 2) {
      setError('Enter an approximate area/locality.');
      return;
    }
    if (exactAddress.trim().length < 4) {
      setError('Enter the exact worksite address.');
      return;
    }

    setBusy(true);
    try {
      await apiFetch('/jobs', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          media_ids: photos.map((p) => p.id),
          workers_required: workers,
          duration_value: dur,
          duration_unit: durationUnit,
          wage_per_day: wage,
          preferred_region: preferredRegion,
          contact_info: contactInfo.trim() || undefined,
          approximate_area: approximateArea.trim(),
          exact_address: exactAddress.trim(),
          lat: coords.lat,
          lng: coords.lng,
          publish: true,
        }),
      });
      sessionStorage.removeItem(draftKey);
      localStorage.removeItem(LEGACY_DRAFT_KEY);
      setTitle('');
      setDescription('');
      setPhotos([]);
      setExactAddress('');
      setDraftRestored(false);
      onToast('Job published successfully!');
      onCreated();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="col" style={{ gap: 14 }}>
      <div className="row-between">
        <div>
          <h1 className="h1">{t.kaamDalo}</h1>
          <div className="small muted">{t.kaamDaloSub}</div>
        </div>
        <span className="chip chip-teal">{t.hirerBadge}</span>
      </div>

      {draftRestored && (
        <div className="banner banner-info row-between" style={{ alignItems: 'center' }}>
          <span className="small">Draft restored automatically.</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              sessionStorage.removeItem(draftKey);
      localStorage.removeItem(LEGACY_DRAFT_KEY);
              setTitle('');
              setDescription('');
              setExactAddress('');
              setDraftRestored(false);
            }}
          >
            Clear
          </button>
        </div>
      )}

      {error && <ErrorBanner message={error} />}

      <div className="card col" style={{ gap: 14 }}>
        {/* Work Title (NO number, NO *) */}
        <div className="field">
          <label htmlFor="job-title">{t.workTitleLabel}</label>
          <input
            id="job-title"
            className="input"
            maxLength={60}
            placeholder={t.workTitlePlaceholder}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <span className="helper">{title.length}/60</span>
        </div>

        {/* Work Description + Voice Mic */}
        <div className="field">
          <div className="row-between" style={{ gap: 8 }}>
            <label htmlFor="job-desc">{t.workDescLabel}</label>
            <button
              type="button"
              className={`btn btn-sm ${listening ? '' : 'btn-secondary'}`}
              style={{
                minHeight: 34,
                padding: '0 12px',
                ...(listening
                  ? {
                      background: '#10B981',
                      color: '#fff',
                      borderColor: '#059669',
                      boxShadow: '0 0 0 4px rgba(16, 185, 129, 0.25)',
                    }
                  : {}),
              }}
              onClick={startVoiceDescription}
            >
              {listening ? <MicOff size={14} /> : <Mic size={14} />}
              {listening ? t.listeningBtn : t.speakDescBtn}
            </button>
          </div>
          <textarea
            id="job-desc"
            className="textarea"
            maxLength={1000}
            placeholder={t.workDescPlaceholder}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <span className="helper">{description.length}/1000</span>
        </div>

        {/* Worksite Photos with click-to-preview */}
        <div className="field">
          <label>{t.photosLabel}</label>
          <div className="photo-strip">
            {photos.map((p) => (
              <div key={p.id} style={{ position: 'relative', flexShrink: 0 }}>
                <img
                  src={resolveMediaUrl(p.url)}
                  alt="Uploaded worksite"
                  className="photo-thumb"
                  style={{ cursor: 'pointer' }}
                  onClick={() => setPreviewPhoto(resolveMediaUrl(p.url))}
                />
                <button
                  type="button"
                  onClick={() => setPhotos((prev) => prev.filter((x) => x.id !== p.id))}
                  aria-label="Remove photo"
                  style={{
                    position: 'absolute',
                    top: 4,
                    right: 4,
                    background: 'rgba(15,30,46,0.8)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 99,
                    width: 24,
                    height: 24,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {photos.length < 5 && (
              <label
                style={{
                  width: 96,
                  height: 76,
                  borderRadius: 8,
                  border: '1.5px dashed var(--ink-300)',
                  background: 'var(--surface-bg)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: 'var(--ink-700)',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <Camera size={18} />
                {uploading ? '...' : t.addPhoto}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  disabled={uploading}
                  onChange={handleFileSelect}
                  style={{ display: 'none' }}
                />
              </label>
            )}
          </div>
        </div>

        {/* Workers Required & Duration */}
        <div className="grid-2">
          <div className="field">
            <label htmlFor="job-workers">{t.workersReqLabel}</label>
            <input
              id="job-workers"
              type="number"
              inputMode="numeric"
              min={1}
              max={maxWorkers}
              className="input"
              value={workersRequired}
              onChange={(e) => setWorkersRequired(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="job-dur">{t.durationLabel}</label>
            <div className="row" style={{ gap: 6 }}>
              <input
                id="job-dur"
                type="number"
                inputMode="numeric"
                min={1}
                max={365}
                className="input"
                style={{ width: 68 }}
                value={durationValue}
                onChange={(e) => setDurationValue(e.target.value)}
              />
              <select
                className="select"
                aria-label="Duration unit"
                value={durationUnit}
                onChange={(e) => setDurationUnit(e.target.value as DurationUnit)}
              >
                <option value="HOURS">Hours</option>
                <option value="DAYS">Days</option>
                <option value="WEEKS">Weeks</option>
              </select>
            </div>
          </div>
        </div>

        {/* Roz Ki Mazdoori */}
        <div className="field">
          <label htmlFor="job-wage">{t.rozKiMazdoori} (₹)</label>
          <input
            id="job-wage"
            type="number"
            inputMode="numeric"
            min={100}
            max={10000}
            step={10}
            className="input"
            style={{ fontWeight: 700, fontSize: 18 }}
            value={wagePerDay}
            onChange={(e) => setWagePerDay(e.target.value)}
          />
          <span className="helper">{t.rozKiMazdooriHelper}</span>
        </div>

        {/* Preferred Worker Region */}
        <div className="field">
          <label htmlFor="job-pref">{t.preferredWorkerLabel}</label>
          <select
            id="job-pref"
            className="select"
            value={preferredRegion}
            onChange={(e) => setPreferredRegion(e.target.value)}
          >
            <option value="Any">Any / All Workers</option>
            <option value="Bihari">Bihari</option>
            <option value="Gujarati">Gujarati</option>
            <option value="UP / Purvanchal">UP / Purvanchal</option>
            <option value="Rajasthani">Rajasthani</option>
            <option value="Local">Local</option>
          </select>
        </div>

        {/* Contact (auto-fetched from Profile if saved, or editable manually) */}
        <div className="field">
          <label htmlFor="job-contact">{t.contactLabel} (Phone or Email)</label>
          <input
            id="job-contact"
            className="input"
            placeholder="10-digit phone or email"
            value={contactInfo}
            onChange={(e) => setContactInfo(e.target.value)}
          />
          <span className="helper">Auto-filled from your profile when available.</span>
        </div>

        {/* Work Location + Phone GPS */}
        <div className="field">
          <div className="row-between">
            <label htmlFor="job-approx">{t.workLocationLabel}</label>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={fetchingGps}
              onClick={pinCurrentLocation}
              style={{ minHeight: 34, padding: '0 10px' }}
            >
              <MapPin size={14} />{' '}
              {fetchingGps ? t.fetchingGpsBtn : coords.lat ? t.gpsFetchedBtn : t.fetchGpsBtn}
            </button>
          </div>
          <input
            id="job-approx"
            className="input"
            placeholder={t.publicAreaPlaceholder}
            value={approximateArea}
            onChange={(e) => setApproximateArea(e.target.value)}
          />
          <input
            id="job-exact"
            className="input"
            placeholder={t.exactAddressPlaceholder}
            value={exactAddress}
            onChange={(e) => setExactAddress(e.target.value)}
          />
          <span className="helper">
            <Info size={11} style={{ verticalAlign: 'middle' }} /> {t.locationPrivacyPre}
          </span>
        </div>
      </div>

      <DirectPayNotice text={t.directPayNotice} />

      <button type="submit" className="btn btn-primary btn-block" disabled={busy || uploading}>
        <CheckCircle2 size={18} /> {busy ? t.publishingBtn : t.publishJobBtn}
      </button>

      {/* Full-size Photo Preview Modal */}
      {previewPhoto && (
        <div
          className="sheet-overlay"
          style={{ alignItems: 'center', padding: 16 }}
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            style={{ position: 'relative', maxWidth: 420, width: '100%' }}
            onClick={(e) => e.stopPropagation()}
          >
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
    </form>
  );
}
