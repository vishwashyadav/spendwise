// Event mode: tournaments, functions, trips. One or more admins record the money,
// everyone else in the event sees it read-only. Talks to /api/events/* only;
// it never reads or writes the personal transactions document.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { Trophy, Plus, ArrowLeft, Upload, Download, Pencil, Trash2, X, Eye, Lock, Unlock, Link2, Copy, Check, UserPlus, Settings, ArrowDownLeft, ArrowUpRight, HandCoins, Undo2, RefreshCw } from 'lucide-react';
import { ENTRY_LABELS, DEFAULT_EVENT_CATEGORIES, csvRowToEntry } from '../lib/events.js';

async function api(method, path, body) {
  const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
  return data;
}
const money = n => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(n) || 0);
const day = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const when = iso => iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const dateRange = e => e.startDate ? day(e.startDate) + (e.endDate && e.endDate !== e.startDate ? ' – ' + day(e.endDate) : '') : '';
const TYPE_ICON = { collection: ArrowDownLeft, expense: ArrowUpRight, advance: HandCoins, advance_return: Undo2 };

function Dialog({ title, subtitle, onClose, children }) {
  const id = 'dlg-ev-' + String(title).replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  return <div className="sw-overlay" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="sw-dialog" role="dialog" aria-modal="true" aria-labelledby={id}>
      <div className="sw-dialog-head"><div><h3 id={id}>{title}</h3>{subtitle && <p>{subtitle}</p>}</div><button type="button" className="sw-icon-btn" aria-label="Close" onClick={onClose}><X size={18}/></button></div>
      {children}
    </div>
  </div>;
}
function Stat({ label, value, note, tone }) {
  return <div className="sw-card sw-stat"><span>{label}</span><strong className={tone || undefined}>{value}</strong>{note && <small>{note}</small>}</div>;
}
function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="sw-btn-2 sw-btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch {} }}>{done ? <Check size={14}/> : <Copy size={14}/>}{done ? 'Copied' : label}</button>;
}
const RoleBadge = ({ role }) => <span className={'sw-status' + (role === 'admin' ? ' is-done' : '')}>{role === 'admin' ? 'Admin' : 'View only'}</span>;

// ── Event list ───────────────────────────────────────────────────────────────
export default function EventsPage({ PageHeader }) {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(false);
  const load = () => api('GET', '/api/events').then(r => { setEvents(r.events); setError(''); }).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);

  if (openId) return <EventScreen id={openId} onBack={() => { setOpenId(null); load(); }}/>;

  return <>
    <PageHeader title="Events" subtitle="Tournaments, functions and trips with shared money. Admins record it, everyone else can see it.">
      <button type="button" className="sw-btn" onClick={() => setCreating(true)}><Plus size={16}/>New event</button>
    </PageHeader>
    {error && <div className="sw-error" role="alert">{error}</div>}
    {events === null && !error && <p className="muted">Loading events…</p>}
    {events && !events.length && <section className="sw-card"><div className="sw-empty"><span className="sw-empty-icon"><Trophy size={24}/></span><h3>No events yet</h3><p>Create one for a tournament or function. Add people as viewers so they can follow the money.</p><button type="button" className="sw-btn" onClick={() => setCreating(true)}><Plus size={16}/>New event</button></div></section>}
    {events && events.length > 0 && <div className="sw-event-grid">
      {events.map(e => <button type="button" key={e.id} className="sw-card sw-card-pad sw-event-card" onClick={() => setOpenId(e.id)}>
        <div className="sw-event-card-top"><span className="sw-empty-icon" style={{ width: 40, height: 40, borderRadius: 12 }}><Trophy size={18}/></span><div style={{ minWidth: 0, flex: 1 }}><b>{e.name}</b><small className="muted">{[e.kind, dateRange(e)].filter(Boolean).join(' · ') || 'No dates set'}</small></div></div>
        <div className="sw-event-card-tags"><RoleBadge role={e.role}/>{e.status === 'closed' && <span className="sw-status">Closed</span>}<span className="muted" style={{ fontSize: 12 }}>{e.members} {e.members === 1 ? 'member' : 'members'}</span></div>
        <dl className="sw-event-figures"><div><dt>Collected</dt><dd className="pos">{money(e.collected)}</dd></div><div><dt>Spent</dt><dd>{money(e.spent)}</dd></div><div><dt>Cash in hand</dt><dd>{money(e.cashInHand)}</dd></div></dl>
      </button>)}
    </div>}
    {creating && <EventForm title="New event" onClose={() => setCreating(false)} onSave={async body => { const r = await api('POST', '/api/events', body); setCreating(false); await load(); setOpenId(r.id); }}/>}
  </>;
}

