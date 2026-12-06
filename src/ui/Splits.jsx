import React, { useMemo, useState } from 'react';
import { Users, Check, CheckCircle2, Bell, Split, Plus, X, ArrowLeft, Link2, Banknote, Pencil, Trash2, ShieldCheck, ChevronRight } from 'lucide-react';
import { CategoryIcon } from './categoryMeta.jsx';
import { ME, computeShares, balances, ledger, suggestSettlement, settlementCandidates, shareOf } from '../lib/splits.js';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const PALETTE = [['#E0E7FF', '#3730A3'], ['#FCE7F3', '#BE185D'], ['#DCFCE7', '#15803D'], ['#FEF3C7', '#92400E'], ['#E0F2FE', '#0369A1'], ['#F3E8FF', '#7E22CE']];
const colorFor = name => PALETTE[[...String(name)].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];

export function Avatar({ name, size = 36, me = false }) {
  const [bg, fg] = me ? ['#0F172A', '#FFFFFF'] : colorFor(name);
  return <span className="sw-avatar" aria-hidden="true" style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.round(size * 0.4) }}>{String(name || '?').trim().slice(0, 1).toUpperCase()}</span>;
}

const niceDate = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const nameOf = (people, id) => id === ME ? 'You' : (people.find(p => p.id === id)?.name || 'Someone');

