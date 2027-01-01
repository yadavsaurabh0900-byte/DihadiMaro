import { useCallback, useEffect, useRef, useState } from 'react';
import { BarChart3, Bell, Briefcase, CheckCircle2, Compass, IndianRupee, PlusCircle, UserCheck, WifiOff, X } from 'lucide-react';
import { apiFetch, clearTokens, getAccessToken, getCached, invalidateAppCaches, setCached } from './api/client';
import { Locale, STRINGS } from './i18n/strings';
import { NotificationItem, UserMe } from './types';
import { BottomSheet, BrandMark, BrandWordmark, DihadiDhundhoIcon, DihadiGraphIcon, RaviKisanIcon } from './components/UiKit';
import { OnboardingAuth } from './screens/OnboardingAuth';
import { WorkerFeed } from './screens/WorkerFeed';
import { HirerPostJob } from './screens/HirerPostJob';
import { MyWork } from './screens/MyWork';
import { ProfileSettings } from './screens/ProfileSettings';
import { ensureNativeNotificationPermission, showNativeNotification } from './utils/nativeNotifications';

type Tab = 'home' | 'work' | 'profile';

export function App() {
  const [locale, setLocale] = useState<Locale>(() => (localStorage.getItem('hadimart_locale') === 'hi' ? 'hi' : 'en'));
  const [user, setUser] = useState<UserMe | null>(() => (getAccessToken() ? getCached<UserMe>('me') : null));
  const [tab, setTab] = useState<Tab>('home');
  const [toast, setToast] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() => navigator.onLine);
  const [showNotifs, setShowNotifs] = useState(false);
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);
  const [popupNotif, setPopupNotif] = useState<NotificationItem | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifInitRef = useRef(false);

  const t = STRINGS[locale];

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const handleToggleLocale = useCallback((next: Locale) => {
    setLocale(next);
    localStorage.setItem('hadimart_locale', next);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const token = getAccessToken();
    if (!token) return;
    apiFetch<UserMe>('/me')
      .then((u) => {
        setUser(u);
        setCached('me', u);
        if (u.preferred_locale === 'hi' || u.preferred_locale === 'en') {
          setLocale(u.preferred_locale);
        }
      })
      .catch((err) => {
        if (err?.status === 401) {
          clearTokens();
          setUser(null);
        }
      });
  }, []);

  async function openNotifications() {
    setShowNotifs(true);
    setPopupNotif(null);
    try {
      const res = await apiFetch<{ items: NotificationItem[] }>('/me/notifications');
      setNotifs(res.items);
      res.items.forEach((n) => seenNotifIdsRef.current.add(n.id));
      await apiFetch('/notifications/read-all', { method: 'POST' });
      setUser((prev) => (prev ? { ...prev, unread_notifications: 0 } : prev));
    } catch {
      // ignore
    }
  }

  async function markAllNotificationsRead() {
    try {
      await apiFetch('/notifications/read-all', { method: 'POST' });
      const nowIso = new Date().toISOString();
      setNotifs((prev) => prev.map((n) => ({ ...n, read_at: n.read_at || nowIso })));
      setUser((prev) => (prev ? { ...prev, unread_notifications: 0 } : prev));
    } catch {
      // ignore
    }
  }

  // Poll notifications in background and trigger pop-up banner + Android shade notification for newly arrived unread items
  useEffect(() => {
    if (!user) {
      notifInitRef.current = false;
      seenNotifIdsRef.current.clear();
      return;
    }
    void ensureNativeNotificationPermission();
    let cancelled = false;
    async function pollNotifications() {
      try {
        const res = await apiFetch<{ items: NotificationItem[] }>('/me/notifications');
        if (cancelled) return;
        setNotifs(res.items);
        const unreadCount = res.items.filter((n) => !n.read_at).length;
        setUser((prev) => (prev && prev.unread_notifications !== unreadCount ? { ...prev, unread_notifications: unreadCount } : prev));

        if (!notifInitRef.current) {
          res.items.forEach((n) => seenNotifIdsRef.current.add(n.id));
          notifInitRef.current = true;
        } else {
          const newestUnread = res.items.find((n) => !n.read_at && !seenNotifIdsRef.current.has(n.id));
          res.items.forEach((n) => seenNotifIdsRef.current.add(n.id));
          if (newestUnread) {
            setPopupNotif(newestUnread);
            void showNativeNotification(newestUnread);
          }
        }
      } catch {
        // ignore network hiccups while polling
      }
    }
    void pollNotifications();
    const id = window.setInterval(() => {
      void pollNotifications();
    }, 12000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!popupNotif) return;
    const id = window.setTimeout(() => setPopupNotif(null), 5500);
    return () => window.clearTimeout(id);
  }, [popupNotif]);

  function handleLogout() {
    const token = getAccessToken();
    clearTokens();
    invalidateAppCaches();
    localStorage.removeItem('hm_cache_me');
    // Clear any per-user job draft photos so they never leak to another account
    try {
      Object.keys(sessionStorage)
        .filter((k) => k.startsWith('hadimart_job_draft_'))
        .forEach((k) => sessionStorage.removeItem(k));
      Object.keys(localStorage)
        .filter((k) => k.startsWith('hadimart_job_draft_'))
        .forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }
    setUser(null);
    setTab('home');
    if (token) {
      const origin = ((import.meta as any).env?.VITE_API_BASE_URL || '').replace(/\/+$/, '');
      void fetch(`${origin}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  }

  if (!user) {
    return (
      <div className="shell-backdrop">
        <OnboardingAuth
          t={t}
          locale={locale}
          onToggleLocale={handleToggleLocale}
          onAuthenticated={(u) => {
            setUser(u);
            setTab('home');
            showToast(`Welcome, ${u.worker_profile?.display_name || u.hirer_profile?.display_name || 'User'}!`);
          }}
        />
      </div>
    );
  }

  const isWorker = user.role === 'WORKER';

  return (
    <div className="shell-backdrop">
      <div className="app-frame">
        <header className="app-topbar">
          <div className="row" style={{ gap: 10 }}>
            <BrandMark size={34} />
            <div>
              <BrandWordmark height={18} />
              <div className="app-topbar-sub">
                {tab === 'home'
                  ? (isWorker ? t.dihadiDhundho : t.kaamDalo)
                  : tab === 'work'
                    ? t.dihadiGraph
                    : t.pehchanTab} · {isWorker ? t.majdoorBadge : t.hirerBadge}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            aria-label={t.notificationsTitle}
            onClick={() => void openNotifications()}
          >
            <Bell size={19} />
            {(user.unread_notifications || 0) > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: 6,
                  right: 6,
                  width: 9,
                  height: 9,
                  borderRadius: 99,
                  background: 'var(--accent-saffron)',
                  border: '2px solid var(--ink-900)',
                }}
              />
            )}
          </button>
        </header>

        <main className="app-scroll has-bottomnav">
          {!isOnline && (
            <div className="banner banner-warn" role="status">
              <WifiOff size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>You are offline. Showing saved data until connection returns.</span>
            </div>
          )}
          <div key={tab} className="tab-view">
            {tab === 'home' && isWorker && (
              <WorkerFeed user={user} t={t} locale={locale} onToast={showToast} onOpenMyWork={() => setTab('work')} />
            )}
            {tab === 'home' && !isWorker && (
              <HirerPostJob user={user} t={t} onToast={showToast} onCreated={() => setTab('work')} />
            )}
            {tab === 'work' && <MyWork user={user} t={t} locale={locale} onToast={showToast} />}
            {tab === 'profile' && (
              <ProfileSettings
                user={user}
                t={t}
                locale={locale}
                onToggleLocale={handleToggleLocale}
                onUserUpdated={setUser}
                onLogout={() => void handleLogout()}
                onToast={showToast}
              />
            )}
          </div>
        </main>

        <nav className="bottom-nav" aria-label="Main Navigation">
          <button type="button" className={`nav-item ${tab === 'home' ? 'active' : ''}`} onClick={() => setTab('home')}>
            <span className="nav-icon-wrap">{isWorker ? <DihadiDhundhoIcon size={22} /> : <PlusCircle size={20} />}</span>
            <span>{isWorker ? t.dihadiDhundho : t.kaamDalo}</span>
          </button>
          <button type="button" className={`nav-item ${tab === 'work' ? 'active' : ''}`} onClick={() => setTab('work')}>
            <span className="nav-icon-wrap"><DihadiGraphIcon size={22} /></span>
            <span>{t.dihadiGraph}</span>
          </button>
          <button type="button" className={`nav-item ${tab === 'profile' ? 'active' : ''}`} onClick={() => setTab('profile')}>
            <span className="nav-icon-wrap"><RaviKisanIcon size={22} /></span>
            <span>{t.pehchanTab}</span>
          </button>
        </nav>

        {popupNotif && !showNotifs && (
          <div
            className="notif-popup"
            role="alert"
            onClick={() => {
              void openNotifications();
            }}
          >
            <div className="notif-popup-icon">
              <Bell size={18} color="#fff" />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {popupNotif.title}
              </div>
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.82)', marginTop: 2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {popupNotif.body}
              </div>
            </div>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 28, height: 28, background: 'rgba(255,255,255,0.12)' }}
              onClick={(e) => {
                e.stopPropagation();
                setPopupNotif(null);
              }}
              aria-label="Dismiss notification"
            >
              <X size={15} color="#fff" />
            </button>
          </div>
        )}

        {showNotifs && (
          <BottomSheet title={t.notificationsTitle} onClose={() => setShowNotifs(false)}>
            {notifs.length === 0 ? (
              <div className="col" style={{ alignItems: 'center', padding: '24px 12px', gap: 8, textAlign: 'center' }}>
                <div style={{ width: 48, height: 48, borderRadius: 16, background: 'var(--surface-subtle)', display: 'grid', placeItems: 'center' }}>
                  <Bell size={22} color="var(--ink-500)" />
                </div>
                <div className="h3" style={{ fontSize: 15 }}>{t.noNotifications}</div>
                <div className="small muted">New job updates, Bhaav Lagao offers, and booking alerts will appear here.</div>
              </div>
            ) : (
              <div className="col" style={{ gap: 10 }}>
                <div className="row-between">
                  <span className="small muted">{notifs.length} updates</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '4px 8px', minHeight: 28, fontSize: 12 }}
                    onClick={() => void markAllNotificationsRead()}
                  >
                    Mark all read
                  </button>
                </div>
                {notifs.map((n) => {
                  const typeKey = (n.type || '').toUpperCase();
                  const isMoney = typeKey.includes('COUNTER') || typeKey.includes('BHAAV') || typeKey.includes('WAGE');
                  const isDone = typeKey.includes('COMPLET') || typeKey.includes('CONFIRM');
                  const isApp = typeKey.includes('APPL') || typeKey.includes('BOOKING');
                  const badgeBg = isMoney ? '#FEF3C7' : isDone ? '#D1FAE5' : isApp ? '#E0F2FE' : '#F1F5F9';
                  const badgeColor = isMoney ? '#B45309' : isDone ? '#047857' : isApp ? '#0369A1' : '#334155';
                  const timeStr = (() => {
                    const raw = n.created_at || '';
                    const utcIso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(raw) ? raw : `${raw}Z`;
                    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(utcIso).getTime()) / 1000));
                    if (diffSec < 60) return 'Just now';
                    const diffMin = Math.floor(diffSec / 60);
                    if (diffMin < 60) return `${diffMin}m ago`;
                    const diffHr = Math.floor(diffMin / 60);
                    if (diffHr < 24) return `${diffHr}h ago`;
                    return `${Math.floor(diffHr / 24)}d ago`;
                  })();
                  return (
                    <div
                      key={n.id}
                      className="card row"
                      style={{
                        padding: 12,
                        gap: 11,
                        alignItems: 'flex-start',
                        background: n.read_at ? '#fff' : '#f2fbf9',
                        borderColor: n.read_at ? 'var(--ink-200)' : '#99e2d3',
                      }}
                    >
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 11,
                          background: badgeBg,
                          color: badgeColor,
                          display: 'grid',
                          placeItems: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {isMoney ? <IndianRupee size={18} /> : isDone ? <CheckCircle2 size={18} /> : isApp ? <UserCheck size={18} /> : <Briefcase size={18} />}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row-between" style={{ gap: 6 }}>
                          <div className="h3" style={{ fontSize: 13.5, lineHeight: 1.3 }}>{n.title}</div>
                          <span className="small muted" style={{ fontSize: 11, flexShrink: 0 }}>{timeStr}</span>
                        </div>
                        <div className="small muted" style={{ marginTop: 3, lineHeight: 1.4 }}>{n.body}</div>
                      </div>
                      {!n.read_at && (
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: 'var(--brand-teal)',
                            flexShrink: 0,
                            marginTop: 5,
                          }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </BottomSheet>
        )}

        {toast && (
          <div className="toast" role="status" aria-live="polite">
            <span>{toast}</span>
          </div>
        )}
      </div>
    </div>
  );
}
export default App;