function EventForm({ title, initial = {}, onClose, onSave }) {
  const [form, setForm] = useState({ name: initial.name || '', kind: initial.kind || 'Tournament', startDate: initial.startDate || '', endDate: initial.endDate || '', budget: initial.budget ?? '', description: initial.description || '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));
  return <Dialog title={title} onClose={onClose}>
    <form className="sw-form-grid" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { await onSave(form); } catch (error) { setErr(error.message); setBusy(false); } }}>
      <label className="sw-field is-wide">Event name<input required maxLength={80} value={form.name} onChange={set('name')} placeholder="e.g. Sunday Premier League 2027"/></label>
      <label className="sw-field">Type<select value={form.kind} onChange={set('kind')}>{['Tournament', 'Function', 'Trip', 'Festival', 'Other'].map(k => <option key={k}>{k}</option>)}</select></label>
      <label className="sw-field"><span>Total budget <em>optional</em></span><input type="number" min="0" step="0.01" inputMode="decimal" value={form.budget} onChange={set('budget')}/></label>
      <label className="sw-field">Starts<input type="date" value={form.startDate} onChange={set('startDate')}/></label>
      <label className="sw-field">Ends<input type="date" value={form.endDate} onChange={set('endDate')}/></label>
      <label className="sw-field is-wide"><span>Notes <em>optional</em></span><textarea rows={2} maxLength={500} value={form.description} onChange={set('description')}/></label>
      {err && <div className="is-wide sw-error" role="alert">{err}</div>}
      <div className="is-wide sw-dialog-actions"><button type="button" className="sw-btn-2" onClick={onClose}>Cancel</button><button type="submit" className="sw-btn" disabled={busy}>Save</button></div>
    </form>
  </Dialog>;
}

