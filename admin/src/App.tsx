import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Briefcase,
  Flag,
  LayoutDashboard,
  LogOut,
  Search,
  Shield,
  Users,
} from 'lucide-react';

const TOKEN_KEY = 'hadimart_admin_token';

async function adminFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  const headers = new Headers(opts.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (opts.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const res = await fetch(`/api/v1${path}`, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || 'Request failed');
  return data as T;
}

type Section = 'overview' | 'reports' | 'users' | 'jobs' | 'audit';

export function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [phone, setPhone] = useState('9999990001');
  const [password, setPassword] = useState('Admin@Hadi2026');
  const [loginErr, setLoginErr] = useState<string | null>(null);

  const [section, setSection] = useState<Section>('overview');
  const [metrics, setMetrics] = useState<any>(null);
  const [reports, setReports] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const loadSection = useCallback(async (sec: Section, q = '') => {
    try {
      if (sec === 'overview') {
        setMetrics(await adminFetch('/admin/metrics'));
      } else if (sec === 'reports') {
        setReports((await adminFetch<{ items: any[] }>('/admin/reports')).items);
      } else if (sec === 'users') {
        setUsers((await adminFetch<{ items: any[] }>(`/admin/users?q=${encodeURIComponent(q)}`)).items);
      } else if (sec === 'jobs') {
        setJobs((await adminFetch<{ items: any[] }>(`/admin/jobs?q=${encodeURIComponent(q)}`)).items);
      } else if (sec === 'audit') {
        setLogs((await adminFetch<{ items: any[] }>('/admin/audit-logs')).items);
      }
    } catch (e: any) {
      setToast(e.message);
    }
  }, []);

  useEffect(() => {
    if (token) void loadSection(section);
  }, [token, section, loadSection]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginErr(null);
    try {
      const res = await fetch('/api/v1/auth/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || 'Login failed');
      localStorage.setItem(TOKEN_KEY, data.access_token);
      setToken(data.access_token);
    } catch (err: any) {
      setLoginErr(err.message);
    }
  }

  function logout() {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
  }

  async function resolveReport(id: string, status: 'RESOLVED' | 'DISMISSED') {
    const action = window.prompt('Moderation action / note:', status === 'RESOLVED' ? 'Reviewed and actioned' : 'No violation found');
    if (!action) return;
    await adminFetch(`/admin/reports/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ status, admin_action: action }),
    });
    setToast(`Report marked ${status}.`);
    await loadSection('reports');
  }

  async function suspendUser(id: string) {
    const reason = window.prompt('Reason for suspension (required for audit log):', 'Policy violation');
    if (!reason) return;
    await adminFetch(`/admin/users/${id}/suspend`, { method: 'POST', body: JSON.stringify({ reason }) });
    setToast('Account suspended.');
    await loadSection('users', search);
  }

  async function restoreUser(id: string) {
    await adminFetch(`/admin/users/${id}/restore`, { method: 'POST' });
    setToast('Account restored.');
    await loadSection('users', search);
  }

  async function hideJob(id: string) {
    const reason = window.prompt('Reason for hiding listing:', 'Unsafe or misleading listing');
    if (!reason) return;
    await adminFetch(`/admin/jobs/${id}/hide`, { method: 'POST', body: JSON.stringify({ reason }) });
    setToast('Listing hidden.');
    await loadSection('jobs', search);
  }

  if (!token) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <form onSubmit={handleLogin} className="card" style={{ width: '100%', maxWidth: 380, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ background: 'var(--ink-900)', color: '#fff', padding: 10, borderRadius: 10 }}>
              <Shield size={22} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 19 }}>Admin Console</h1>
              <div style={{ fontSize: 12.5, color: 'var(--ink-500)' }}>The Hadi Mart · Internal Operations</div>
            </div>
          </div>
          {loginErr && <div className="pill pill-err" style={{ padding: '8px 12px', borderRadius: 8 }}>{loginErr}</div>}
          <div>
            <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 4 }}>Admin Phone</label>
            <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 4 }}>Password</label>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary" style={{ justifyContent: 'center' }}>Sign In</button>
          <div style={{ fontSize: 12, color: 'var(--ink-500)' }}>
            Admin accounts are internal only and cannot be publicly registered. Demo credentials pre-filled for local dev.
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <Shield size={20} color="#4cd3be" />
          <span>Hadi Mart Admin</span>
        </div>
        <button className={`nav-btn ${section === 'overview' ? 'active' : ''}`} onClick={() => setSection('overview')}>
          <LayoutDashboard size={17} /> Overview
        </button>
        <button className={`nav-btn ${section === 'reports' ? 'active' : ''}`} onClick={() => setSection('reports')}>
          <Flag size={17} /> Reports Queue
        </button>
        <button className={`nav-btn ${section === 'users' ? 'active' : ''}`} onClick={() => { setSearch(''); setSection('users'); }}>
          <Users size={17} /> Users
        </button>
        <button className={`nav-btn ${section === 'jobs' ? 'active' : ''}`} onClick={() => { setSearch(''); setSection('jobs'); }}>
          <Briefcase size={17} /> Jobs
        </button>
        <button className={`nav-btn ${section === 'audit' ? 'active' : ''}`} onClick={() => setSection('audit')}>
          <Activity size={17} /> Audit Log
        </button>
        <div style={{ flex: 1 }} />
        <button className="nav-btn" onClick={logout}>
          <LogOut size={17} /> Logout
        </button>
      </aside>

      <main className="main">
        {toast && (
          <div className="card" style={{ marginBottom: 14, background: 'var(--ink-900)', color: '#fff', display: 'flex', justifyContent: 'space-between', padding: '10px 16px' }}>
            <span>{toast}</span>
            <button onClick={() => setToast(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>×</button>
          </div>
        )}

        {section === 'overview' && metrics && (
          <>
            <h1 style={{ margin: '0 0 16px' }}>Operations Overview</h1>
            <div className="kpi-grid">
              <div className="card"><div className="kpi-lbl">Active Open Jobs</div><div className="kpi-num" style={{ color: 'var(--teal)' }}>{metrics.active_jobs}</div></div>
              <div className="card"><div className="kpi-lbl">Open Reports</div><div className="kpi-num" style={{ color: 'var(--saffron)' }}>{metrics.open_reports}</div></div>
              <div className="card"><div className="kpi-lbl">Suspended Accounts</div><div className="kpi-num" style={{ color: 'var(--error)' }}>{metrics.suspended_accounts}</div></div>
              <div className="card"><div className="kpi-lbl">Completed Bookings</div><div className="kpi-num">{metrics.completed_bookings}</div></div>
            </div>
            <div className="card">
              <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Recent Activity</h2>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Action</th><th>Entity</th><th>Details</th><th>Time (UTC)</th></tr></thead>
                  <tbody>
                    {(metrics.recent_activity || []).map((a: any) => (
                      <tr key={a.id}>
                        <td><span className="pill pill-neutral">{a.action}</span></td>
                        <td>{a.entity_type}</td>
                        <td><code style={{ fontSize: 12 }}>{JSON.stringify(a.metadata)}</code></td>
                        <td>{new Date(a.created_at).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {section === 'reports' && (
          <div className="card">
            <h1 style={{ margin: '0 0 12px', fontSize: 20 }}>Safety &amp; Dispute Reports</h1>
            <p style={{ fontSize: 13, color: 'var(--ink-500)', marginTop: 0 }}>
              Note: Because payments are settled directly between hirer and worker, The Hadi Mart cannot guarantee wage recovery.
            </p>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Target</th><th>Reason</th><th>Details</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {reports.map((r) => (
                    <tr key={r.id}>
                      <td><strong>{r.target_type}</strong><div style={{ fontSize: 11, color: 'var(--ink-500)' }}>{r.target_id.slice(0, 8)}...</div></td>
                      <td>{r.reason}</td>
                      <td>{r.details || '—'}</td>
                      <td><span className={`pill ${r.status === 'OPEN' ? 'pill-warn' : 'pill-ok'}`}>{r.status}</span></td>
                      <td>
                        {r.status === 'OPEN' || r.status === 'REVIEWING' ? (
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button className="btn btn-primary" onClick={() => void resolveReport(r.id, 'RESOLVED')}>Resolve</button>
                            <button className="btn btn-secondary" onClick={() => void resolveReport(r.id, 'DISMISSED')}>Dismiss</button>
                          </div>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--ink-500)' }}>{r.admin_action}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {reports.length === 0 && <tr><td colSpan={5} style={{ color: 'var(--ink-500)' }}>No reports in queue.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'users' && (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontSize: 20 }}>Users (access logged)</h1>
              <form onSubmit={(e) => { e.preventDefault(); void loadSection('users', search); }} style={{ display: 'flex', gap: 8 }}>
                <input className="input" style={{ width: 240 }} placeholder="Search phone or ID..." value={search} onChange={(e) => setSearch(e.target.value)} />
                <button className="btn btn-primary" type="submit"><Search size={15} /> Search</button>
              </form>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Name</th><th>Phone</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td><strong>{u.display_name}</strong></td>
                      <td>{u.phone}</td>
                      <td>{u.role}{u.hirer_type ? ` (${u.hirer_type})` : ''}</td>
                      <td><span className={`pill ${u.status === 'ACTIVE' ? 'pill-ok' : 'pill-err'}`}>{u.status}</span></td>
                      <td>
                        {u.role !== 'ADMIN' && (
                          u.status === 'ACTIVE'
                            ? <button className="btn btn-danger" onClick={() => void suspendUser(u.id)}>Suspend</button>
                            : <button className="btn btn-secondary" onClick={() => void restoreUser(u.id)}>Restore</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'jobs' && (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontSize: 20 }}>Job Listings (access logged)</h1>
              <form onSubmit={(e) => { e.preventDefault(); void loadSection('jobs', search); }} style={{ display: 'flex', gap: 8 }}>
                <input className="input" style={{ width: 240 }} placeholder="Search title or area..." value={search} onChange={(e) => setSearch(e.target.value)} />
                <button className="btn btn-primary" type="submit"><Search size={15} /> Search</button>
              </form>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Title</th><th>Type</th><th>Roz Ki Mazdoori</th><th>Positions</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {jobs.map((j) => (
                    <tr key={j.id}>
                      <td><strong>{j.title}</strong><div style={{ fontSize: 12, color: 'var(--ink-500)' }}>{j.approximate_area}</div></td>
                      <td>{j.hirer_type}</td>
                      <td>₹{j.wage_per_day}/day</td>
                      <td>{j.positions_remaining}/{j.workers_required} left</td>
                      <td><span className={`pill ${j.status === 'OPEN' ? 'pill-open' : j.status === 'HIDDEN' ? 'pill-err' : 'pill-neutral'}`}>{j.status}</span></td>
                      <td>
                        {j.status !== 'HIDDEN' && (
                          <button className="btn btn-danger" onClick={() => void hideJob(j.id)}>Hide</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {section === 'audit' && (
          <div className="card">
            <h1 style={{ margin: '0 0 12px', fontSize: 20 }}>Immutable Audit Log</h1>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Action</th><th>Entity</th><th>Entity ID</th><th>Metadata</th><th>Timestamp</th></tr></thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td><span className="pill pill-neutral">{l.action}</span></td>
                      <td>{l.entity_type}</td>
                      <td><code style={{ fontSize: 12 }}>{l.entity_id || '—'}</code></td>
                      <td><code style={{ fontSize: 12 }}>{JSON.stringify(l.metadata)}</code></td>
                      <td>{new Date(l.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
export default App;
