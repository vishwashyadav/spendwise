import React, { useState } from 'react';
import { Wallet, LogIn, UserPlus, ShieldCheck, RefreshCw } from 'lucide-react';

async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

/** Sign in, or create an account with an invite code. The first account uses the admin setup code. */
export default function AuthScreen({ setupRequired = false, onSignedIn, notice = '' }) {
  const [mode, setMode] = useState(setupRequired ? 'signup' : 'signin');
  const [form, setForm] = useState({ email: '', password: '', name: '', invite: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const { user } = mode === 'signin'
        ? await post('/api/auth/signin', { email: form.email, password: form.password })
        : await post('/api/auth/signup', form);
      onSignedIn(user);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const signup = mode === 'signup';
  return <div className="sw-auth">
    <div className="sw-auth-card sw-card">
      <div className="sw-brand" style={{ padding: 0 }}><span className="sw-brand-mark"><Wallet size={17}/></span><b>Spendwise</b></div>
      <div>
        <h1>{setupRequired ? 'Set up Spendwise' : signup ? 'Create your account' : 'Welcome back'}</h1>
        <p className="muted">{setupRequired ? 'Create the first account. It becomes the admin and can invite others.' : signup ? 'Spendwise is invite-only for now. Use the code you were given.' : 'Sign in to see your spending.'}</p>
      </div>
      {!setupRequired && <div className="sw-type-toggle" role="tablist" aria-label="Sign in or create account">
        <button type="button" role="tab" aria-selected={!signup} className={!signup ? 'is-on' : ''} onClick={() => { setMode('signin'); setError(''); }}>Sign in</button>
        <button type="button" role="tab" aria-selected={signup} className={signup ? 'is-on' : ''} onClick={() => { setMode('signup'); setError(''); }}>Create account</button>
      </div>}
      {notice && <div className="sw-notice" role="status">{notice}</div>}
      <form className="sw-auth-form" onSubmit={submit}>
        {signup && <label className="sw-field">{setupRequired ? 'Admin setup code' : 'Invite code'}<input value={form.invite} onChange={set('invite')} required autoComplete="off" autoCapitalize="characters" placeholder={setupRequired ? 'The ADMIN_SETUP_CODE secret' : 'e.g. K7MXQ2PA9D'}/></label>}
        {signup && <label className="sw-field">Your name<input value={form.name} onChange={set('name')} required maxLength={80} autoComplete="name"/></label>}
        <label className="sw-field">Email<input type="email" value={form.email} onChange={set('email')} required autoComplete="email"/></label>
        <label className="sw-field"><span>Password {signup && <em>at least 8 characters</em>}</span><input type="password" value={form.password} onChange={set('password')} required minLength={signup ? 8 : undefined} autoComplete={signup ? 'new-password' : 'current-password'}/></label>
        {error && <div className="sw-error" role="alert">{error}</div>}
        <button type="submit" className="sw-btn" disabled={busy} style={{ width: '100%', height: 46 }}>{busy ? <RefreshCw size={16} className="spin"/> : signup ? <UserPlus size={16}/> : <LogIn size={16}/>}{signup ? (setupRequired ? 'Create admin account' : 'Create account') : 'Sign in'}</button>
      </form>
      {!signup && <p className="muted" style={{ fontSize: 13 }}>Forgot your password? Ask the person who invited you to reset it.</p>}
      <div className="sw-safe"><ShieldCheck size={16}/><span>Your transactions are private to your account.</span></div>
    </div>
  </div>;
}