// ── One event (signed-in members) ────────────────────────────────────────────
function EventScreen({ id, onBack }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null);
  const load = () => api('GET', '/api/events/' + id).then(r => { setDetail(r); setError(''); }).catch(e => setError(e.message));
  useEffect(() => { load(); }, [id]);
  if (error && !detail) return <><button type="button" className="sw-btn-ghost" onClick={onBack}><ArrowLeft size={16}/>All events</button><div className="sw-error" role="alert">{error}</div></>;
  if (!detail) return <p className="muted">Loading event…</p>;

  const isAdmin = detail.myRole === 'admin';
  const canEdit = isAdmin && detail.event.status !== 'closed';
  const run = async (fn, after = load) => { try { await fn(); await after(); setError(''); } catch (e) { setError(e.message); } };
  const entryActions = canEdit ? {
    onEdit: entry => setDialog({ kind: 'entry', entry }),
    onDelete: entry => { if (window.confirm('Delete this ' + ENTRY_LABELS[entry.type].toLowerCase() + ' of ' + money(entry.amount) + '?')) run(() => api('DELETE', `/api/events/${id}/entries?entry=${encodeURIComponent(entry.id)}`)); }
  } : null;

  return <>
    <button type="button" className="sw-btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={onBack}><ArrowLeft size={16}/>All events</button>
    <EventView detail={detail} entryActions={entryActions}
      headerActions={<>
        <button type="button" className="sw-icon-btn is-bordered" aria-label="Refresh event" onClick={load}><RefreshCw size={16}/></button>
        {canEdit && <button type="button" className="sw-btn-2" onClick={() => setDialog({ kind: 'upload' })}><Upload size={15}/>Upload CSV</button>}
        {isAdmin && <button type="button" className="sw-btn-2" onClick={() => setDialog({ kind: 'settings' })}><Settings size={15}/>Manage</button>}
        {canEdit && <button type="button" className="sw-btn" onClick={() => setDialog({ kind: 'entry' })}><Plus size={16}/>Add entry</button>}
      </>}
      banner={!isAdmin ? <div className="sw-notice" role="status"><Eye size={16}/><span>You can see everything in this event. Only its admins can change it.</span><button type="button" className="sw-btn-2 sw-btn-sm" onClick={() => { if (window.confirm('Leave this event? You will lose access until an admin adds you again.')) run(() => api('DELETE', `/api/events/${id}/members?user=${encodeURIComponent(detail.me)}`), onBack); }}>Leave</button></div>
        : detail.event.status === 'closed' ? <div className="sw-notice" role="status"><Lock size={16}/><span>This event is closed, so entries are locked.</span><button type="button" className="sw-btn-2 sw-btn-sm" onClick={() => run(() => api('PATCH', '/api/events/' + id, { status: 'active' }))}><Unlock size={14}/>Reopen</button></div> : null}
      budgetAction={canEdit ? () => setDialog({ kind: 'budget' }) : null}
      membersPanel={<MembersPanel id={id} detail={detail} isAdmin={isAdmin} run={run}/>}
    />
    {error && <div className="sw-error" role="alert">{error}</div>}
    {dialog?.kind === 'entry' && <EntryForm entry={dialog.entry} detail={detail} onClose={() => setDialog(null)} onSave={async entry => {
      if (dialog.entry) await api('PUT', `/api/events/${id}/entries?entry=${encodeURIComponent(dialog.entry.id)}`, { entry });
      else await api('POST', `/api/events/${id}/entries`, { entry });
      setDialog(null); await load();
    }}/>}
    {dialog?.kind === 'upload' && <UploadDialog onClose={() => setDialog(null)} onUpload={async entries => { const r = await api('POST', `/api/events/${id}/entries`, { entries }); setDialog(null); await load(); return r; }}/>}
    {dialog?.kind === 'budget' && <BudgetForm detail={detail} onClose={() => setDialog(null)} onSave={async budgetLines => { await api('PATCH', '/api/events/' + id, { budgetLines }); setDialog(null); await load(); }}/>}
    {dialog?.kind === 'settings' && <SettingsDialog id={id} detail={detail} onClose={() => setDialog(null)} onChanged={load} onDeleted={onBack}/>}
  </>;
}