/** Dialog to split an existing payment, or to add a shared expense nobody recorded as a transaction. */
export function SplitDialog({ draft, data, save, money, categoryOptions, subcategoryOptions, Dialog, onClose }) {
  const people = data.people || [];
  const existing = draft.split || null;
  const tx = draft.transaction || null;
  const [newPeople, setNewPeople] = useState([]);
  const allPeople = [...people, ...newPeople];
  const [form, setForm] = useState(() => existing ? {
    title: existing.title || '', date: existing.date || today(), total: String(existing.total || ''), category: existing.category || 'Other', subcategory: existing.subcategory || '',
    paidBy: existing.paidBy || ME, method: existing.method || 'equal',
    participants: (existing.shares || []).map(s => s.personId),
    values: Object.fromEntries((existing.shares || []).map(s => [s.personId, s.value ?? s.amount]))
  } : {
    title: tx ? (tx.description || tx.payee || 'Shared payment') : '', date: tx?.date || today(), total: tx ? String(tx.amount) : '', category: tx?.category || 'Other', subcategory: tx?.subcategory || '',
    paidBy: ME, method: 'equal', participants: [ME, ...(draft.personId ? [draft.personId] : [])], values: {}
  });
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');
  const set = patch => setForm(f => ({ ...f, ...patch }));
  const total = Number(form.total) || 0;
  const result = computeShares(total, form.method, form.participants, form.values);
  const others = form.participants.filter(id => id !== ME);

  function toggle(id) {
    if (id === ME) return;
    set({ participants: form.participants.includes(id) ? form.participants.filter(x => x !== id) : [...form.participants, id], paidBy: form.paidBy === id && form.participants.includes(id) ? ME : form.paidBy });
  }
  function addPerson(e) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    const found = allPeople.find(p => p.name.toLowerCase() === name.toLowerCase());
    const person = found || { id: crypto.randomUUID(), name, createdAt: new Date().toISOString() };
    if (!found) setNewPeople(list => [...list, person]);
    set({ participants: [...new Set([...form.participants, person.id])] });
    setNewName('');
  }
  async function submit(e) {
    e.preventDefault();
    if (!tx && !form.title.trim()) return setError('Give it a name, like “Parents’ insurance”.');
    if (!others.length) return setError('Pick at least one other person.');
    if (result.error) return setError(result.error);
    if (form.paidBy !== ME && !form.participants.includes(form.paidBy)) return setError('The person who paid must be part of the split.');
    const split = {
      id: existing?.id || crypto.randomUUID(), transactionId: tx ? tx.id : (existing?.transactionId || null),
      title: form.title.trim() || 'Shared payment', date: form.date, total, category: form.category, subcategory: form.subcategory,
      paidBy: tx ? ME : form.paidBy, method: form.method, shares: result.shares, createdAt: existing?.createdAt || new Date().toISOString()
    };
    const splits = [...(data.splits || []).filter(s => s.id !== split.id && !(tx && s.transactionId === tx.id)), split];
    const ok = await save({ ...data, people: [...people, ...newPeople.filter(p => split.shares.some(s => s.personId === p.id))], splits });
    if (ok !== false) onClose();
  }
  async function remove() {
    if (!existing || !window.confirm('Remove this split? Balances update straight away.')) return;
    const ok = await save({ ...data, splits: (data.splits || []).filter(s => s.id !== existing.id) });
    if (ok !== false) onClose();
  }

  const methods = [['equal', 'Equally'], ['exact', 'Exact ₹'], ['percent', '%'], ['shares', 'Shares']];
  const summary = !result.error && others.length ? (form.paidBy === ME || tx
    ? others.map(id => `${nameOf(allPeople, id)} owes you ${money(shareOf({ shares: result.shares }, id))}`).join(' · ')
    : `You owe ${nameOf(allPeople, form.paidBy)} ${money(shareOf({ shares: result.shares }, ME))}`) : '';

  return <Dialog title={existing ? 'Edit split' : tx ? 'Split this payment' : 'Add shared expense'} onClose={onClose}>
    <form className="sw-split-form" onSubmit={submit}>
      {tx ? <div className="sw-split-tx"><CategoryIcon category={tx.category} size={40}/><div><b>{tx.description || tx.payee}</b><span>{tx.category}{tx.subcategory ? ' › ' + tx.subcategory : ''} · {niceDate(tx.date)}</span></div><strong>{money(tx.amount)}</strong></div> : <div className="sw-form-grid">
        <label className="sw-field is-wide">What was it?<input value={form.title} onChange={e => set({ title: e.target.value })} placeholder="e.g. Parents’ health insurance" maxLength={120} required/></label>
        <label className="sw-field">Total (₹)<input type="number" min="0.01" step="0.01" inputMode="decimal" value={form.total} onChange={e => set({ total: e.target.value })} required/></label>
        <label className="sw-field">Date<input type="date" value={form.date} onChange={e => set({ date: e.target.value })} required/></label>
        <label className="sw-field">Category<select value={form.category} onChange={e => set({ category: e.target.value, subcategory: '' })}>{categoryOptions.map(c => <option key={c}>{c}</option>)}</select></label>
        <label className="sw-field">Subcategory<select value={form.subcategory} onChange={e => set({ subcategory: e.target.value })}><option value="">None</option>{subcategoryOptions(form.category).map(c => <option key={c}>{c}</option>)}</select></label>
      </div>}

      <div className="sw-split-block">
        <p className="lbl">Split between</p>
        <div className="sw-chips">
          <span className="sw-chip is-on"><Check size={12}/>You</span>
          {allPeople.map(p => <button type="button" key={p.id} className={'sw-chip' + (form.participants.includes(p.id) ? ' is-on' : '')} aria-pressed={form.participants.includes(p.id)} onClick={() => toggle(p.id)}>{form.participants.includes(p.id) && <Check size={12}/>}{p.name}</button>)}
        </div>
        <div className="sw-inline-form" role="group" aria-label="Add a person"><input className="sw-input" aria-label="New person’s name" placeholder="Add a person, e.g. Brother" value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addPerson(e); }} maxLength={60}/><button type="button" className="sw-btn-2" onClick={addPerson}><Plus size={15}/>Add</button></div>
      </div>

      {!tx && others.length > 0 && <div className="sw-split-block"><p className="lbl">Paid by</p><div className="sw-seg-full" role="group" aria-label="Paid by">{[ME, ...others].map(id => <button type="button" key={id} className={form.paidBy === id ? 'is-on' : ''} aria-pressed={form.paidBy === id} onClick={() => set({ paidBy: id })}>{nameOf(allPeople, id)}</button>)}</div></div>}

      <div className="sw-split-block"><p className="lbl">How to split</p><div className="sw-seg-full" role="group" aria-label="How to split">{methods.map(([v, l]) => <button type="button" key={v} className={form.method === v ? 'is-on' : ''} aria-pressed={form.method === v} onClick={() => set({ method: v, values: {} })}>{l}</button>)}</div></div>

      <div className="sw-share-list">
        {form.participants.map(id => { const share = result.shares.find(s => s.personId === id); return <div className="sw-share-row" key={id}>
          <Avatar name={nameOf(allPeople, id)} size={34} me={id === ME}/>
          <div className="sw-share-copy"><b>{nameOf(allPeople, id)}</b><span>{id === ME ? 'Your share — counts as your spending' : (form.paidBy === ME || tx) ? 'Owes you' : form.paidBy === id ? 'Paid' : 'Their share'}</span></div>
          {form.method === 'equal' ? <span className="sw-share-amt">{money(share?.amount || 0)}</span> : <label className="sw-share-input"><span className="sr-only">{form.method === 'exact' ? 'Amount' : form.method === 'percent' ? 'Percent' : 'Shares'} for {nameOf(allPeople, id)}</span><input type="number" min="0" step={form.method === 'shares' ? '1' : '0.01'} inputMode="decimal" value={form.values[id] ?? ''} placeholder={form.method === 'percent' ? '%' : form.method === 'shares' ? '1' : '₹'} onChange={e => set({ values: { ...form.values, [id]: e.target.value } })}/>{form.method !== 'exact' && <em>{money(share?.amount || 0)}</em>}</label>}
        </div>; })}
        <p className={'sw-split-check' + (result.error ? ' is-bad' : '')}>{result.error ? result.error : <><CheckCircle2 size={15}/>Adds up to {money(total)}</>}</p>
      </div>

      {summary && <div className="sw-split-summary"><b>{summary}</b><span>Your spending counts {money(shareOf({ shares: result.shares }, ME))}{form.paidBy === ME || tx ? `, not ${money(total)}` : ''}.</span></div>}
      {error && <div className="sw-error" role="alert">{error}</div>}
      <div className="sw-dialog-actions">{existing && <button type="button" className="sw-btn-2" style={{ marginRight: 'auto', color: 'var(--neg)' }} onClick={remove}><Trash2 size={15}/>Remove split</button>}<button type="button" className="sw-btn-2" onClick={onClose}>Cancel</button><button type="submit" className="sw-btn"><Split size={16}/>{existing ? 'Save changes' : 'Save split'}</button></div>
    </form>
  </Dialog>;
}

