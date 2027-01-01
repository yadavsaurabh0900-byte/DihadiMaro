import React, { useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  ArrowLeft,
  Globe,
  HardHat,
  Mail,
  MapPin,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiFetch, setTokens } from '../api/client';
import { Locale, Translations } from '../i18n/strings';
import { UserMe } from '../types';
import { BrandMark, BrandWordmark, ErrorBanner } from '../components/UiKit';

type Step = 'splash' | 'role' | 'otp';

const GOOGLE_CLIENT_ID = (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID || '';
const IS_NATIVE_ANDROID = Capacitor.isNativePlatform();
const NativeGoogleAuth = registerPlugin<{
  signIn: (opts: { serverClientId: string }) => Promise<{ idToken: string; email?: string; displayName?: string }>;
}>('NativeGoogleAuth');

export function OnboardingAuth({
  t,
  locale,
  onToggleLocale,
  onAuthenticated,
}: {
  t: Translations;
  locale: Locale;
  onToggleLocale: (l: Locale) => void;
  onAuthenticated: (user: UserMe) => void;
}) {
  const [step, setStep] = useState<Step>('splash');
  const [role, setRole] = useState<'WORKER' | 'HIRER' | null>(null);

  const [email, setEmail] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [otpInfo, setOtpInfo] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [serviceArea, setServiceArea] = useState('');
  const [areaCoords, setAreaCoords] = useState<{ lat: number | null; lng: number | null }>({ lat: null, lng: null });
  const [fetchingGps, setFetchingGps] = useState(false);
  const [isExisting, setIsExisting] = useState<boolean>(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (resendTimer <= 0) return;
    const id = window.setInterval(() => setResendTimer((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearInterval(id);
  }, [resendTimer]);

  // Load Google Identity Services button when on web (native Android uses NativeGoogleAuth plugin)
  useEffect(() => {
    if (IS_NATIVE_ANDROID || step !== 'otp' || challengeId || !GOOGLE_CLIENT_ID) return;
    const scriptId = 'google-gsi-script';
    const initGsi = () => {
      const g = (window as any).google?.accounts?.id;
      if (!g || !googleBtnRef.current) return;
      g.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: async (response: { credential?: string }) => {
          if (!response?.credential) return;
          setBusy(true);
          setError(null);
          try {
            const res = await apiFetch<{ access_token: string; refresh_token: string; user: UserMe }>('/auth/google', {
              method: 'POST',
              body: JSON.stringify({ id_token: response.credential, role: role || 'WORKER' }),
            });
            setTokens(res.access_token, res.refresh_token);
            onAuthenticated(res.user);
          } catch (err: any) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        },
      });
      googleBtnRef.current.innerHTML = '';
      g.renderButton(googleBtnRef.current, {
        theme: 'filled_blue',
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        width: 280,
      });
    };

    if (document.getElementById(scriptId)) {
      initGsi();
      return;
    }
    const s = document.createElement('script');
    s.id = scriptId;
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = initGsi;
    document.body.appendChild(s);
  }, [step, challengeId, role, onAuthenticated]);

  async function handleNativeGoogleSignIn() {
    if (!GOOGLE_CLIENT_ID) {
      setError('Set VITE_GOOGLE_CLIENT_ID in mobile/.env to enable Google Sign-In.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await NativeGoogleAuth.signIn({ serverClientId: GOOGLE_CLIENT_ID });
      const res = await apiFetch<{ access_token: string; refresh_token: string; user: UserMe }>('/auth/google', {
        method: 'POST',
        body: JSON.stringify({ id_token: result.idToken, role: role || 'WORKER' }),
      });
      setTokens(res.access_token, res.refresh_token);
      onAuthenticated(res.user);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg === 'CANCELLED' || msg.includes('12501') || msg.toLowerCase().includes('cancelled')) {
        return;
      }
      setError(msg || 'Google Sign-In failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function autoDetectArea() {
    setFetchingGps(true);
    const fallbackByIp = async () => {
      try {
        const res = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(3000) });
        const data = await res.json();
        if (data?.city) {
          setServiceArea(`${data.city}${data.region ? `, ${data.region}` : ''}`);
          if (data.latitude && data.longitude) {
            setAreaCoords({ lat: Number(data.latitude), lng: Number(data.longitude) });
          }
        }
      } catch {
        // leave editable
      } finally {
        setFetchingGps(false);
      }
    };

    if (!navigator.geolocation) {
      await fallbackByIp();
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setAreaCoords({ lat, lng });
        try {
          const resp = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`);
          const geo = await resp.json();
          const addr = geo?.address || {};
          const parts = [addr.suburb || addr.neighbourhood || addr.road, addr.city || addr.town || addr.state].filter(Boolean);
          setServiceArea(parts.length > 0 ? parts.join(', ').slice(0, 110) : `GPS (${lat.toFixed(3)}, ${lng.toFixed(3)})`);
        } catch {
          setServiceArea(`GPS (${lat.toFixed(3)}, ${lng.toFixed(3)})`);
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

  async function requestOtp() {
    setError(null);
    setOtpInfo(null);
    const val = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val)) {
      setError('Please enter a valid email address (e.g. name@gmail.com).');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{
        challenge_id: string;
        dev_otp?: string;
        message?: string;
        resend_after: number;
        is_existing_user: boolean;
      }>('/auth/otp/request', {
        method: 'POST',
        body: JSON.stringify({
          identifier: val,
          intended_role: role ?? undefined,
        }),
      });
      setChallengeId(res.challenge_id);
      setIsExisting(res.is_existing_user);
      setDevOtp(res.dev_otp || null);
      setOtpInfo(res.message || null);
      if (res.dev_otp) setOtpCode(res.dev_otp);
      setResendTimer(res.resend_after || 30);
      if (!res.is_existing_user && !serviceArea) {
        void autoDetectArea();
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!challengeId) return;
    setError(null);
    if (otpCode.trim().length < 4) {
      setError('Please enter the 6-digit OTP.');
      return;
    }
    if (!isExisting && (!displayName.trim() || !serviceArea.trim())) {
      setError('Please enter your name and working area.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<{
        access_token: string;
        refresh_token: string;
        user: UserMe;
      }>('/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({
          challenge_id: challengeId,
          identifier: email.trim().toLowerCase(),
          code: otpCode.trim(),
          role: role || undefined,
          hirer_type: role === 'HIRER' ? 'INDIVIDUAL' : undefined,
          display_name: displayName.trim() || undefined,
          service_area: serviceArea.trim() || undefined,
          area_lat: areaCoords.lat ?? undefined,
          area_lng: areaCoords.lng ?? undefined,
        }),
      });
      setTokens(res.access_token, res.refresh_token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (step === 'splash') {
    return (
      <div className="app-frame">
        <div
          style={{
            background: 'linear-gradient(145deg, #091724 0%, #102B3D 58%, #0D6E5D 100%)',
            color: '#fff',
            padding: 'calc(18px + env(safe-area-inset-top)) 18px 22px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            borderBottomLeftRadius: 24,
            borderBottomRightRadius: 24,
            boxShadow: '0 10px 28px rgba(9, 23, 36, 0.22)',
          }}
        >
          <div className="row-between">
            <div className="row" style={{ gap: 10 }}>
              <BrandMark size={38} />
              <BrandWordmark height={22} />
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onToggleLocale(locale === 'en' ? 'hi' : 'en')}
              style={{
                background: 'rgba(255,255,255,0.14)',
                border: '1px solid rgba(255,255,255,0.2)',
                color: '#fff',
                minHeight: 34,
                padding: '0 12px',
                borderRadius: 999,
              }}
            >
              <Globe size={13} /> {locale === 'en' ? 'हिन्दी' : 'English'}
            </button>
          </div>
          <div className="col" style={{ gap: 8 }}>
            <h1
              style={{
                fontSize: 19,
                lineHeight: '25px',
                fontWeight: 800,
                margin: 0,
                color: '#FBBF24',
                letterSpacing: '-0.01em',
              }}
            >
              “Naukri.com walon ne reject kiya? Idhar aa bhai!”
            </h1>
            <p
              style={{
                fontSize: 13.5,
                lineHeight: '19px',
                margin: 0,
                color: 'rgba(255,255,255,0.9)',
                fontWeight: 500,
              }}
            >
              Yahan degree se zyada <strong style={{ color: '#FDE68A' }}>hunar</strong> ki chalti hai. Kaam dhoondhna ho ya mazdoor,{' '}
              <strong style={{ color: '#34D399' }}>DihadiMaro</strong> khol aur apna kaam nikaal!
            </p>
          </div>
        </div>

        <div className="app-scroll" style={{ gap: 14, paddingTop: 18 }}>
          <button
            type="button"
            className="btn btn-primary btn-block"
            style={{
              minHeight: 52,
              borderRadius: 14,
              fontSize: 16,
              fontWeight: 700,
              boxShadow: '0 8px 20px rgba(13, 148, 136, 0.28)',
            }}
            onClick={() => setStep('role')}
          >
            {t.loginRegister}
          </button>

          <div className="grid-2" style={{ gap: 12 }}>
            <button
              type="button"
              className="card card-interactive col"
              style={{
                textAlign: 'left',
                gap: 8,
                padding: 14,
                borderRadius: 16,
                border: '1.5px solid #cdebe5',
                background: 'linear-gradient(180deg, #ffffff 0%, #f4fbf9 100%)',
              }}
              onClick={() => { setRole('WORKER'); setStep('otp'); }}
            >
              <div style={{ background: 'var(--brand-teal-soft)', padding: 10, borderRadius: 12, color: 'var(--brand-teal)', alignSelf: 'flex-start' }}>
                <HardHat size={20} />
              </div>
              <div className="h3" style={{ fontSize: 14.5 }}>{t.dihadiDhundho}</div>
              <div className="small muted" style={{ fontSize: 11.5, lineHeight: 1.35 }}>{t.dihadiDhundhoSub}</div>
            </button>

            <button
              type="button"
              className="card card-interactive col"
              style={{
                textAlign: 'left',
                gap: 8,
                padding: 14,
                borderRadius: 16,
                border: '1.5px solid #f7dec9',
                background: 'linear-gradient(180deg, #ffffff 0%, #fffaf5 100%)',
              }}
              onClick={() => { setRole('HIRER'); setStep('otp'); }}
            >
              <div style={{ background: 'var(--accent-saffron-soft)', padding: 10, borderRadius: 12, color: 'var(--accent-saffron)', alignSelf: 'flex-start' }}>
                <Users size={20} />
              </div>
              <div className="h3" style={{ fontSize: 14.5 }}>{t.kaamDalo}</div>
              <div className="small muted" style={{ fontSize: 11.5, lineHeight: 1.35 }}>{t.kaamDaloSub}</div>
            </button>
          </div>

          <div
            className="banner banner-neutral small"
            style={{
              justifyContent: 'center',
              textAlign: 'center',
              fontSize: 11.5,
              borderRadius: 12,
              background: '#f8fafc',
            }}
          >
            {t.directPayNotice}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-frame">
      <header className="app-topbar">
        <div className="row" style={{ gap: 10 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              setError(null);
              if (step === 'otp') setStep('role');
              else setStep('splash');
            }}
            aria-label={t.back}
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <BrandWordmark height={20} />
            <div className="app-topbar-sub">
              {step === 'role' ? t.chooseRoleTitle : t.phoneVerifyTitle}
            </div>
          </div>
        </div>
      </header>

      <div className="app-scroll">
        {step === 'role' && (
          <>
            <h1 className="h1">{t.chooseRoleTitle}</h1>
            <p className="muted small" style={{ margin: 0 }}>{t.chooseRoleSubtitle}</p>

            <button
              type="button"
              className="card card-interactive col"
              style={{ textAlign: 'left', gap: 10, padding: 18, borderWidth: 1.5, borderColor: role === 'WORKER' ? 'var(--brand-teal)' : 'var(--ink-200)' }}
              onClick={() => {
                setRole('WORKER');
                setStep('otp');
              }}
            >
              <div className="row" style={{ gap: 12 }}>
                <div style={{ background: 'var(--brand-teal-soft)', color: 'var(--brand-teal)', padding: 12, borderRadius: 12 }}>
                  <HardHat size={26} />
                </div>
                <div>
                  <div className="h2">{t.roleMajdoorTitle}</div>
                  <div className="small muted" style={{ marginTop: 2 }}>{t.roleMajdoorDesc}</div>
                </div>
              </div>
            </button>

            <button
              type="button"
              className="card card-interactive col"
              style={{ textAlign: 'left', gap: 10, padding: 18, borderWidth: 1.5, borderColor: role === 'HIRER' ? 'var(--accent-saffron)' : 'var(--ink-200)' }}
              onClick={() => {
                setRole('HIRER');
                setStep('otp');
              }}
            >
              <div className="row" style={{ gap: 12 }}>
                <div style={{ background: 'var(--accent-saffron-soft)', color: 'var(--accent-saffron)', padding: 12, borderRadius: 12 }}>
                  <UserCheck size={26} />
                </div>
                <div>
                  <div className="h2">{t.roleHirerTitle}</div>
                  <div className="small muted" style={{ marginTop: 2 }}>{t.roleHirerDesc}</div>
                </div>
              </div>
            </button>
          </>
        )}

        {step === 'otp' && (
          <form
            onSubmit={challengeId ? verifyOtp : (e) => { e.preventDefault(); void requestOtp(); }}
            className="card col"
            style={{
              gap: 14,
              padding: 18,
              borderRadius: 18,
              boxShadow: '0 8px 26px rgba(15, 30, 46, 0.08)',
              borderColor: 'var(--ink-200)',
            }}
          >
            <div className="row-between">
              <span className={`chip ${role === 'HIRER' ? 'chip-saffron' : 'chip-teal'}`}>
                {role === 'WORKER' ? t.majdoorBadge : t.hirerBadge}
              </span>
              <span className="small muted" style={{ fontSize: 11.5, fontWeight: 600 }}>
                {challengeId ? 'Step 2 of 2' : 'Step 1 of 2'}
              </span>
            </div>

            {error && <ErrorBanner message={error} />}

            <div className="field">
              <label htmlFor="id-input">{t.phoneOrEmailLabel}</label>
              <input
                id="id-input"
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                className="input"
                placeholder={t.phoneOrEmailPlaceholder}
                value={email}
                disabled={Boolean(challengeId)}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
              />
            </div>

            {!challengeId ? (
              <>
                <button type="submit" className="btn btn-primary btn-block" disabled={busy || !email.includes('@')}>
                  <Mail size={18} /> {busy ? t.loading : t.sendOtp}
                </button>

                <div className="row" style={{ gap: 10, margin: '2px 0' }}>
                  <div className="divider" style={{ flex: 1 }} />
                  <span className="small muted">or</span>
                  <div className="divider" style={{ flex: 1 }} />
                </div>

                {GOOGLE_CLIENT_ID && IS_NATIVE_ANDROID ? (
                  <button
                    type="button"
                    className="btn btn-block"
                    disabled={busy}
                    style={{
                      background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
                      color: '#0F1E2E',
                      border: '1.5px solid #cbd5e1',
                      borderRadius: 999,
                      boxShadow: '0 6px 18px rgba(15, 30, 46, 0.08)',
                      fontWeight: 700,
                      minHeight: 48,
                    }}
                    onClick={() => void handleNativeGoogleSignIn()}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.2-.2-2H12z" />
                    </svg>
                    {t.continueGoogle}
                  </button>
                ) : GOOGLE_CLIENT_ID ? (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'center',
                      alignItems: 'center',
                      padding: '8px 12px',
                      borderRadius: 16,
                      overflow: 'hidden',
                      background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
                      border: '1.5px solid #e2e8f0',
                      boxShadow: '0 6px 18px rgba(15, 30, 46, 0.08)',
                    }}
                  >
                    <div ref={googleBtnRef} style={{ display: 'flex', justifyContent: 'center' }} />
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-block"
                    style={{
                      background: 'linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
                      color: '#0F1E2E',
                      border: '1.5px solid #cbd5e1',
                      borderRadius: 999,
                      boxShadow: '0 6px 18px rgba(15, 30, 46, 0.08)',
                      fontWeight: 700,
                    }}
                    onClick={() =>
                      setError('Set VITE_GOOGLE_CLIENT_ID in mobile/.env and GOOGLE_CLIENT_ID in .env to enable Google Sign-In.')
                    }
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.2-.2-2H12z" />
                    </svg>
                    {t.continueGoogle}
                  </button>
                )}
              </>
            ) : (
              <>
                {(devOtp || otpInfo) && (
                  <div className="banner banner-warn">
                    <span>
                      {otpInfo && <div>{otpInfo}</div>}
                      {devOtp && (
                        <div>
                          <strong>{t.devOtpHint}:</strong> {devOtp}
                        </div>
                      )}
                    </span>
                  </div>
                )}

                <div className="field">
                  <label htmlFor="otp-input">{t.otpLabel}</label>
                  <input
                    id="otp-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    className="input"
                    style={{ letterSpacing: '0.3em', fontWeight: 700, fontSize: 18, textAlign: 'center' }}
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  />
                </div>

                {!isExisting && (
                  <>
                    <div className="field">
                      <label htmlFor="reg-name">{t.yourNameLabel}</label>
                      <input
                        id="reg-name"
                        type="text"
                        autoComplete="name"
                        className="input"
                        placeholder="e.g. Ramesh Kumar"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <div className="row-between">
                        <label htmlFor="reg-area">{t.workingAreaLabel}</label>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ minHeight: 30, padding: '0 8px' }}
                          disabled={fetchingGps}
                          onClick={() => void autoDetectArea()}
                        >
                          <MapPin size={12} /> {fetchingGps ? t.fetchingGpsBtn : t.fetchAreaGpsBtn}
                        </button>
                      </div>
                      <input
                        id="reg-area"
                        type="text"
                        className="input"
                        placeholder={fetchingGps ? 'Detecting your area...' : 'e.g. Sector 22, Noida'}
                        value={serviceArea}
                        onChange={(e) => setServiceArea(e.target.value)}
                      />
                    </div>
                  </>
                )}

                <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                  {busy ? t.loading : t.verifyOtp}
                </button>

                <div className="row-between">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setChallengeId(null);
                      setOtpCode('');
                      setDevOtp(null);
                      setOtpInfo(null);
                      setError(null);
                    }}
                  >
                    {t.changeNumber}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={resendTimer > 0 || busy}
                    onClick={() => void requestOtp()}
                  >
                    {resendTimer > 0 ? `${t.resendIn} ${resendTimer}s` : t.resendOtp}
                  </button>
                </div>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