// ── Shared read view (members and public link) ───────────────────────────────
export function EventView({ detail, entryActions = null, headerActions = null, banner = null, budgetAction = null, membersPanel = null }) {
  const { event, summary, entries, activity } = detail;
  const [tab, setTab] = useState('entries');
  const [filter, setFilter] = useState('all');
  const tabs = [['entries', 'Entries'], ['budget', 'Budget'], ['advances', 'Advances'], ...(membersPanel ? [['members', 'Members']] : []), ['activity', 'Activity']];
  const shown = filter === 'all' ? entries : entries.filter(e => e.type === filter);
  const exportCsv = () => {
    const csv = Papa.unparse(entries.map(e => ({ Date: e.date, Type: ENTRY_LABELS[e.type], Amount: e.amount, Category: e.category, Party: e.party, 'Advance holder': e.holder, Note: e.note })));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = (event.name || 'event').replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-entries.csv'; a.click(); URL.revokeObjectURL(a.href);
  };
  const budgetPct = summary.budget > 0 ? Math.round(summary.spent / summary.budget * 100) : null;

  return <>
    <header className="sw-page-head">
      <div><h1>{event.name}</h1><p>{[event.kind, dateRange(event), event.status === 'closed' ? 'Closed' : null, detail.organiser ? 'Organised by ' + detail.organiser : null].filter(Boolean).join(' · ')}</p>{event.description && <p>{event.description}</p>}</div>
      <div className="sw-actions">{detail.myRole && <RoleBadge role={detail.myRole}/>}<button type="button" className="sw-btn-2" onClick={exportCsv} disabled={!entries.length}><Download size={15}/>Export</button>{headerActions}</div>
    </header>
    {banner}
    <div className="sw-stats">
      <Stat label="Collected" value={money(summary.collected)} tone="pos" note={`${entries.filter(e => e.type === 'collection').length} collections`}/>
      <Stat label="Spent" value={money(summary.spent)} note={budgetPct !== null ? `${budgetPct}% of ${money(summary.budget)} budget` : 'No budget set'}/>
      <Stat label="Cash in hand" value={money(summary.cashInHand)} tone={summary.cashInHand < 0 ? 'neg' : undefined} note="With the organiser now"/>
      <Stat label="With volunteers" value={money(summary.outstandingAdvances)} note="Advances not yet spent or returned"/>
    </div>
    {summary.budget > 0 && <div className="sw-card sw-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="sw-bar-top sw-event-budget-top"><span>Budget used</span><span><b>{money(summary.spent)}</b><small> of {money(summary.budget)} · {summary.budgetLeft >= 0 ? money(summary.budgetLeft) + ' left' : money(-summary.budgetLeft) + ' over'}</small></span></div>
      <div className={'sw-track is-lg' + (summary.budgetLeft < 0 ? ' is-neg' : '')}><i style={{ width: Math.min(100, budgetPct) + '%' }}/></div>
    </div>}
    <div className="sw-seg sw-event-tabs" role="tablist" aria-label="Event sections">{tabs.map(([k, l]) => <button type="button" role="tab" aria-selected={tab === k} key={k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>

    {tab === 'entries' && <section className="sw-card sw-list">
      <div className="sw-list-head" style={{ flexWrap: 'wrap' }}><h2>Entries</h2><div className="sw-event-filters">{[['all', 'All'], ['collection', 'Collections'], ['expense', 'Expenses'], ['advance', 'Advances'], ['advance_return', 'Returns']].map(([k, l]) => <button type="button" key={k} className={'sw-chip' + (filter === k ? ' is-on' : '')} onClick={() => setFilter(k)}>{l}</button>)}</div></div>
      {shown.length ? shown.map(e => <EntryRow key={e.id} entry={e} actions={entryActions}/>) : <div className="sw-empty"><h3>No entries yet</h3><p>{entryActions ? 'Add collections and expenses as they happen, or upload a CSV.' : 'The organiser hasn’t added anything here yet.'}</p></div>}
    </section>}

    {tab === 'budget' && <section className="sw-card sw-card-pad">
      <div className="sw-card-head"><h2>Budget vs actual</h2>{budgetAction && <button type="button" className="sw-btn-2 sw-btn-sm" onClick={budgetAction}><Pencil size={14}/>Edit budget plan</button>}</div>
      {summary.categories.length ? <div className="sw-bar-list">{summary.categories.map(c => {
        const pct = c.planned > 0 ? c.actual / c.planned * 100 : (c.actual > 0 ? 100 : 0);
        return <div className="sw-bar-body" key={c.category}>
          <div className="sw-bar-top"><span>{c.category}</span><span><b className={c.over ? 'neg' : undefined}>{money(c.actual)}</b><small> {c.planned > 0 ? 'of ' + money(c.planned) : 'not budgeted'}</small></span></div>
          <div className={'sw-track' + (c.over ? ' is-neg' : '')}><i style={{ width: Math.max(2, Math.min(100, pct)) + '%' }}/></div>
          {c.over && <small className="neg">{money(c.actual - c.planned)} over budget</small>}
        </div>;
      })}</div> : <p className="muted">{budgetAction ? 'Plan how much goes to each head (ground, trophies, food…) to track it here.' : 'No budget plan yet.'}</p>}
    </section>}

    {tab === 'advances' && <section className="sw-card sw-list">
      <div className="sw-list-head"><h2>Advances to volunteers</h2></div>
      {summary.advanceHolders.length ? summary.advanceHolders.map(h => <div className="sw-rule" key={h.name}>
        <div className="sw-rule-copy"><div><b>{h.name}</b></div><p>Given {money(h.given)} · Spent {money(h.spent)} · Returned {money(h.returned)}</p></div>
        <div style={{ textAlign: 'right' }}><b className={h.balance < 0 ? 'neg' : undefined}>{money(Math.abs(h.balance))}</b><div className="muted" style={{ fontSize: 12 }}>{h.balance > 0 ? 'still with them' : h.balance < 0 ? 'owed to them' : 'settled'}</div></div>
      </div>) : <div className="sw-empty"><p>No advances. When cash is handed to someone to spend, record it as “Advance given”, then mark expenses as paid from their advance.</p></div>}
    </section>}

    {tab === 'members' && membersPanel}

    {tab === 'activity' && <section className="sw-card sw-list">
      <div className="sw-list-head"><h2>Activity</h2><span className="muted" style={{ fontSize: 13 }}>Every change is logged</span></div>
      {activity.length ? activity.map((a, i) => <div className="sw-rule" key={i}><div className="sw-rule-copy"><div><b>{a.action}</b>{a.detail && <span className="muted"> · {a.detail}</span>}</div><p>{a.by} · {when(a.at)}</p></div></div>) : <div className="sw-empty"><p>Nothing yet.</p></div>}
    </section>}
  </>;
}

function EntryRow({ entry: e, actions }) {
  const Icon = TYPE_ICON[e.type] || ArrowUpRight;
  const incoming = e.type === 'collection' || e.type === 'advance_return';
  const sub = [ENTRY_LABELS[e.type], e.type === 'expense' ? e.category : null, e.holder ? (e.type === 'expense' ? 'from ' + e.holder + '’s advance' : e.holder) : null, day(e.date)].filter(Boolean).join(' · ');
  return <div className="sw-row">
    <span className={'sw-event-type is-' + e.type}><Icon size={16}/></span>
    <div className="sw-row-copy"><b>{e.party || e.note || ENTRY_LABELS[e.type]}</b><span>{sub}{e.note && e.party ? ' · ' + e.note : ''}</span></div>
    <span className={'sw-amount' + (incoming ? ' is-in' : '')}>{incoming ? '+' : '−'}{money(e.amount)}</span>
    {actions && <div className="sw-actions" style={{ gap: 2 }}><button type="button" className="sw-icon-btn" aria-label="Edit entry" onClick={() => actions.onEdit(e)}><Pencil size={15}/></button><button type="button" className="sw-icon-btn" aria-label="Delete entry" onClick={() => actions.onDelete(e)}><Trash2 size={15}/></button></div>}
  </div>;
}

function EntryForm({ entry, detail, onClose, onSave }) {
  const [form, setForm] = useState({ type: entry?.type || 'expense', amount: entry?.amount ?? '', date: entry?.date || today(), category: entry?.category || '', party: entry?.party || '', holder: entry?.holder || '', note: entry?.note || '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));
  const categories = useMemo(() => [...new Set([...detail.budgetLines.map(l => l.category), ...detail.entries.filter(e => e.type === 'expense').map(e => e.category), ...DEFAULT_EVENT_CATEGORIES].filter(Boolean))], [detail]);
  const holders = useMemo(() => [...new Set(detail.entries.filter(e => e.type === 'advance').map(e => e.holder).filter(Boolean))], [detail]);
  const partyLabel = { collection: 'Received from', expense: 'Paid to', advance: 'Purpose', advance_return: 'Note' }[form.type];
  return <Dialog title={entry ? 'Edit entry' : 'Add entry'} onClose={onClose}>
    <form className="sw-form-grid" onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { await onSave(form); } catch (error) { setErr(error.message); setBusy(false); } }}>
      <div className="is-wide sw-seg" role="radiogroup" aria-label="Entry type" style={{ flexWrap: 'wrap' }}>{Object.entries(ENTRY_LABELS).map(([k, l]) => <button type="button" role="radio" aria-checked={form.type === k} key={k} className={form.type === k ? 'is-on' : ''} onClick={() => setForm(f => ({ ...f, type: k }))}>{l}</button>)}</div>
      <label className="sw-field">Amount (₹)<input required type="number" min="0.01" step="0.01" inputMode="decimal" value={form.amount} onChange={set('amount')}/></label>
      <label className="sw-field">Date<input required type="date" value={form.date} onChange={set('date')}/></label>
      {form.type === 'expense' && <label className="sw-field">Category<input list="ev-cats" required value={form.category} onChange={set('category')} placeholder="e.g. Trophies & prizes"/><datalist id="ev-cats">{categories.map(c => <option key={c} value={c}/>)}</datalist></label>}
      {(form.type === 'advance' || form.type === 'advance_return') && <label className="sw-field">{form.type === 'advance' ? 'Given to' : 'Returned by'}<input list="ev-holders" required maxLength={80} value={form.holder} onChange={set('holder')} placeholder="Volunteer’s name"/><datalist id="ev-holders">{holders.map(h => <option key={h} value={h}/>)}</datalist></label>}
      <label className="sw-field"><span>{partyLabel} <em>optional</em></span><input maxLength={80} value={form.party} onChange={set('party')} placeholder={form.type === 'collection' ? 'Team, player or sponsor' : form.type === 'expense' ? 'Shop or person' : ''}/></label>
      {form.type === 'expense' && <label className="sw-field"><span>Paid from an advance? <em>optional</em></span><select value={form.holder} onChange={set('holder')}><option value="">No, paid by the organiser</option>{[...new Set([...holders, form.holder].filter(Boolean))].map(h => <option key={h} value={h}>Yes, {h}’s advance</option>)}</select></label>}
      <label className="sw-field is-wide"><span>Note <em>optional</em></span><input maxLength={300} value={form.note} onChange={set('note')}/></label>
      {err && <div className="is-wide sw-error" role="alert">{err}</div>}
      <div className="is-wide sw-dialog-actions"><button type="button" className="sw-btn-2" onClick={onClose}>Cancel</button><button type="submit" className="sw-btn" disabled={busy}>{entry ? 'Save changes' : 'Add entry'}</button></div>
    </form>
  </Dialog>;
}

function UploadDialog({ onClose, onUpload }) {
  const [rows, setRows] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const parse = file => Papa.parse(file, { header: true, skipEmptyLines: true, complete: res => {
    const parsed = res.data.map((row, i) => ({ row: i + 2, ...csvRowToEntry(row) }));
    setRows(parsed); setErr('');
  }, error: e => setErr(e.message) });
  const good = rows?.filter(r => r.entry) || [], bad = rows?.filter(r => r.error) || [];
  const sample = 'Date,Type,Amount,Category,Party,Holder,Note\n2027-01-05,Collection,2000,,Team Tigers,,Entry fee\n2027-01-06,Expense,4500,Trophies & prizes,Sharma Sports,,\n2027-01-06,Advance,3000,,,Ravi,For water and snacks\n2027-01-07,Expense,1200,Food & drinks,Local shop,Ravi,';
  return <Dialog title="Upload entries" subtitle="CSV columns: Date, Type (Collection / Expense / Advance / Advance return), Amount, and optionally Category, Party, Holder, Note." onClose={onClose}>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <button type="button" className="sw-btn" onClick={() => input.current?.click()}><Upload size={15}/>Choose CSV</button>
      <button type="button" className="sw-btn-2" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([sample], { type: 'text/csv' })); a.download = 'event-entries-template.csv'; a.click(); }}><Download size={15}/>Template</button>
      <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={e => { const f = e.target.files?.[0]; if (f) parse(f); e.target.value = ''; }}/>
    </div>
    {rows && <div className="sw-notice" role="status"><span><b>{good.length}</b> rows ready{bad.length ? <>, <b className="neg">{bad.length}</b> with problems (they’ll be skipped)</> : ''}. Total {money(good.reduce((n, r) => n + r.entry.amount, 0))}.</span></div>}
    {bad.length > 0 && <ul className="muted" style={{ fontSize: 13, paddingLeft: 18, maxHeight: 140, overflow: 'auto' }}>{bad.slice(0, 20).map(r => <li key={r.row}>Row {r.row}: {r.error}</li>)}</ul>}
    {err && <div className="sw-error" role="alert">{err}</div>}
    <div className="sw-dialog-actions"><button type="button" className="sw-btn-2" onClick={onClose}>Cancel</button><button type="button" className="sw-btn" disabled={!good.length || busy} onClick={async () => { setBusy(true); setErr(''); try { await onUpload(good.map(r => r.entry)); } catch (e) { setErr(e.message); setBusy(false); } }}>Add {good.length || ''} entries</button></div>
  </Dialog>;
}

