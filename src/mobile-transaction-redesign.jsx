import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus, Search, Download, SlidersHorizontal, Check, Tag, X, Plane, Clapperboard,
  ShoppingBag, ShoppingBasket, UtensilsCrossed, House, Car, HeartPulse, GraduationCap,
  Gift, Landmark, Briefcase, CircleDollarSign, WalletCards, ReceiptText, ChevronDown, Pencil, Trash2
} from 'lucide-react';

const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value) || 0);

function transactionDate(value) {
  if (!value) return 'Unknown date';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' }).toUpperCase();
}

function monthLabel(value) {
  if (!value) return 'Unknown';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return 'All time';
  return date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }).toUpperCase();
}

const CATEGORY_STYLE = {
  'Travel': ['#6d28d9', '#f2eaff', Plane],
  'Entertainment': ['#b45309', '#fff1dc', Clapperboard],
  'Shopping': ['#2563eb', '#edf4ff', ShoppingBag],
  'Groceries': ['#2563eb', '#edf4ff', ShoppingBasket],
  'Food & Dining': ['#d97706', '#fff4df', UtensilsCrossed],
  'Rent': ['#7c3aed', '#f3efff', House],
  'Transport': ['#6d28d9', '#f2eaff', Car],
  'Health': ['#0f766e', '#e9f7f4', HeartPulse],
  'Education': ['#2563eb', '#edf4ff', GraduationCap],
  'Gifts & Donations': ['#db2777', '#fff0f6', Gift],
  'Bills & Utilities': ['#b45309', '#fff4df', Landmark],
  'EMI & Loans': ['#475569', '#eef2f6', Briefcase],
  'Family & Personal': ['#be123c', '#fff1f4', WalletCards],
  'Salary & Income': ['#07835e', '#e9f8f2', WalletCards],
  'Other': ['#64748b', '#edf1f5', CircleDollarSign]
};

function categoryIcon(category) {
  return CATEGORY_STYLE[category] || CATEGORY_STYLE.Other;
}