/** Record money that settles a balance, optionally linked to the real UPI transaction. */
export function SettleDialog({ person, balance, suggestion, data, save, money, Dialog, onClose }) {
  const [direction, setDirection] = useState(balance < 0 ? 'out' : 'in');
  const [amount, setAmount] = useState(String(Math.abs(balance) || ''));
  const [date, setDate] = useState(suggestion?.date || today());
  const [linkId, setLinkId] = useState(suggestion && (balance > 0 ? 'in' : 'out') === (balance < 0 ? 'out' : 'in') ? suggestion.id : '');
  const [error, setError] = useState('');
  const candidates = useMemo(() => settlementCandidates(person, direction, data.transactions, data.splits, data.settlements), [person, direction, data]);
  const pick = t => { setLinkId(t ? t.id : ''); if (t) { setAmount(String(t.amount)); setDate(t.date || today()); } };
  async function submit(e) {
    e.preventDefault();
    const n = Number(amount);
    if (!(n > 0)) return setError('Enter an amount.');
    const settlement = { id: crypto.randomUUID(), personId: person.id, amount: Math.round(n * 100) / 100, date, direction, transactionId: linkId || null, createdAt: new Date().toISOString() };
    const ok = await save({ ...data, settlements: [...(data.settlements || []), settlement] });
    if (ok !== false) onClose();
  }
  return <Dialog title={`Settle up with ${person.name}`} small onClose={onClose}>
    <form className="sw-split-form" onSubmit={submit}>
      <div className="sw-split-block"><p className="lbl">Who paid</p><div className="sw-seg-full" role="group" aria-label="Who paid">{[['in', `${person.name} paid me`], ['out', `I paid ${person.name}`]].map(([v, l]) => <button type="button" key={v} className={direction === v ? 'is-on' : ''} aria-pressed={direction === v} onClick={() => { setDirection(v); setLinkId(''); }}>{l}</button>)}</div></div>
      <label className="sw-field">Amount (₹)<input className="sw-big-amount" type="number" min="0.01" step="0.01" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} required/></label>
      {Math.abs(balance) > 0 && Number(amount) !== Math.abs(balance) && <button type="button" className="sw-btn-ghost sw-btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAmount(String(Math.abs(balance)))}>Use full {money(Math.abs(balance))}</button>}
      <div className="sw-split-block"><p className="lbl">How was it paid?</p>
        <div className="sw-pick-list" role="radiogroup" aria-label="Linked transaction">
          <label className={'sw-row' + (!linkId ? ' is-selected' : '')}><input type="radio" name="settle-link" checked={!linkId} onChange={() => pick(null)}/><span className="sw-cat-icon" style={{ width: 34, height: 34, background: '#F1F5F9', color: '#475569' }}><Banknote size={16}/></span><div className="sw-row-copy"><b>Cash or another way</b><span>Not in your transactions</span></div></label>
          {candidates.map(t => <label key={t.id} className={'sw-row' + (linkId === t.id ? ' is-selected' : '')}><input type="radio" name="settle-link" checked={linkId === t.id} onChange={() => pick(t)}/><CategoryIcon category={t.category} type={t.type} size={34}/><div className="sw-row-copy"><b>{t.description || t.payee}</b><span>{niceDate(t.date)}{suggestion?.id === t.id ? ' · matched automatically' : ''}</span></div><span className={'sw-amount' + (t.type === 'income' ? ' is-in' : '')}>{money(t.amount)}</span></label>)}
        </div>
      </div>
      {!linkId && <label className="sw-field">Date<input type="date" value={date} onChange={e => setDate(e.target.value)} required/></label>}
      <div className="sw-safe" style={{ background: '#F8FAFC', color: '#475569' }}><ShieldCheck size={16}/><span>Settlements don’t count as income or spending, so your totals stay honest.</span></div>
      {error && <div className="sw-error" role="alert">{error}</div>}
      <div className="sw-dialog-actions"><button type="button" className="sw-btn-2" onClick={onClose}>Cancel</button><button type="submit" className="sw-btn"><Check size={16}/>Record settlement</button></div>
    </form>
  </Dialog>;
}

