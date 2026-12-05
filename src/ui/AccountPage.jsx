import React, { useEffect, useState } from 'react';
import { KeyRound, UserPlus, Copy, Check, Trash2, RefreshCw, DatabaseZap, LogOut, Sparkles } from 'lucide-react';

async function api(method, path, body) {
  const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
const when = iso => iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const inr = n => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(n) || 0);

function CopyButton({ text, label }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="sw-btn-2 sw-btn-sm" aria-label={label} onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch {} }}>{done ? <Check size={14}/> : <Copy size={14}/>}{done ? 'Copied' : 'Copy'}</button>;
}

function PasswordCard({ user, onUserChange }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '' });
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr(''); setMsg('');
    try { const r = await api('POST', '/api/account/password', form); setForm({ currentPassword: '', newPassword: '' }); setMsg('Password changed. Other devices are signed out.'); onUserChange(r.user); }
    catch (error) { setErr(error.message); } finally { setBusy(false); }
  }
  return <section className="sw-card sw-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} aria-label="Change password">
    <div><h2 style={{ fontSize: 16, fontWeight: 600 }}>Change password</h2><p className="muted" style={{ fontSize: 13, marginTop: 4 }}>{user.mustChangePassword ? 'You signed in with a temporary password. Pick your own now.' : 'Signs you out on your other devices.'}</p></div>
    <form className="sw-form-grid" onSubmit={submit}>
      <label className="sw-field">{user.mustChangePassword ? 'Temporary password' : 'Current password'}<input type="password" autoComplete="current-password" required value={form.currentPassword} onChange={e => setForm(f => ({ ...f, currentPassword: e.target.value }))}/></label>
      <label className="sw-field"><span>New password <em>8+ characters</em></span><input type="password" autoComplete="new-password" minLength={8} required value={form.newPassword} onChange={e => setForm(f => ({ ...f, newPassword: e.target.value }))}/></label>
      <div className="is-wide sw-dialog-actions" style={{ justifyContent: 'flex-start' }}><button className="sw-btn" type="submit" disabled={busy}><KeyRound size={15}/>Change password</button>{msg && <span className="pos" style={{ fontSize: 13 }}>{msg}</span>}</div>
      {err && <div className="is-wide sw-error" role="alert">{err}</div>}
    </form>
  </section>;
}