function BudgetForm({ detail, onClose, onSave }) {
  const [lines, setLines] = useState(detail.budgetLines.length ? detail.budgetLines.map(l => ({ category: l.category, amount: l.amount })) : DEFAULT_EVENT_CATEGORIES.slice(0, 5).map(category => ({ category, amount: '' })));
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const total = lines.reduce((n, l) => n + (Number(l.amount) || 0), 0);
  const update = (i, k, v) => setLines(ls => ls.map((l, j) => j === i ? { ...l, [k]: v } : l));
  return <Dialog title="Budget plan" subtitle="How much you plan to spend on each head. Leave a row empty to drop it." onClose={onClose}>
    <form style={{ display: 'flex', flexDirection: 'column', gap: 10 }} onSubmit={async e => { e.preventDefault(); setBusy(true); setErr(''); try { await onSave(lines.filter(l => l.category.trim() && Number(l.amount) > 0)); } catch (error) { setErr(error.message); setBusy(false); } }}>
      {lines.map((l, i) => <div key={i} style={{ display: 'flex', gap: 8 }}>
        <input className="sw-input" aria-label={'Category ' + (i + 1)} value={l.category} maxLength={60} onChange={e => update(i, 'category', e.target.value)} placeholder="Category"/>
        <input className="sw-input" aria-label={'Amount ' + (i + 1)} style={{ maxWidth: 140 }} type="number" min="0" step="0.01" inputMode="decimal" value={l.amount} onChange={e => update(i, 'amount', e.target.value)} placeholder="₹"/>
        <button type="button" className="sw-icon-btn" aria-label={'Remove row ' + (i + 1)} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}><X size={16}/></button>
      </div>)}
      <button type="button" className="sw-btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setLines(ls => [...ls, { category: '', amount: '' }])}><Plus size={15}/>Add row</button>
      <p className="muted" style={{ fontSize: 13 }}>Total budget: <b>{money(total)}</b>{total > 0 ? ' (this replaces the single total budget)' : ''}</p>
      {err && <div className="sw-error" role="alert">{err}</div>}
      <div className="sw-dialog-actions"><button type="button" className="sw-btn-2" onClick={onClose}>Cancel</button><button type="submit" className="sw-btn" disabled={busy}>Save plan</button></div>
    </form>
  </Dialog>;
}