/** People tab of the Splits screen: balances list and one person's ledger. */
export function SplitsPeople({ data, save, money, shortDate, Stat, onSplit, onSettle, onAddShared }) {
  const people = data.people || [];
  const bal = useMemo(() => balances(people, data.splits, data.settlements), [people, data.splits, data.settlements]);
  const sorted = useMemo(() => [...people].sort((a, b) => Math.abs(bal.byPerson.get(b.id) || 0) - Math.abs(bal.byPerson.get(a.id) || 0) || a.name.localeCompare(b.name)), [people, bal]);
  const [selectedId, setSelectedId] = useState(null);
  const [showLedgerOnMobile, setShowLedgerOnMobile] = useState(false);
  const [newName, setNewName] = useState('');
  const selected = people.find(p => p.id === selectedId) || sorted.find(p => bal.byPerson.get(p.id)) || sorted[0] || null;
  const month = today().slice(0, 7);
  const settledThisMonth = (data.settlements || []).filter(s => String(s.date).startsWith(month)).reduce((n, s) => n + (Number(s.amount) || 0), 0);
  const balanceOf = id => bal.byPerson.get(id) || 0;
  const tone = v => v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted';
  const verb = v => v > 0 ? 'owes you' : v < 0 ? 'you owe' : 'settled up';

  async function addPerson(e) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || people.some(p => p.name.toLowerCase() === name.toLowerCase())) return;
    const person = { id: crypto.randomUUID(), name, createdAt: new Date().toISOString() };
    if (await save({ ...data, people: [...people, person] }) !== false) { setNewName(''); setSelectedId(person.id); }
  }

  if (!people.length) return <section className="sw-card"><div className="sw-empty"><span className="sw-empty-icon"><Users size={24}/></span><h3>Share costs, keep it fair</h3><p>Split a payment from Transactions (⋯ → Split), or add a shared expense someone else paid. Spendwise keeps the balance with each person and counts only your share as spending.</p><div className="sw-actions"><button type="button" className="sw-btn" onClick={onAddShared}><Plus size={16}/>Add shared expense</button></div></div></section>;

  const items = selected ? ledger(selected.id, data.splits, data.settlements) : [];
  const b = selected ? balanceOf(selected.id) : 0;
  const suggestion = selected ? suggestSettlement(selected, b, data.transactions, data.splits, data.settlements) : null;
  const reminder = selected && b > 0 ? `https://wa.me/${String(selected.phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(`Hi ${selected.name}, a quick reminder — your share comes to ${money(b)} (${items.filter(i => i.kind === 'split' && i.effect > 0).slice(0, 3).map(i => i.title).join(', ')}). Thanks!`)}` : null;

  return <>
    <section className="sw-stats" aria-label="Split summary">
      <Stat hero label={bal.net >= 0 ? 'Overall, you’re owed' : 'Overall, you owe'} value={money(Math.abs(bal.net))} tone={bal.net > 0 ? 'pos' : bal.net < 0 ? 'neg' : undefined} note={`Across ${people.filter(p => balanceOf(p.id)).length} people`}/>
      <Stat label="Others owe you" value={money(bal.owedToMe)} tone="pos"/>
      <Stat label="You owe" value={money(bal.iOwe)} tone={bal.iOwe ? 'neg' : undefined}/>
      <Stat label="Settled this month" value={money(settledThisMonth)}/>
    </section>
    <div className={'sw-split-layout' + (showLedgerOnMobile ? ' show-ledger' : '')}>
      <section className="sw-card sw-people-list" aria-label="People">
        {sorted.map(p => { const v = balanceOf(p.id); const on = selected?.id === p.id; return <button type="button" key={p.id} className={'sw-person-row' + (on ? ' is-on' : '')} aria-current={on ? 'true' : undefined} onClick={() => { setSelectedId(p.id); setShowLedgerOnMobile(true); }}>
          <Avatar name={p.name} size={40}/><b>{p.name}</b>
          <span className="sw-person-bal"><small className={tone(v)}>{verb(v)}</small>{v ? <strong className={tone(v)}>{money(Math.abs(v))}</strong> : <CheckCircle2 size={18} className="pos"/>}</span>
          <ChevronRight size={16} className="only-mobile" style={{ color: '#CBD5E1' }}/>
        </button>; })}
        <form className="sw-inline-form" style={{ padding: 12, borderTop: '1px solid var(--line-soft)' }} onSubmit={addPerson}><input className="sw-input" aria-label="New person’s name" placeholder="Add a person" value={newName} onChange={e => setNewName(e.target.value)} maxLength={60}/><button type="submit" className="sw-btn-2"><Plus size={15}/>Add</button></form>
      </section>

      {selected && <section className="sw-card sw-ledger" aria-label={`${selected.name} ledger`}>
        <button type="button" className="sw-btn-ghost sw-btn-sm only-mobile-flex" style={{ margin: '12px 12px 0' }} onClick={() => setShowLedgerOnMobile(false)}><ArrowLeft size={15}/>All people</button>
        <div className="sw-ledger-head">
          <Avatar name={selected.name} size={56}/>
          <div className="sw-ledger-name"><h2>{selected.name}</h2><p className="muted">{items.length} {items.length === 1 ? 'item' : 'items'}</p></div>
          <div className="sw-ledger-bal"><small className={tone(b)}>{b > 0 ? 'Owes you' : b < 0 ? 'You owe' : 'All settled'}</small><strong className={tone(b)}>{money(Math.abs(b))}</strong></div>
        </div>
        <div className="sw-actions" style={{ padding: '0 20px 16px' }}>
          {b !== 0 && <button type="button" className="sw-btn" onClick={() => onSettle(selected, b, suggestion)}><CheckCircle2 size={16}/>Settle up</button>}
          {reminder && <a className="sw-btn-2" href={reminder} target="_blank" rel="noreferrer"><Bell size={16}/>Remind on WhatsApp</a>}
          <button type="button" className="sw-btn-2" onClick={() => onAddShared(selected.id)}><Split size={16}/>Add shared expense</button>
        </div>
        {suggestion && <div className="sw-match" role="status">
          <Link2 size={18}/>
          <div><b>Is this {selected.name} settling up?</b><p>{money(suggestion.amount)} {suggestion.type === 'income' ? 'received from' : 'paid to'} “{suggestion.payee || suggestion.description}” on {shortDate(suggestion.date)} — the same amount as the balance.</p>
            <div className="sw-actions"><button type="button" className="sw-btn sw-btn-sm" onClick={() => save({ ...data, settlements: [...(data.settlements || []), { id: crypto.randomUUID(), personId: selected.id, amount: suggestion.amount, date: suggestion.date, direction: b > 0 ? 'in' : 'out', transactionId: suggestion.id, createdAt: new Date().toISOString() }] })}>Yes, mark settled</button><button type="button" className="sw-btn-2 sw-btn-sm" onClick={() => onSettle(selected, b, null)}>Choose another</button></div>
          </div>
        </div>}
        <div className="sw-list-cols"><span className="sw-col-icon"/><span style={{ flex: 1 }}>History</span><span className="sw-col-amt">Effect</span><span style={{ width: 32 }}/></div>
        {items.length ? items.map(it => { const s = it.split; const st = it.settlement; return <div className="sw-row" key={it.kind + it.id}>
          {s ? <CategoryIcon category={s.category} size={36}/> : <span className="sw-cat-icon" style={{ width: 36, height: 36, background: '#F0FDF4', color: 'var(--pos)' }}><Banknote size={17}/></span>}
          <div className="sw-row-copy"><b>{s ? s.title : (st.direction === 'in' ? `${selected.name} paid you` : `You paid ${selected.name}`)}</b>
            <span>{shortDate(it.date)} · {s ? (s.paidBy === ME ? `You paid ${money(s.total)} · their share ${money(shareOf(s, selected.id))}` : `${selected.name} paid ${money(s.total)} · your share ${money(shareOf(s, ME))}`) : (st.transactionId ? 'Settled · linked to a transaction' : 'Settled · cash or other')}</span></div>
          <div className="sw-col-amt">{st ? <span className="sw-amount is-muted">{money(st.amount)} settled</span> : <span className={'sw-amount ' + (it.effect > 0 ? 'pos' : 'neg')}>{it.effect > 0 ? '+' : '−'}{money(Math.abs(it.effect))}</span>}<small className="sw-run">{it.balance > 0 ? `Owes you ${money(it.balance)}` : it.balance < 0 ? `You owe ${money(-it.balance)}` : 'Settled up'}</small></div>
          {s ? <button type="button" className="sw-icon-btn" aria-label={'Edit ' + s.title} onClick={() => onSplit(s)}><Pencil size={15}/></button> : <button type="button" className="sw-icon-btn" aria-label="Delete settlement" onClick={() => { if (window.confirm('Delete this settlement? The balance goes back up.')) save({ ...data, settlements: (data.settlements || []).filter(x => x.id !== st.id) }); }}><Trash2 size={15}/></button>}
        </div>; }) : <p className="muted" style={{ padding: 20 }}>Nothing shared with {selected.name} yet.</p>}
        {!items.length && <div style={{ padding: '0 20px 20px' }}><button type="button" className="sw-btn-2 sw-btn-sm" style={{ color: 'var(--neg)' }} onClick={() => { if (window.confirm(`Remove ${selected.name}?`)) save({ ...data, people: people.filter(p => p.id !== selected.id) }); }}><X size={14}/>Remove {selected.name}</button></div>}
      </section>}
    </div>
  </>;
}