function InvitesCard() {
  const [invites, setInvites] = useState([]); const [note, setNote] = useState(''); const [err, setErr] = useState(''); const [fresh, setFresh] = useState('');
  const load = () => api('GET', '/api/admin/invites').then(r => setInvites(r.invites)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  async function create(e) { e.preventDefault(); setErr(''); try { const r = await api('POST', '/api/admin/invites', { note }); setFresh(r.invite.code); setNote(''); load(); } catch (error) { setErr(error.message); } }
  async function revoke(code) { try { await api('DELETE', '/api/admin/invites?code=' + encodeURIComponent(code)); load(); } catch (error) { setErr(error.message); } }
  return <section className="sw-card sw-list" aria-label="Invites">
    <div className="sw-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div><h2 style={{ fontSize: 16, fontWeight: 600 }}>Invites</h2><p className="muted" style={{ fontSize: 13, marginTop: 4 }}>Each code works once and expires after 14 days. Send it with the link to this app.</p></div>
      <form className="sw-inline-form" onSubmit={create}><input className="sw-input" aria-label="Who is this invite for?" placeholder="Who is it for? (optional)" maxLength={80} value={note} onChange={e => setNote(e.target.value)}/><button type="submit" className="sw-btn"><UserPlus size={15}/>Create invite</button></form>
      {fresh && <div className="sw-notice" role="status"><span>New invite code: <b style={{ fontSize: 16, letterSpacing: '.06em' }}>{fresh}</b></span><CopyButton text={fresh} label="Copy invite code"/></div>}
      {err && <div className="sw-error" role="alert">{err}</div>}
    </div>
    {invites.map(i => <div className="sw-rule" key={i.code}>
      <div className="sw-rule-copy"><div><b style={{ letterSpacing: '.05em' }}>{i.code}</b>{i.note && <span className="muted"> · {i.note}</span>}</div><p>{i.used_at ? <span className="sw-status is-done">Used by {i.used_by_email}</span> : new Date(i.expires_at) < new Date() ? <span className="sw-status">Expired</span> : <span>Expires {when(i.expires_at)}</span>}</p></div>
      {!i.used_at && <div className="sw-actions"><CopyButton text={i.code} label={'Copy invite ' + i.code}/><button type="button" className="sw-btn-2 sw-btn-sm" style={{ color: 'var(--neg)' }} aria-label={'Revoke invite ' + i.code} onClick={() => revoke(i.code)}><Trash2 size={14}/>Revoke</button></div>}
    </div>)}
  </section>;
}

function UsersCard({ me }) {
  const [users, setUsers] = useState([]); const [err, setErr] = useState(''); const [temp, setTemp] = useState(null);
  const load = () => api('GET', '/api/admin/users').then(r => setUsers(r.users)).catch(e => setErr(e.message));
  useEffect(() => { load(); }, []);
  async function reset(u) {
    if (!window.confirm(`Reset the password for ${u.email}? They will be signed out and need the temporary password you give them.`)) return;
    try { const r = await api('POST', '/api/admin/users', { userId: u.id, action: 'reset-password' }); setTemp({ email: r.email, password: r.temporaryPassword }); } catch (error) { setErr(error.message); }
  }
  async function setAi(u, enabled) { try { await api('POST', '/api/admin/users', { userId: u.id, action: 'set-ai', enabled }); load(); } catch (error) { setErr(error.message); } }
  return <section className="sw-card sw-list" aria-label="People">
    <div className="sw-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div><h2 style={{ fontSize: 16, fontWeight: 600 }}>People</h2><p className="muted" style={{ fontSize: 13, marginTop: 4 }}>You can’t see anyone’s transactions — only their account details.</p></div>
      {temp && <div className="sw-notice" role="status"><span>Temporary password for {temp.email}: <b style={{ letterSpacing: '.04em' }}>{temp.password}</b> — shown once.</span><CopyButton text={temp.password} label="Copy temporary password"/></div>}
      {err && <div className="sw-error" role="alert">{err}</div>}
    </div>
    {users.map(u => <div className="sw-rule" key={u.id}>
      <div className="sw-rule-copy"><div><b>{u.name}</b> <span className="muted">{u.email}</span></div><p>{u.is_admin && <span className="sw-status is-done">Admin</span>}<span>{u.transaction_count} transactions</span><span>Joined {when(u.created_at)}</span><span>Last sign-in {when(u.last_login_at)}</span></p></div>
      {u.id !== me.id && <div className="sw-actions">
        <button type="button" className={'sw-btn-2 sw-btn-sm' + (u.ai_enabled ? ' is-on' : '')} aria-pressed={u.ai_enabled} onClick={() => setAi(u, !u.ai_enabled)}><Sparkles size={14}/>{u.ai_enabled ? 'AI on' : 'AI off'}</button>
        <button type="button" className="sw-btn-2 sw-btn-sm" onClick={() => reset(u)}><KeyRound size={14}/>Reset password</button>
      </div>}
    </div>)}
  </section>;
}

function ImportCard({ onImportGithub }) {
  const [busy, setBusy] = useState(false); const [result, setResult] = useState(null); const [err, setErr] = useState('');
  async function run() {
    if (!window.confirm('Copy everything from your GitHub data repo into your account? Running it again only adds what’s missing: nothing is duplicated, overwritten or deleted, and the GitHub file is not changed.')) return;
    setBusy(true); setErr(''); setResult(null);
    try { setResult(await onImportGithub()); } catch (error) { setErr(error.message); } finally { setBusy(false); }
  }
  const rows = result ? [['Transactions', 'transactions'], ['Total spent', 'spent', inr], ['Total received', 'received', inr], ['Rules', 'rules'], ['Groups', 'groups'], ['Advances', 'advances'], ['Categories', 'categories']] : [];
  return <section className="sw-card sw-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} aria-label="Move data from GitHub">
    <div><h2 style={{ fontSize: 16, fontWeight: 600 }}>Move data from GitHub</h2><p className="muted" style={{ fontSize: 13, marginTop: 4 }}>One-time copy of <code>spendwise-data/data/spendwise.json</code> into your account. The GitHub file stays as a backup.</p></div>
    <button type="button" className="sw-btn" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={run}>{busy ? <RefreshCw size={15} className="spin"/> : <DatabaseZap size={15}/>}{busy ? 'Copying…' : 'Copy my GitHub data'}</button>
    {err && <div className="sw-error" role="alert">{err}</div>}
    {result && <div className="sw-table-wrap"><table><thead><tr><th>Check</th><th>GitHub file</th><th>Now in Spendwise</th><th/></tr></thead><tbody>{rows.map(([label, key, fmt = v => v]) => { const same = result.github[key] === result.database[key]; return <tr key={key}><td>{label}</td><td>{fmt(result.github[key])}</td><td>{fmt(result.database[key])}</td><td className={same ? 'sw-tag-new' : 'sw-tag-dup'}>{same ? 'Match' : 'Differs'}</td></tr>; })}</tbody></table></div>}
  </section>;
}

export default function AccountPage({ user, onUserChange, onLogout, onImportGithub, PageHeader }) {
  return <>
    <PageHeader title="Account" subtitle={`${user.name} · ${user.email}`}><button type="button" className="sw-btn-2" onClick={onLogout}><LogOut size={16}/>Sign out</button></PageHeader>
    <PasswordCard user={user} onUserChange={onUserChange}/>
    {user.isAdmin && <><InvitesCard/><UsersCard me={user}/><ImportCard onImportGithub={onImportGithub}/></>}
  </>;
}