async function saveData(next) {
  localStorage.setItem('spendwise-cache', JSON.stringify(next));
  await fetch('/api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
}

function MobileTransactionRedesign() {
  const [data, setData] = useState(() => {
    try { return JSON.parse(localStorage.getItem('spendwise-cache') || '{}'); } catch { return {}; }
  });
  const [query, setQuery] = useState('');
  const [month, setMonth] = useState('all');
  const [category, setCategory] = useState('all');
  const [type, setType] = useState('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selected, setSelected] = useState([]);
  const [addOpen, setAddOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [swipedId, setSwipedId] = useState(null);
  const [swipeDrag, setSwipeDrag] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const touchStart = useRef({ x: 0, y: -1 });
  const longPressTimer = useRef(null);
  const longPressTriggered = useRef(false);
  const swipeMoved = useRef(false);
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), description: '', payee: '', category: 'Other', subcategory: '', amount: '', type: 'expense' });

  useEffect(() => {
    let active = true;
    fetch('/api/data', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(result => {
      if (!active || !result?.data) return;
      setData(result.data);
      localStorage.setItem('spendwise-cache', JSON.stringify(result.data));
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const transactions = useMemo(() => Array.isArray(data.transactions) ? data.transactions : [], [data.transactions]);
  const categories = useMemo(() => data.categories?.length ? data.categories : Object.keys(CATEGORY_STYLE), [data.categories]);
  const subcategories = data.subcategories?.[form.category] || [];

  const filtered = useMemo(() => {
    const haystack = value => `${value.description || ''} ${value.payee || ''} ${value.category || ''} ${value.subcategory || ''}`.toLowerCase();
    return transactions.filter(transaction => {
      if (query && !haystack(transaction).includes(query.toLowerCase())) return false;
      if (month !== 'all' && String(transaction.date || '').startsWith(month)) return false;
      if (category !== 'all' && transaction.category !== category) return false;
      if (type !== 'all' && (type === 'income' ? transaction.type !== 'income' : transaction.type === 'income')) return false;
      return true;
    }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }, [transactions, query, month, category, type]);

  const summary = useMemo(() => {
    const spent = filtered.filter(t => t.type !== 'income').reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
    const received = filtered.filter(t => t.type === 'income').reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
    return { spent, received, net: received - spent };
  }, [filtered]);

  const monthOptions = useMemo(() => [...new Set(transactions.map(t => String(t.date || '').slice(0, 7)).filter(Boolean))].sort().reverse(), [transactions]);

  const grouped = useMemo(() => {
    const days = new Map();
    filtered.forEach(transaction => {
      const date = transaction.date || transaction.transactionDate || 'Unknown';
      if (!days.has(date)) days.set(date, []);
      days.get(date).push(transaction);
    });
    const monthGroups = new Map();
    [...days.entries()].sort((a, b) => b[0].localeCompare(a[0])).forEach(([date, rows]) => {
      const month = date === 'Unknown' ? 'Unknown' : date.slice(0, 7);
      if (!monthGroups.has(month)) monthGroups.set(month, []);
      monthGroups.get(month).push({ date, rows });
    });
    return [...monthGroups.entries()].map(([month, days]) => ({ month, days }));
  }, [filtered]);

  const toggleSelected = id => setSelected(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id]);

  const startCardTouch = (event, id) => {
    if (selectionMode || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const startOffset = swipedId === id ? -144 : 0;
    touchStart.current = { x: touch.clientX, y: touch.clientY };
    longPressTriggered.current = false;
    swipeMoved.current = false;
    setSwipeDrag({ id, startX: touch.clientX, startY: touch.clientY, startOffset, offset: startOffset, horizontal: false });
    clearTimeout(longPressTimer.current);
    longPressTimer.current = setTimeout(() => {
      if (!swipeMoved.current) {
        longPressTriggered.current = true;
        setSwipedId(null);
        setSwipeDrag(null);
        setSelectionMode(true);
        setSelected(current => current.includes(id) ? current : [...current, id]);
      }
    }, 520);
  };

  const moveCardTouch = (event, id) => {
    if (selectionMode || !swipeDrag || swipeDrag.id !== id) return;
    const touch = event.touches[0];
    const dx = touch.clientX - swipeDrag.startX;
    const dy = touch.clientY - swipeDrag.startY;
    if (!swipeDrag.horizontal && Math.max(Math.abs(dx), Math.abs(dy)) > 7) {
      swipeMoved.current = true;
      clearTimeout(longPressTimer.current);
      if (Math.abs(dx) <= Math.abs(dy) * 1.15) {
        setSwipeDrag(null);
        return;
      }
      setSwipeDrag(current => current ? { ...current, horizontal: true } : current);
    }
    if (Math.abs(dx) > Math.abs(dy) * 1.15) {
      const offset = Math.max(-144, Math.min(0, swipeDrag.startOffset + dx));
      setSwipeDrag(current => current && current.id === id ? { ...current, horizontal: true, offset } : current);
    }
  };

  const endCardTouch = (event, id) => {
    clearTimeout(longPressTimer.current);
    if (selectionMode) return;
    const drag = swipeDrag;
    if (drag && drag.id === id && drag.horizontal) {
      const touch = event.changedTouches[0];
      const dx = touch.clientX - drag.startX;
      const finalOffset = Math.max(-144, Math.min(0, drag.startOffset + dx));
      setSwipedId(finalOffset <= -64 ? id : null);
      setSwipeDrag(null);
    } else if (drag && drag.id === id) {
      setSwipeDrag(null);
    }
    touchStart.current = { x: 0, y: -1 };
  };

  const openTransactionEditor = transaction => {
    setSwipedId(null);
    setEditTarget(transaction);
    setEditForm({
      date: transaction.date || transaction.transactionDate || new Date().toISOString().slice(0, 10),
      description: transaction.description || '',
      payee: transaction.payee || '',
      category: transaction.category || 'Other',
      subcategory: transaction.subcategory || '',
      amount: String(transaction.amount ?? ''),
      type: transaction.type || 'expense'
    });
  };

  const saveTransactionEdit = async event => {
    event.preventDefault();
    const amount = Number(editForm.amount);
    if (!editForm.description.trim() || !Number.isFinite(amount) || amount <= 0) return;
    const updated = { ...editTarget, date: editForm.date, transactionDate: editForm.date, description: editForm.description.trim(), payee: editForm.payee.trim() || editForm.description.trim(), category: editForm.category, subcategory: editForm.subcategory, amount, type: editForm.type };
    const next = { ...data, transactions: transactions.map(item => item.id === editTarget.id ? updated : item) };
    await saveData(next);
    setData(next);
    setEditTarget(null);
    setEditForm(null);
  };

  const confirmDeleteTransaction = async () => {
    const next = { ...data, transactions: transactions.filter(item => item.id !== deleteTarget.id) };
    await saveData(next);
    setData(next);
    setSelected(items => items.filter(id => id !== deleteTarget.id));
    setDeleteTarget(null);
    setSwipedId(null);
  };

  const addTransaction = async event => {
    event.preventDefault();
    const amount = Number(form.amount);
    if (!form.description.trim() || !Number.isFinite(amount) || amount <= 0) return;
    const transaction = { id: crypto.randomUUID(), date: form.date, transactionDate: form.date, description: form.description.trim(), payee: form.payee.trim() || form.description.trim(), category: form.category, subcategory: form.subcategory, amount, type: form.type, source: 'Manual' };
    const next = { ...data, transactions: [transaction, ...(transactions || [])] };
    await saveData(next);
    setData(next);
    setForm({ date: new Date().toISOString().slice(0, 10), description: '', payee: '', category: 'Other', subcategory: '', amount: '', type: 'expense' });
    setAddOpen(false);
  };

  const createGroup = async event => {
    event.preventDefault();
    const name = groupName.trim();
    if (!name || !selected.length) return;
    const selectedRows = transactions.filter(t => selected.includes(t.id));
    const categoryName = selectedRows.find(t => t.category)?.category || 'Other';
    const group = { id: crypto.randomUUID(), name, category: categoryName, description: '', createdAt: new Date().toISOString(), kind: 'reimbursement', transactionIds: selected };
    const next = { ...data, expenseGroups: [...(Array.isArray(data.expenseGroups) ? data.expenseGroups : []), group] };
    await saveData(next);
    setData(next);
    setSelected([]);
    setSelectionMode(false);
    setGroupOpen(false);
    setGroupName('');
  };

  const exportCsv = () => {
    const rows = [['Date', 'Description', 'Payee', 'Category', 'Subcategory', 'Type', 'Amount'], ...filtered.map(t => [t.date || t.transactionDate || '', t.description || '', t.payee || '', t.category || '', t.subcategory || '', t.type || 'expense', t.amount || 0])];
    const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = 'spendwise-transactions.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="mobile-transaction-redesign">
      <header className="mobile-transaction-header">
        <div>
          <span>SPENDWISE WORKSPACE</span>
          <h1>Transactions</h1>
        </div>
        <button type="button" className="mobile-add-button" onClick={() => setAddOpen(true)}><Plus size={18}/> <span>Add transaction</span></button>
      </header>

      <section className="mobile-summary-card">
        <div className="mobile-summary-heading"><b>{month === 'all' ? 'ALL TIME' : monthLabel(`${month}-01`)}</b><span>{filtered.length.toLocaleString('en-IN')} transactions</span></div>
        <div className="mobile-summary-grid">
          <div><span>Spent</span><b>{money(summary.spent)}</b></div>
          <div><span>Received</span><b className="income">{money(summary.received)}</b></div>
          <div><span>Net</span><b className={summary.net >= 0 ? 'income' : 'expense'}>{summary.net >= 0 ? '' : '−'}{money(Math.abs(summary.net))}</b></div>
        </div>
      </section>

      <div className="mobile-transaction-toolbar">
        <label className="mobile-search"><Search size={18}/><input type="search" aria-label="Search transactions" placeholder="Search transactions" value={query} onChange={event => setQuery(event.target.value)}/></label>
        <button type="button" aria-label="Selection mode" className={selectionMode ? 'active' : ''} onClick={() => { setSelectionMode(value => !value); setSelected([]); }}><SlidersHorizontal size={19}/></button>
        <button type="button" aria-label="Download transactions" onClick={exportCsv}><Download size={19}/></button>
      </div>

      <div className="mobile-filter-row">
        <label><span>Period</span><select aria-label="Filter by month" value={month} onChange={event => setMonth(event.target.value)}><option value="all">All time</option>{monthOptions.map(option => <option key={option} value={option}>{option}</option>)}</select><ChevronDown size={15}/></label>
        <label><span>Category</span><select aria-label="Filter by category" value={category} onChange={event => setCategory(event.target.value)}><option value="all">All categories</option>{categories.map(option => <option key={option}>{option}</option>)}</select><ChevronDown size={15}/></label>
        <div className="mobile-type-toggle" role="group" aria-label="Transaction type"><button type="button" className={type === 'all' ? 'active' : ''} onClick={() => setType('all')}>All</button><button type="button" className={type === 'expense' ? 'active' : ''} onClick={() => setType('expense')}>Spent</button></div>
        <button type="button" className="mobile-filter-button" aria-label="Toggle filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(value => !value)}><SlidersHorizontal size={17}/></button>
      </div>

      {filtersOpen && <div className="mobile-extra-filters"><label>Transaction type<select value={type} onChange={event => setType(event.target.value)}><option value="all">All types</option><option value="expense">Spent</option><option value="income">Received</option></select></label><button type="button" onClick={() => { setQuery(''); setMonth('all'); setCategory('all'); setType('all'); }}>Clear all</button></div>}

      <main className="mobile-transaction-list">
        {grouped.map(monthGroup => (
          <section className="mobile-day-card" key={monthGroup.month}>
            {monthGroup.days.map(day => (
              <div className="mobile-day-section" key={day.date}>
                <div className="mobile-day-heading"><b>{transactionDate(day.date)}</b><span>{day.rows.length > 1 ? money(day.rows.filter(t => t.type !== 'income').reduce((sum, t) => sum + (Number(t.amount) || 0), 0)) : ''}</span></div>
                {day.rows.map(transaction => {
                  const [accent, tile, Icon] = categoryIcon(transaction.category);
                  const isSelected = selected.includes(transaction.id);
                  return (
                    <div className={`mobile-swipe-shell ${swipedId === transaction.id ? 'is-open' : ''} ${swipeDrag?.id === transaction.id && swipeDrag.horizontal ? 'is-dragging' : ''}`} key={transaction.id}>
                      {!selectionMode && <div className="mobile-swipe-actions" aria-label="Transaction actions">
                        <button type="button" className="mobile-swipe-edit" onClick={() => openTransactionEditor(transaction)}><Pencil size={20}/><span>Edit</span></button>
                        <button type="button" className="mobile-swipe-delete" onClick={() => { setSwipedId(null); setDeleteTarget(transaction); }}><Trash2 size={20}/><span>Delete</span></button>
                      </div>}
                      <article className={`mobile-reference-row ${isSelected ? 'selected' : ''} ${swipedId === transaction.id ? 'swipe-open' : ''}`}
                        style={swipeDrag?.id === transaction.id && swipeDrag.horizontal ? { transform: `translateX(${swipeDrag.offset}px)` } : undefined}
                        onTouchStart={event => startCardTouch(event, transaction.id)}
                        onTouchMove={event => moveCardTouch(event, transaction.id)}
                        onTouchEnd={event => endCardTouch(event, transaction.id)}
                        onTouchCancel={() => { clearTimeout(longPressTimer.current); setSwipeDrag(null); }}
                        onClick={() => {
                          if (longPressTriggered.current || swipeMoved.current) { longPressTriggered.current = false; swipeMoved.current = false; return; }
                          if (selectionMode) toggleSelected(transaction.id);
                          else if (swipedId === transaction.id) setSwipedId(null);
                        }}>
                        {selectionMode ? <button type="button" aria-label={`${isSelected ? 'Deselect' : 'Select'} ${transaction.description || 'transaction'}`} className={`mobile-row-check ${isSelected ? 'checked' : ''}`} onClick={event => { event.stopPropagation(); toggleSelected(transaction.id); }}>{isSelected && <Check size={18}/>}</button> : <span className="mobile-category-icon" style={{ '--icon-accent': accent, '--icon-tile': tile }}><Icon size={22}/></span>}
                        <div className="mobile-reference-copy"><b>{transaction.description || transaction.payee || 'Transaction'}</b><span><em style={{ color: accent }}>{transaction.category || 'Other'}</em><i/> {transaction.subcategory || transaction.payee || 'Transaction'}</span></div>
                        <strong className={transaction.type === 'income' ? 'income' : ''}>{transaction.type === 'income' ? '+' : '−'}{money(transaction.amount)}</strong>
                      </article>
                    </div>
                  );
                })}
              </div>
            ))}
          </section>
        ))}
        {!filtered.length && <div className="mobile-transactions-empty">No transactions found</div>}
      </main>

      {selectionMode && <div className="mobile-selection-bar"><b>{selected.length} selected</b><button type="button" onClick={() => setSelected([])}>Select page</button><button type="button" className="mobile-group-button" disabled={!selected.length} onClick={() => setGroupOpen(true)}><Tag size={18}/> Group</button><button type="button" aria-label="Close selection" onClick={() => { setSelectionMode(false); setSelected([]); }}><X size={20}/></button></div>}

      {addOpen && <div className="mobile-modal-backdrop" role="presentation" onMouseDown={event => event.target === event.currentTarget && setAddOpen(false)}><form className="mobile-add-modal" onSubmit={addTransaction}><div className="mobile-modal-heading"><div><span>NEW TRANSACTION</span><h2>Add transaction</h2></div><button type="button" aria-label="Close" onClick={() => setAddOpen(false)}><X size={19}/></button></div><label>Date<input type="date" required value={form.date} onChange={event => setForm(value => ({ ...value, date: event.target.value }))}/></label><label>Description<input required value={form.description} onChange={event => setForm(value => ({ ...value, description: event.target.value }))} placeholder="Dinner, rent, salary…"/></label><label>Payee<input value={form.payee} onChange={event => setForm(value => ({ ...value, payee: event.target.value }))} placeholder="Merchant or person"/></label><div className="mobile-modal-grid"><label>Category<select value={form.category} onChange={event => setForm(value => ({ ...value, category: event.target.value, subcategory: '' }))}>{categories.map(option => <option key={option}>{option}</option>)}</select></label><label>Subcategory<select value={form.subcategory} onChange={event => setForm(value => ({ ...value, subcategory: event.target.value }))}><option value="">None</option>{subcategories.map(option => <option key={option}>{option}</option>)}</select></label></div><div className="mobile-modal-grid"><label>Amount (₹)<input type="number" min="0.01" step="0.01" required value={form.amount} onChange={event => setForm(value => ({ ...value, amount: event.target.value }))}/></label><label>Type<select value={form.type} onChange={event => setForm(value => ({ ...value, type: event.target.value }))}><option value="expense">Spent</option><option value="income">Received</option></select></label></div><button className="mobile-modal-save" type="submit">Save transaction</button></form></div>}


      {editTarget && editForm && <div className="mobile-modal-backdrop" role="presentation" onMouseDown={event => event.target === event.currentTarget && (setEditTarget(null), setEditForm(null))}>
        <form className="mobile-add-modal" onSubmit={saveTransactionEdit}>
          <div className="mobile-modal-heading"><div><span>UPDATE TRANSACTION</span><h2>Edit transaction</h2></div><button type="button" aria-label="Close" onClick={() => { setEditTarget(null); setEditForm(null); }}><X size={19}/></button></div>
          <label>Date<input type="date" required value={editForm.date} onChange={event => setEditForm(value => ({ ...value, date: event.target.value }))}/></label>
          <label>Description<input required value={editForm.description} onChange={event => setEditForm(value => ({ ...value, description: event.target.value }))}/></label>
          <label>Payee<input value={editForm.payee} onChange={event => setEditForm(value => ({ ...value, payee: event.target.value }))}/></label>
          <div className="mobile-modal-grid">
            <label>Category<select value={editForm.category} onChange={event => setEditForm(value => ({ ...value, category: event.target.value, subcategory: '' }))}>{categories.map(option => <option key={option}>{option}</option>)}</select></label>
            <label>Subcategory<select value={editForm.subcategory} onChange={event => setEditForm(value => ({ ...value, subcategory: event.target.value }))}><option value="">None</option>{(data.subcategories?.[editForm.category] || []).map(option => <option key={option}>{option}</option>)}</select></label>
          </div>
          <div className="mobile-modal-grid">
            <label>Amount (₹)<input type="number" min="0.01" step="0.01" required value={editForm.amount} onChange={event => setEditForm(value => ({ ...value, amount: event.target.value }))}/></label>
            <label>Type<select value={editForm.type} onChange={event => setEditForm(value => ({ ...value, type: event.target.value }))}><option value="expense">Spent</option><option value="income">Received</option></select></label>
          </div>
          <button className="mobile-modal-save" type="submit">Save changes</button>
        </form>
      </div>}
      {deleteTarget && <div className="mobile-modal-backdrop" role="presentation" onMouseDown={event => event.target === event.currentTarget && setDeleteTarget(null)}>
        <div className="mobile-add-modal mobile-delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="mobile-delete-title">
          <div className="mobile-modal-heading"><div><span>DELETE TRANSACTION</span><h2 id="mobile-delete-title">Are you sure?</h2></div><button type="button" aria-label="Close" onClick={() => setDeleteTarget(null)}><X size={19}/></button></div>
          <p>This will permanently remove <b>{deleteTarget.description || 'this transaction'}</b> ({money(deleteTarget.amount)}) from your Spendwise data.</p>
          <div className="mobile-delete-actions"><button type="button" onClick={() => setDeleteTarget(null)}>Cancel</button><button type="button" onClick={confirmDeleteTransaction}>Delete transaction</button></div>
        </div>
      </div>}
      {groupOpen && <div className="mobile-modal-backdrop" role="presentation" onMouseDown={event => event.target === event.currentTarget && setGroupOpen(false)}><form className="mobile-add-modal" onSubmit={createGroup}><div className="mobile-modal-heading"><div><span>EXPENSE GROUP</span><h2>Group transactions</h2></div><button type="button" aria-label="Close" onClick={() => setGroupOpen(false)}><X size={19}/></button></div><p>{selected.length} selected transactions</p><label>Group name<input required value={groupName} onChange={event => setGroupName(event.target.value)} placeholder="Dinner, trip, bills…"/></label><button className="mobile-modal-save" type="submit">Save group</button></form></div>}
    </div>
  );
}

function MobileRedesignHost() {
  const [target, setTarget] = useState(null);
  useEffect(() => {
    const sync = () => {
      const main = document.querySelector('.main.transactions-mode');
      setTarget(main || null);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return target ? createPortal(<MobileTransactionRedesign key="mobile-transactions"/>, target) : null;
}

export default MobileRedesignHost;