function MembersPanel({ id, detail, isAdmin, run }) {
  const [email, setEmail] = useState(''); const [role, setRole] = useState('viewer');
  return <section className="sw-card sw-list">
    <div className="sw-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div><h2 style={{ fontSize: 16, fontWeight: 600 }}>Members</h2><p className="muted" style={{ fontSize: 13, marginTop: 4 }}>Viewers see everything but can’t change anything. Admins can add and edit entries.</p></div>
      {isAdmin && <form className="sw-inline-form" onSubmit={e => { e.preventDefault(); run(async () => { await api('POST', `/api/events/${id}/members`, { email, role }); setEmail(''); }); }}>
        <input className="sw-input" type="email" required aria-label="Member email" placeholder="Their Spendwise email" value={email} onChange={e => setEmail(e.target.value)}/>
        <select className="sw-input" style={{ maxWidth: 130 }} aria-label="Role" value={role} onChange={e => setRole(e.target.value)}><option value="viewer">Viewer</option><option value="admin">Admin</option></select>
        <button type="submit" className="sw-btn"><UserPlus size={15}/>Add</button>
      </form>}
    </div>
    {detail.members.map(m => <div className="sw-rule" key={m.userId}>
      <div className="sw-rule-copy"><div><b>{m.name}</b>{m.userId === detail.me && <span className="muted"> (you)</span>}</div><p>{m.email && <span>{m.email}</span>}{m.isOwner ? <span className="sw-status is-done">Creator</span> : <RoleBadge role={m.role}/>}</p></div>
      {isAdmin && !m.isOwner && <div className="sw-actions">
        <select className="sw-input" style={{ height: 34, width: 'auto' }} aria-label={'Role for ' + m.name} value={m.role} onChange={e => run(() => api('PATCH', `/api/events/${id}/members`, { userId: m.userId, role: e.target.value }))}><option value="viewer">Viewer</option><option value="admin">Admin</option></select>
        <button type="button" className="sw-btn-2 sw-btn-sm" style={{ color: 'var(--neg)' }} onClick={() => { if (window.confirm('Remove ' + m.name + ' from this event?')) run(() => api('DELETE', `/api/events/${id}/members?user=${encodeURIComponent(m.userId)}`)); }}><Trash2 size={14}/>Remove</button>
      </div>}
    </div>)}
  </section>;
}

function SettingsDialog({ id, detail, onClose, onChanged, onDeleted }) {
  const [editing, setEditing] = useState(false); const [err, setErr] = useState('');
  const [token, setToken] = useState(detail.shareToken || null);
  const link = token ? `${location.origin}/?event=${token}` : '';
  const act = async (fn, close = false) => { setErr(''); try { await fn(); await onChanged(); if (close) onClose(); } catch (e) { setErr(e.message); } };
  if (editing) return <EventForm title="Edit event" initial={{ ...detail.event, budget: detail.event.budget ?? '' }} onClose={() => setEditing(false)} onSave={async form => { await api('PATCH', '/api/events/' + id, form); await onChanged(); onClose(); }}/>;
  const closed = detail.event.status === 'closed';
  return <Dialog title="Manage event" onClose={onClose}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <button type="button" className="sw-btn-2" style={{ alignSelf: 'flex-start' }} onClick={() => setEditing(true)}><Pencil size={15}/>Edit name, dates and total budget</button>
      <div className="sw-card sw-card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <b style={{ fontSize: 14 }}><Link2 size={14} style={{ verticalAlign: '-2px' }}/> Public read-only link</b>
        <p className="muted" style={{ fontSize: 13 }}>Anyone with the link can see totals, entries and the budget, without an account. Member emails stay hidden.</p>
        {token ? <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><code style={{ fontSize: 12, wordBreak: 'break-all', flex: '1 1 200px' }}>{link}</code><CopyButton text={link} label="Copy link"/></div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button type="button" className="sw-btn-2 sw-btn-sm" onClick={() => act(async () => setToken((await api('PATCH', '/api/events/' + id, { share: 'rotate' })).shareToken))}>Make a new link</button><button type="button" className="sw-btn-2 sw-btn-sm" onClick={() => act(async () => { await api('PATCH', '/api/events/' + id, { share: false }); setToken(null); })}>Turn off</button></div>
        </> : <button type="button" className="sw-btn sw-btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => act(async () => setToken((await api('PATCH', '/api/events/' + id, { share: true })).shareToken))}>Turn on link</button>}
      </div>
      <button type="button" className="sw-btn-2" style={{ alignSelf: 'flex-start' }} onClick={() => act(() => api('PATCH', '/api/events/' + id, { status: closed ? 'active' : 'closed' }), true)}>{closed ? <><Unlock size={15}/>Reopen event</> : <><Lock size={15}/>Close event (locks entries)</>}</button>
      {detail.isOwner && <button type="button" className="sw-btn is-danger" style={{ alignSelf: 'flex-start' }} onClick={() => { if (window.confirm(`Delete “${detail.event.name}” and all its entries for everyone? This can’t be undone.`)) act(async () => { await api('DELETE', '/api/events/' + id); onDeleted(); }); }}><Trash2 size={15}/>Delete event</button>}
      {err && <div className="sw-error" role="alert">{err}</div>}
    </div>
  </Dialog>;
}

// ── Public link page (no sign-in) ────────────────────────────────────────────
export function PublicEventPage({ token }) {
  const [detail, setDetail] = useState(null); const [error, setError] = useState('');
  useEffect(() => { api('GET', '/api/public/event?token=' + encodeURIComponent(token)).then(setDetail).catch(e => setError(e.message)); }, [token]);
  return <div className="sw-public-event">
    <div className="sw-public-brand"><Trophy size={18}/><b>Spendwise</b><span className="muted">· read-only event view</span></div>
    {error && <section className="sw-card"><div className="sw-empty"><h3>Can’t open this event</h3><p>{error}</p></div></section>}
    {!detail && !error && <p className="muted">Loading…</p>}
    {detail && <EventView detail={detail}/>}
  </div>;
}
