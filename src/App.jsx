import React, { useEffect, useMemo, useState } from 'react';
import Papa from 'papaparse';
import { AgGridReact } from 'ag-grid-react';
import { AllCommunityModule, ModuleRegistry } from 'ag-grid-community';
import 'ag-grid-community/styles/ag-grid.css';
import 'ag-grid-community/styles/ag-theme-quartz.css';
ModuleRegistry.registerModules([AllCommunityModule]);
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid, PieChart, Pie, Cell, BarChart, Bar, LabelList } from 'recharts';
import { Wallet, Plus, Upload, Download, LogIn, LogOut, RefreshCw, Search, Trash2, TrendingUp, IndianRupee, CalendarDays, Tags, ShieldCheck, SlidersHorizontal, ChevronDown, Pencil, ArrowDownRight, ArrowUpRight, Activity, ReceiptText, WalletCards, Sparkles, Scissors, Trophy } from 'lucide-react';

const CATEGORIES = ['Food & Dining','Groceries','Transport','Shopping','Bills & Utilities','Entertainment','Health','Travel','Education','Rent','Family & Personal','EMI & Loans','Gifts & Donations','Investments','Cash Withdrawal','Home','Other'];
const COLORS = ['#7666e8','#19a78b','#f59e0b','#e76f51','#4c91d8','#b56bd6','#d65d87','#84934b','#5e718b','#c18a52','#929292'];
const money = n => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(Number(n)||0);
const monthKey = d => { const x = new Date(d); return Number.isNaN(+x) ? 'Unknown' : x.toLocaleString('en-IN',{month:'short',year:'2-digit'}); };
const localDate = () => { const d = new Date(); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const initial = { transactions: [], rules: {}, schemaVersion: 1 };
const APP_VERSION = '0.3.0';
const BUILD_ID = 'csv-import-fix';
function extractCounterparty(description) {
  const text=String(description||'').trim();
  const match=text.match(/^(?:paid\s+to|received\s+from)\s+(.+?)\s*$/i);
  if(match)return match[1].trim();
  const service=text.match(/^paid\s*[-–:]\s*(.+?)\s*$/i);
  return service?service[1].trim():'';
}
function categoryForTransaction(transaction, mappings, legacyRules={}) {
  const haystack=`${transaction.payee||''} ${transaction.description||''}`.toLowerCase();
  const date=transaction.date||transaction.transactionDate||'';
  const matches=(mappings||[]).filter(m=>m.active!==false&&m.matchText&&haystack.includes(m.matchText.toLowerCase())&&(!m.effectiveFrom||date>=m.effectiveFrom)&&(!m.effectiveTo||date<=m.effectiveTo)).sort((a,b)=>(b.effectiveFrom||'').localeCompare(a.effectiveFrom||''));
  if(matches.length)return matches[0].category;
  const legacyKey=Object.keys(legacyRules||{}).find(k=>k&&haystack.includes(k.toLowerCase()));
  return legacyKey?legacyRules[legacyKey]:transaction.category||'Other';
}
function recategorizeTransactions(transactions,mappings,legacyRules={}) {
  return transactions.map(t=>{const haystack=`${t.payee||''} ${t.description||''}`.toLowerCase();const date=t.date||t.transactionDate||'';const match=(mappings||[]).filter(m=>m.active!==false&&m.matchText&&haystack.includes(m.matchText.toLowerCase())&&(!m.effectiveFrom||date>=m.effectiveFrom)&&(!m.effectiveTo||date<=m.effectiveTo)).sort((a,b)=>(b.effectiveFrom||'').localeCompare(a.effectiveFrom||''))[0];return match?{...t,category:match.category,subcategory:match.subcategory||''}:{...t,category:categoryForTransaction(t,mappings,legacyRules)};});
}


function resolveImportedPayeeCategory(payee,rows,mapping,categoryMappings,legacyRules){
  const matchingRows=(rows||[]).filter(row=>{
    const explicit=mapping.payee&&mapping.payee!==mapping.description?String(row[mapping.payee]||'').trim():'';
    const detected=explicit||extractCounterparty(row[mapping.description])||'Unspecified payee';
    return detected.toLowerCase()===String(payee||'').trim().toLowerCase();
  });
  for(const row of matchingRows){
    const rawDate=String(row[mapping.date]||'').trim();
    const dateMatch=rawDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
    const date=dateMatch?`${dateMatch[3].length===2?'20'+dateMatch[3]:dateMatch[3]}-${dateMatch[2].padStart(2,'0')}-${dateMatch[1].padStart(2,'0')}`:normalizeDate(rawDate);
    const category=categoryForTransaction({payee,description:String(row[mapping.description]||''),date},categoryMappings,legacyRules);
    if(category&&category!=='Other')return category;
  }
  return guessCategory(payee,legacyRules);
}

function guessCategory(text, rules) {
  const s = String(text||'').toLowerCase();
  const matched = Object.keys(rules||{}).find(k => k && s.includes(k.toLowerCase()));
  if (matched) return rules[matched];
  if (/swiggy|zomato|restaurant|cafe|food|pizza|domino|mcdonald/.test(s)) return 'Food & Dining';
  if (/bigbasket|blinkit|zepto|grocery|dmart|supermarket/.test(s)) return 'Groceries';
  if (/uber|ola|rapido|metro|fuel|petrol|fastag|irctc/.test(s)) return 'Transport';
  if (/amazon|flipkart|myntra|ajio/.test(s)) return 'Shopping';
  if (/electricity|bescom|water|broadband|recharge|bill/.test(s)) return 'Bills & Utilities';
  if (/netflix|prime video|hotstar|bookmyshow/.test(s)) return 'Entertainment';
  if (/hospital|pharmacy|apollo|medplus|clinic/.test(s)) return 'Health';
  return 'Other';
}
function normalizeDate(value) {
  if (!value) return localDate();
  const s = String(value).trim();
  const d = new Date(s);
  if (!Number.isNaN(+d)) return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (m) return `${m[3].length===2?'20'+m[3]:m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  return localDate();
}
function rowToTransaction(row, rules) {
  const entries = Object.entries(row).map(([k,v])=>[k.toLowerCase().replace(/[^a-z]/g,''),String(v??'').trim()]);
  const get = (...keys) => entries.find(([k,v])=>keys.some(x=>k.includes(x)) && v)?.[1] || '';
  const desc = get('description','remark','merchant','payee','narration','transactiondetails','name','details') || 'Imported transaction';
  const amountRaw = get('amount','debit','withdrawal','paid');
  const creditRaw = get('credit','deposit');
  const amount = Math.abs(Number(String(amountRaw||creditRaw).replace(/[^0-9.-]/g,''))||0);
  if (!amount) return null;
  const typeText = (get('type','transactiontype','drcr')+' '+(creditRaw?'credit':'')).toLowerCase();
  const type = /credit|received|refund|deposit/.test(typeText) ? 'income' : 'expense';
  const payee = get('payee','merchant','name') || desc;
  return { id: crypto.randomUUID(), date: normalizeDate(get('date','transactiondate','createdat','timestamp')), description:desc, payee, category:guessCategory(payee+' '+desc,rules), amount, type, source:'PhonePe CSV' };
}

function CollapsibleSection({title,subtitle,children,className='',actions,defaultOpen=true}) { const [open,setOpen]=useState(defaultOpen); return <section className={`collapsible-section ${className}`}><div className="collapsible-section-heading-row"><button type="button" className="collapsible-section-heading" aria-expanded={open} onClick={()=>setOpen(value=>!value)}><span><strong>{title}</strong>{subtitle&&<small>{subtitle}</small>}</span><ChevronDown size={18} className={open?'collapsible-chevron is-open':'collapsible-chevron'}/></button>{open&&actions&&<div className="collapsible-section-actions">{actions}</div>}</div>{open&&<div className="collapsible-section-content">{children}</div>}</section>; }



function TransactionFilterPanel({months,categories,query,setQuery,month,setMonth,categoryFilter,setCategoryFilter,typeFilter,setTypeFilter,dateFrom,setDateFrom,dateTo,setDateTo,minAmount,setMinAmount,maxAmount,setMaxAmount,onClear,resultCount,defaultOpen=true}) {
  const activeFilterCount=[query.trim(),month!=='all',categoryFilter!=='all',typeFilter!=='all',dateFrom,dateTo,minAmount,maxAmount].filter(Boolean).length;
  return <CollapsibleSection title="Filters" subtitle="Search and refine transactions by period, category, type and amount" className="transaction-collapsible-filter shared-transaction-filter" defaultOpen={defaultOpen} actions={<div className="shared-filter-actions"><span>{Number(resultCount||0).toLocaleString('en-IN')} results</span><button type="button" onClick={onClear} disabled={!activeFilterCount}>Clear all</button></div>}>
    <div className="shared-filter-grid">
      <label className="shared-filter-field shared-filter-search"><span>Search</span><div className="shared-filter-input search-input"><Search size={16}/><input type="search" aria-label="Search description, payee and category" placeholder="Search description, payee, category..." value={query} onChange={e=>setQuery(e.target.value)}/></div></label>
      <label className="shared-filter-field"><span>Month</span><select aria-label="Filter by month" value={month} onChange={e=>setMonth(e.target.value)}><option value="all">All months</option>{months.filter(m=>m!=='all').map(m=><option key={m}>{m}</option>)}</select></label>
      <label className="shared-filter-field"><span>Category</span><select aria-label="Filter by category" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="all">All categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
      <label className="shared-filter-field"><span>Transaction type</span><select aria-label="Filter by transaction type" value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}><option value="all">All types</option><option value="expense">Expenses / Debit</option><option value="income">Income / Credit</option></select></label>
      <label className="shared-filter-field"><span>Date from</span><input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/></label>
      <label className="shared-filter-field"><span>Date to</span><input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)}/></label>
      <label className="shared-filter-field"><span>Minimum amount (₹)</span><input type="number" min="0" placeholder="Any" value={minAmount} onChange={e=>setMinAmount(e.target.value)}/></label>
      <label className="shared-filter-field"><span>Maximum amount (₹)</span><input type="number" min="0" placeholder="Any" value={maxAmount} onChange={e=>setMaxAmount(e.target.value)}/></label>
    </div>
  </CollapsibleSection>;
}

function TransactionDataSection({rows,columns,view,onViewChange,onEdit,onDelete,onGridReady,onGridFilterChanged,selectedIds=[],onToggleSelection,compact=false,title="Transaction data",subtitle="Reusable transaction list",hideHeading=false,selectionEnabled=false}) {
  const [openMenuId,setOpenMenuId]=useState(null);
  const groups=useMemo(()=>{
    const months=new Map();
    (rows||[]).forEach(t=>{
      const date=t.date||t.transactionDate||'Unknown';
      const month=date==='Unknown'?'Date unavailable':new Date(date+'T00:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'});
      if(!months.has(month))months.set(month,new Map());
      const days=months.get(month);
      if(!days.has(date))days.set(date,[]);
      days.get(date).push(t);
    });
    return [...months.entries()].map(([month,days])=>({month,days:[...days.entries()].map(([date,transactions])=>({date,transactions,total:transactions.filter(t=>t.type!=='income').reduce((n,t)=>n+(Number(t.amount)||0),0)})),total:[...days.values()].flat().filter(t=>t.type!=='income').reduce((n,t)=>n+(Number(t.amount)||0),0)}));
  },[rows]);
  const dateLabel=date=>date==='Unknown'?'Date unavailable':new Date(date+'T00:00:00').toLocaleDateString('en-IN',{day:'2-digit',month:'short'});
  return <section className={compact?'transaction-data-section transaction-data-compact':'transaction-data-section'}>
    {!hideHeading&&<header className="transaction-data-heading">
      <div><h3>{title}</h3><p>{subtitle}</p></div>
      {(rows||[]).length>0&&<div className="transaction-view-switch" role="group" aria-label="Transaction layout">
        <span>View</span>
        <button type="button" className={view==='redesigned'?'active':''} aria-pressed={view==='redesigned'} onClick={()=>{setOpenMenuId(null);onViewChange('redesigned');}}><ReceiptText size={15}/> Redesigned</button>
        <button type="button" className={view==='classic'?'active':''} aria-pressed={view==='classic'} onClick={()=>{setOpenMenuId(null);onViewChange('classic');}}><SlidersHorizontal size={15}/> Classic table</button>
      </div>}
    </header>}
    {!(rows||[]).length?<div className="transaction-empty-state compact-empty"><div className="transaction-empty-icon"><ReceiptText size={26}/></div><h3>No transactions found</h3><p>Try adjusting your filters or add/import transactions to see them here.</p></div>:view==='classic'?<div className={compact?'spendwise-grid ag-theme-quartz':'classic-transactions-grid ag-theme-quartz'}>
      <AgGridReact theme="legacy" rowData={rows} columnDefs={columns} defaultColDef={{sortable:true,filter:true,resizable:true}} pagination={false} animateRows={true} rowHeight={compact?50:52} headerHeight={compact?44:46} suppressCellFocus={true} enableCellTextSelection={true} domLayout="autoHeight" onGridReady={onGridReady} onFilterChanged={onGridFilterChanged} overlayNoRowsTemplate="No transactions match your filters."/>
    </div>:<div className="transaction-grouped-list">
      {groups.map(group=><section className="transaction-month-group" key={group.month}>
        <header className="transaction-month-heading"><h3>{group.month}</h3><strong>{money(group.total)}</strong></header>
        {group.days.map(day=><section className="transaction-day-group" key={day.date}>
          {day.transactions.length>1&&<header className="transaction-day-heading"><span>{dateLabel(day.date)}</span><strong>{day.transactions.length} transactions · {money(day.total)}</strong></header>}
          <div className="transaction-day-rows">{day.transactions.map((t,i)=><article className={'transaction-redesign-row '+(selectedIds.includes(t.id)?'is-selected':'')} key={t.id}>
            {selectionEnabled&&<label className="transaction-select-cell" aria-label={'Select '+(t.description||'transaction')}><input type="checkbox" checked={selectedIds.includes(t.id)} onChange={()=>onToggleSelection?.(t.id)}/></label>}
                    <span className="transaction-row-date">{day.transactions.length===1?dateLabel(day.date):''}</span>
            <div className="transaction-row-copy"><b>{t.description||t.payee||'Transaction'}</b><span>{t.payee||'Unknown payee'} · {t.category||'Other'}{t.subcategory?' · '+t.subcategory:''}</span></div>
            <strong className={t.type==='income'?'transaction-row-income':'transaction-row-expense'}>{t.type==='income'?'+':'−'}{money(t.amount)}</strong>
            {(onEdit||onDelete)&&<div className="transaction-row-menu-wrap"><button type="button" className="transaction-more-button" aria-label={'Actions for '+(t.description||'transaction')} aria-expanded={openMenuId===t.id} onClick={()=>setOpenMenuId(id=>id===t.id?null:t.id)}><span>•••</span></button>{openMenuId===t.id&&<><button type="button" className="transaction-menu-dismiss" aria-label="Close transaction menu" onClick={()=>setOpenMenuId(null)}></button><div className="transaction-action-menu">{onEdit&&<button type="button" onClick={()=>{setOpenMenuId(null);onEdit(t);}}><Pencil size={15}/>Edit transaction</button>}{onDelete&&<button type="button" className="danger-text" onClick={()=>{setOpenMenuId(null);onDelete(t);}}><Trash2 size={15}/>Delete transaction</button>}</div></>}</div>}
          </article>)}</div>
        </section>)}
      </section>)}
    </div>}
  </section>;
}

export default function App() {
  const [user,setUser] = useState(null);
  // Render the last successful snapshot immediately; refresh it from the private
  // repository in the background so startup does not wait for GitHub.
  const [data,setData] = useState(()=>{
    try {
      const cached=localStorage.getItem('spendwise-cache');
      if(!cached)return initial;
      const parsed=JSON.parse(cached);
      return {...initial,...parsed,transactions:Array.isArray(parsed?.transactions)?parsed.transactions:[],rules:parsed?.rules||{},categoryMappings:Array.isArray(parsed?.categoryMappings)?parsed.categoryMappings:[]};
    } catch { return initial; }
  });
  const [syncing,setSyncing] = useState(false);
  const [error,setError] = useState('');
  const [query,setQuery] = useState('');
  const transactionFilterPreferenceKey='spendwise.transactionFilters.v1';
  function readTransactionFilterPreferences(){try{return JSON.parse(localStorage.getItem(transactionFilterPreferenceKey)||'{}')||{};}catch{return {};}}
  const [savedFilterPreferences] = useState(()=>readTransactionFilterPreferences());
  const currentMonthLabel=monthKey(localDate());
  const [month,setMonth] = useState(()=>savedFilterPreferences.month&&savedFilterPreferences.month!==currentMonthLabel?savedFilterPreferences.month:'all');
  const [categoryFilter,setCategoryFilter] = useState(()=>savedFilterPreferences.categoryFilter??'all');
  const [typeFilter,setTypeFilter] = useState(()=>savedFilterPreferences.typeFilter??'all');
  const [dateFrom,setDateFrom] = useState(()=>savedFilterPreferences.dateFrom??'');
  const [dateTo,setDateTo] = useState(()=>savedFilterPreferences.dateTo??'');
  const [minAmount,setMinAmount] = useState(()=>savedFilterPreferences.minAmount??'');
  const [maxAmount,setMaxAmount] = useState(()=>savedFilterPreferences.maxAmount??'');
  const [sortBy,setSortBy] = useState(()=>savedFilterPreferences.sortBy??'date');
  const [sortDirection,setSortDirection] = useState(()=>savedFilterPreferences.sortDirection??'desc');
  const [transactionPage,setTransactionPage] = useState(1);
  const [selectedTransactionIds,setSelectedTransactionIds]=useState([]);
  const [openTransactionMenuId,setOpenTransactionMenuId]=useState(null);
  const [transactionView,setTransactionView]=useState(()=>{try{return localStorage.getItem('spendwise.transactionView')==='classic'?'classic':'redesigned';}catch{return 'redesigned';}});
  // The mobile transaction experience always uses redesigned cards. Preserve
  // the desktop preference, but restore cards whenever the viewport is mobile.
  useEffect(()=>{
    const mobileQuery=window.matchMedia('(max-width: 700px)');
    const applyMobileView=()=>{if(mobileQuery.matches)setTransactionView('redesigned');};
    applyMobileView();
    mobileQuery.addEventListener?.('change',applyMobileView);
    return ()=>mobileQuery.removeEventListener?.('change',applyMobileView);
  },[]);
  const [groupDialogOpen,setGroupDialogOpen]=useState(false);
  const [groupName,setGroupName]=useState('');
  const [groupCategory,setGroupCategory]=useState('Entertainment');
  const [groupDescription,setGroupDescription]=useState('');
  const [groupTargetId,setGroupTargetId]=useState('new');
  const [selectedGroupId,setSelectedGroupId]=useState(null);
  const [selectedAdvanceId,setSelectedAdvanceId]=useState(null);
  const [advanceForm,setAdvanceForm]=useState({name:'',assetType:'Land',location:'',seller:'',expectedValue:'',expectedDate:'',notes:'',status:'In progress'});
  const [advanceTransactionIds,setAdvanceTransactionIds]=useState([]);
  const [advanceSearch,setAdvanceSearch]=useState('');
  const [showAdvanceForm,setShowAdvanceForm]=useState(false);

  const [showForm,setShowForm] = useState(false);
  const [deleteTarget,setDeleteTarget] = useState(null);
  const [editTarget,setEditTarget] = useState(null);
  const [editForm,setEditForm] = useState(null);
  const [editSaving,setEditSaving] = useState(false);
  const [transactionGridApi,setTransactionGridApi] = useState(null);
  const [gridAggregate,setGridAggregate] = useState(null);
  const [showColumnPicker,setShowColumnPicker] = useState(false);
  const [columnVisibility,setColumnVisibility] = useState({});
  const [otherMappingSearch,setOtherMappingSearch] = useState('');
  const [savedMappingSearch,setSavedMappingSearch] = useState('');
  const [savedMappingCategory,setSavedMappingCategory] = useState('All');
  const [form,setForm] = useState({date:localDate(),description:'',payee:'',category:'Other',subcategory:'',amount:'',type:'expense'});
  const [mapping,setMapping] = useState({payee:'',category:'Other',subcategory:'',effectiveFrom:'',effectiveTo:''});
  const [editingMappingId,setEditingMappingId] = useState(null);
  const [csvImport,setCsvImport] = useState(null);
  const [activeScreen,setActiveScreen] = useState('dashboard');
  const [navOpen,setNavOpen] = useState(false);
  const [showMobileFilters,setShowMobileFilters] = useState(false);
  const [dashboardPeriod,setDashboardPeriod] = useState('8');
  const [dashboardGroupFilter,setDashboardGroupFilter] = useState('Self');
  const [dashboardSelectedMonth,setDashboardSelectedMonth] = useState(null);
  const [dashboardOpenMenuId,setDashboardOpenMenuId] = useState(null);
  const [showAdvancedTransactionFilters,setShowAdvancedTransactionFilters] = useState(false);
  const [insightQuestion,setInsightQuestion] = useState('');
  const [insightResult,setInsightResult] = useState('');
  const [insightLoading,setInsightLoading] = useState(false);
  const [insightError,setInsightError] = useState('');
  const [agentMessages,setAgentMessages] = useState([]);
  const [agentInput,setAgentInput] = useState('');
  const [agentLoading,setAgentLoading] = useState(false);
  const [agentError,setAgentError] = useState('');
  const [agentTools,setAgentTools] = useState([]);
  const [otherCategoryChoices,setOtherCategoryChoices] = useState({});
  const [newCategory,setNewCategory] = useState('');
  const [categoryToDelete,setCategoryToDelete] = useState('');
  const [replacementCategory,setReplacementCategory] = useState('');
  const [subcategoryCategory,setSubcategoryCategory] = useState('Groceries');
  const [newSubcategory,setNewSubcategory] = useState('');
  const [otherSubcategoryChoices,setOtherSubcategoryChoices] = useState({});
  const categoryOptions=data.categories?.length?data.categories:CATEGORIES;
  const subcategoryOptions=(category)=>data.subcategories?.[category]||[];

  async function refresh() {
    setSyncing(true); setError('');
    try {
      // /api/data already validates the session and returns the user, so a
      // separate /api/me request only adds another sequential network round trip.
      const requestStarted=performance.now();
      const res = await fetch('/api/data',{cache:'no-store'});
      const responseReceived=performance.now();
      if (res.status===401) {
        setUser(null);
        setData(initial);
        localStorage.removeItem('spendwise-cache');
        throw new Error('Please sign in with GitHub to access your private expenditure data.');
      }
      if (!res.ok) {
        const problem = await res.json().catch(() => ({}));
        const detail = problem.details ? (typeof problem.details === 'string' ? problem.details : JSON.stringify(problem.details)) : '';
        throw new Error([problem.error || 'Could not load your private data.', detail].filter(Boolean).join(' — '));
      }
      const json = await res.json();
      const parsedAt=performance.now();
      const freshData={...initial,...json.data,transactions:Array.isArray(json.data?.transactions)?json.data.transactions:[],rules:json.data?.rules||{},categoryMappings:Array.isArray(json.data?.categoryMappings)?json.data.categoryMappings:[]};
      setData(freshData);
      setUser(json.user||null);
      const cacheText=JSON.stringify(freshData);
      localStorage.setItem('spendwise-cache',cacheText);
      // Lightweight diagnostics: timings and sizes only; never log transaction contents.
      const metrics={
        apiMs:Math.round(responseReceived-requestStarted),
        parseMs:Math.round(parsedAt-responseReceived),
        totalMs:Math.round(parsedAt-requestStarted),
        payloadKB:Math.round((Number(res.headers.get('content-length'))||new Blob([JSON.stringify(json)]).size)/1024*10)/10,
        cacheKB:Math.round(cacheText.length/1024*10)/10,
        transactions:freshData.transactions.length,
        timestamp:new Date().toISOString()
      };
      try{localStorage.setItem('spendwise-performance',JSON.stringify(metrics));}catch{}
      if(import.meta.env.DEV||new URLSearchParams(location.search).has('debugPerf'))console.info('[Spendwise performance]',metrics);
    } catch(e) { setError(e.message); }
    finally { setSyncing(false); }
  }
  useEffect(()=>{ refresh(); },[]);
  async function save(next) {
    setData(next); localStorage.setItem('spendwise-cache',JSON.stringify(next));
    setSyncing(true); setError('');
    try {
      const res=await fetch('/api/data',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)});
      if(res.status===401) throw new Error('Your session expired. Sign in again.');
      if(!res.ok) { const j=await res.json().catch(()=>({})); const detail=j.details?String(j.details):''; throw new Error([j.error||'Sync failed.',detail&&detail!==j.error?detail:'',j.githubStatus?'GitHub status: '+j.githubStatus:''].filter(Boolean).join(' ')); }
      return true;
    } catch(e) { setError(e.message); return false; }
    finally { setSyncing(false); }
  }
  function openEditTransaction(transaction){
    setEditTarget(transaction);
    setEditForm({...transaction,date:transaction.date||transaction.transactionDate||localDate(),description:transaction.description||'',payee:transaction.payee||'',category:transaction.category||'Other',subcategory:transaction.subcategory||'',amount:String(transaction.amount??''),type:transaction.type||'expense',reference:transaction.reference||'',source:transaction.source||'',currency:transaction.currency||'INR'});
  }
  async function saveEditedTransaction(e){
    e.preventDefault();if(!editTarget||!editForm||editSaving)return;
    const amount=Number(editForm.amount);
    if(!editForm.description.trim()||!Number.isFinite(amount)||amount<=0){setError('Enter a description and a valid amount greater than zero.');return;}
    const updated={...editTarget,...editForm,date:editForm.date,transactionDate:editForm.date,description:editForm.description.trim(),payee:editForm.payee.trim()||editForm.description.trim(),category:editForm.category,subcategory:editForm.subcategory||'',amount,type:editForm.type};
    setEditSaving(true);
    try {
      const saved = await save({...data,transactions:data.transactions.map(t=>t.id===editTarget.id?updated:t)});
      if(saved){setEditTarget(null);setEditForm(null);}
    } finally { setEditSaving(false); }
  }
  async function deleteTransaction(transaction) {
    if(!transaction)return;
    // Close confirmation immediately; the save request may take time or fail.
    setDeleteTarget(null);
    const next={...data,transactions:data.transactions.filter(t=>t.id!==transaction.id)};
    await save(next);
  }
  function addTransaction(e) {
    e.preventDefault();
    const amount=Number(form.amount);
    if(!form.description.trim()||!amount||amount<=0) return;
    const payee=form.payee.trim()||form.description.trim();
    const next={...data,transactions:[{...form,id:crypto.randomUUID(),payee,amount,source:'Manual'},...data.transactions]};
    save(next); setForm({...form,description:'',payee:'',amount:''}); setShowForm(false);
  }
  async function importCsv(file) {
    if(!file)return;
    try{
      const text=await file.text();
      const lines=text.split(/\r\n|\n|\r/);
      const norm=h=>String(h||'').replace(/^\uFEFF/,'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
      // PhonePe exports include account and duration lines before the real CSV header.
      // Locate the actual transaction header instead of treating the first preamble line as headers.
      let headerLineIndex=-1;
      for(let i=0;i<Math.min(lines.length,30);i++){
        const cells=Papa.parse(lines[i],{skipEmptyLines:true}).data?.[0]||[];
        const names=cells.map(norm);
        if(names.includes('date')&&names.includes('amount')&&(names.includes('transactiontype')||names.includes('type'))&&(names.includes('transactiondetails')||names.includes('description'))){
          headerLineIndex=i;break;
        }
      }
      if(headerLineIndex<0){setError('Could not find the transaction header row. Please upload the original PhonePe CSV.');return;}
      const csvText=lines.slice(headerLineIndex).join('\n');
      Papa.parse(csvText,{header:true,skipEmptyLines:true,transformHeader:h=>h.replace(/^\uFEFF/,'').trim(),transform:value=>typeof value==='string'?value.trim():value,complete:({data:rows,meta})=>{
        const headers=meta.fields||Object.keys(rows[0]||{});
        if(!headers.length||!rows.length){setError('CSV is empty or has no transaction rows.');return;}
        const aliases={date:['date','transactiondate','transactiondatetime','createdat','timestamp'],amount:['amount','transactionamount','totalamount'],debit:['debit','withdrawal','debitamount'],credit:['credit','deposit','creditamount'],type:['type','transactiontype','drcr'],description:['description','remark','narration','details','transactiondetails'],payee:['payee','recipient','paidto','merchant','beneficiary','counterparty','name'],reference:['utr','reference','transactionid'],status:['status','transactionstatus']};
        const map={};Object.entries(aliases).forEach(([k,a])=>map[k]=headers.find(h=>a.includes(norm(h)))||'');
        const payees=[...new Set(rows.map(r=>{const explicit=map.payee&&map.payee!==map.description?String(r[map.payee]||'').trim():'';return explicit||extractCounterparty(r[map.description])||'Unspecified payee';}).filter(Boolean))];
        const cats={};payees.forEach(p=>{cats[p]=resolveImportedPayeeCategory(p,rows,map,data.categoryMappings,data.rules);});
        setCsvImport({batchId:crypto.randomUUID(),fileName:file.name,headers,rows,mapping:map,payees,payeeCategories:cats,payeeSubcategories:{},preview:null});
        setError('');
      },error:()=>setError('Unable to read CSV file.')});
    }catch{setError('Unable to read CSV file.');}
  }
  function updateCsvMapping(field,value){
    setCsvImport(c=>{
      const mapping={...c.mapping,[field]:value};
      if(field==='payee'||field==='description'){
        const payees=[...new Set(c.rows.map(r=>{const explicit=mapping.payee&&mapping.payee!==mapping.description?String(r[mapping.payee]||'').trim():'';return explicit||extractCounterparty(r[mapping.description])||'Unspecified payee';}).filter(Boolean))];
        const payeeCategories={};payees.forEach(p=>payeeCategories[p]=c.payeeCategories[p]&&c.payeeCategories[p]!=='Other'?c.payeeCategories[p]:resolveImportedPayeeCategory(p,c.rows,mapping,data.categoryMappings,data.rules));
        return {...c,mapping,payees,payeeCategories,preview:null};
      }
      return {...c,mapping,preview:null};
    });
  }
  function updatePayeeCategory(payee,category){setCsvImport(c=>({...c,preview:null,payeeCategories:{...c.payeeCategories,[payee]:category},payeeSubcategories:{...c.payeeSubcategories,[payee]:''}}));}
  function updatePayeeSubcategory(payee,subcategory){setCsvImport(c=>({...c,preview:null,payeeSubcategories:{...c.payeeSubcategories,[payee]:subcategory}}));}
  function buildCsvImportPreview(){
    const {rows,mapping:m,fileName,payeeCategories,payeeSubcategories={}}=csvImport;
    if(!m.date||!m.amount||!m.type){setError('Please map Transaction date, Amount, and Transaction type.');return null;}
    const imported=[];
    rows.forEach((row,rowIndex)=>{
      const val=k=>m[k]?String(row[m[k]]??'').trim():'';
      const number=v=>Math.abs(Number(String(v||'').replace(/[^0-9.-]/g,''))||0);
      const amount=number(val('amount'));
      if(!amount)return;
      const transactionType=val('type').trim().toLowerCase();
      const type=/credit|received|refund|deposit/.test(transactionType)?'income':'expense';
      const dateRaw=val('date'),dm=dateRaw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
      const date=dm?`${dm[3].length===2?'20'+dm[3]:dm[3]}-${dm[2].padStart(2,'0')}-${dm[1].padStart(2,'0')}`:normalizeDate(dateRaw);
      const description=val('description')||val('payee')||'Imported transaction';
      const explicitPayee=m.payee&&m.payee!==m.description?val('payee'):'';
      const payee=explicitPayee||extractCounterparty(description)||'Unspecified payee';
      if(/fail|declin|revers|cancel/i.test(val('status')))return;
      const category=payeeCategories[payee]&&payeeCategories[payee]!=='Other'?payeeCategories[payee]:(categoryForTransaction({date,payee,description},data.categoryMappings,data.rules)||guessCategory(payee+' '+description,data.rules));
      imported.push({id:`csv-${csvImport.batchId}-${rowIndex}`,rowIndex,date,transactionDate:date,description,payee,amount,currency:'INR',type,category,subcategory:payeeSubcategories[payee]||'',reference:val('reference')||undefined,source:fileName,rawRow:row});
    });
    const normalizeText=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,'').trim();
    const transactionKeys=t=>{
      const reference=normalizeText(t.reference);
      if(reference)return [`ref:${reference}`];
      return [`fallback:${t.date||t.transactionDate||''}|${Number(t.amount||0).toFixed(2)}|${t.type||'expense'}|${normalizeText(t.payee)}|${normalizeText(t.description)}`];
    };
    const seen=new Set(data.transactions.flatMap(t=>transactionKeys(t)));
    return imported.map(t=>{
      const keys=transactionKeys(t);
      const duplicate=keys.some(k=>seen.has(k));
      keys.forEach(k=>seen.add(k));
      return {...t,duplicate,included:!duplicate};
    });
  }
  async function confirmCsvImport(){
    if(!csvImport)return;
    if(!csvImport.preview){
      const preview=buildCsvImportPreview();
      if(!preview)return;
      setCsvImport(c=>({...c,preview}));
      setError('');
      return;
    }
    const selected=csvImport.preview.filter(t=>t.included);
    if(!selected.length){setError('Select at least one transaction to import.');return;}
    const categoryMappings=[...(data.categoryMappings||[])];
    const byPayee={};
    selected.forEach(t=>{const p=(t.payee||t.description||'').trim();if(!byPayee[p])byPayee[p]=[];byPayee[p].push(t.date);});
    Object.entries(byPayee).forEach(([payee,dates])=>{
      const category=selected.find(t=>t.payee===payee)?.category||'Other';
      if(category==='Other')return;
      const exists=categoryMappings.some(m=>m.active!==false&&m.matchText?.toLowerCase()===payee.toLowerCase()&&m.category===category);
      if(!exists)categoryMappings.push({id:crypto.randomUUID(),matchText:payee,category,subcategory:selected.find(t=>t.payee===payee)?.subcategory||'',effectiveFrom:dates.slice().sort()[0],effectiveTo:'',createdAt:new Date().toISOString()});
    });
    const transactions=[...selected.map(({duplicate,included,rowIndex,rawRow,...t})=>t),...data.transactions];
    const duplicateCount=csvImport.preview.filter(t=>t.duplicate).length;
    const excludedCount=csvImport.preview.filter(t=>!t.included).length;
    const saved=await save({...data,categoryMappings,transactions});
    if(!saved)return;
    setCsvImport(null);
    setError(`Imported ${selected.length} transactions; ${excludedCount} excluded (${duplicateCount} detected duplicates).`);
  }
  function addMapping(e) {
    e.preventDefault();
    const matchText=mapping.payee.trim();
    if(!matchText)return;
    const previous=(data.categoryMappings||[]).find(m=>m.id===editingMappingId);
    const rule={id:editingMappingId||crypto.randomUUID(),matchText,category:mapping.category,subcategory:mapping.subcategory||'',effectiveFrom:mapping.effectiveFrom||'',effectiveTo:mapping.effectiveTo||'',createdAt:previous?.createdAt||new Date().toISOString()};
    if(rule.effectiveFrom&&rule.effectiveTo&&rule.effectiveFrom>rule.effectiveTo){setError('Start date must be on or before end date.');return;}
    const categoryMappings=editingMappingId?(data.categoryMappings||[]).map(m=>m.id===editingMappingId?rule:m):[...(data.categoryMappings||[]),rule];
    const affectedTexts=[previous?.matchText,rule.matchText].filter(Boolean).map(x=>x.toLowerCase());
    const transactions=data.transactions.map(t=>{
      const haystack=`${t.payee||''} ${t.description||''}`.toLowerCase();
      if(!affectedTexts.some(x=>haystack.includes(x)))return t;
      const matchingMapping=categoryMappings
        .filter(m=>m.active!==false&&m.matchText&&haystack.includes(m.matchText.toLowerCase())
          &&(!m.effectiveFrom||(t.date||t.transactionDate||'')>=m.effectiveFrom)
          &&(!m.effectiveTo||(t.date||t.transactionDate||'')<=m.effectiveTo))
        .sort((a,b)=>(b.effectiveFrom||'').localeCompare(a.effectiveFrom||''))[0];
      return {
        ...t,
        category:categoryForTransaction({...t,category:'Other'},categoryMappings,data.rules),
        subcategory:matchingMapping?.subcategory||''
      };
    });
    save({...data,categoryMappings,transactions});
    setMapping({payee:'',category:'Other',subcategory:'',effectiveFrom:'',effectiveTo:''});
    setEditingMappingId(null);
  }
  function editCategoryMapping(rule){
    setEditingMappingId(rule.id);
    setMapping({payee:rule.matchText||'',category:rule.category||'Other',subcategory:rule.subcategory||'',effectiveFrom:rule.effectiveFrom||'',effectiveTo:rule.effectiveTo||''});
    setError('');
    window.scrollTo({top:0,behavior:'smooth'});
  }
  async function updateOtherMappings(){
    const pending=Object.entries(otherCategoryChoices).filter(([,category])=>category&&category!=='Other');
    if(!pending.length){setError('Choose a category for at least one description before updating.');return;}
    const categoryMappings=[...(data.categoryMappings||[])];
    for(const [description,category] of pending){
      const matchText=String(description||'').trim();
      if(!matchText)continue;
      const existing=categoryMappings.findIndex(m=>m.matchText?.toLowerCase()===matchText.toLowerCase()&&!m.effectiveFrom&&!m.effectiveTo);
      const rule={id:existing>=0?categoryMappings[existing].id:crypto.randomUUID(),matchText,category,effectiveFrom:'',effectiveTo:'',createdAt:new Date().toISOString()};
      if(existing>=0)categoryMappings[existing]=rule;else categoryMappings.push(rule);
    }
    const withSubcategories=categoryMappings.map(m=>{const subcategory=otherSubcategoryChoices[m.matchText];return subcategory?{...m,subcategory}:m;});
    const transactions=recategorizeTransactions(data.transactions,withSubcategories,data.rules);
    await save({...data,categoryMappings:withSubcategories,transactions});
    setOtherCategoryChoices({});setOtherSubcategoryChoices({});
    await refresh();
  }
  async function addCategory(e){
    e.preventDefault();
    const name=newCategory.trim();
    if(!name)return;
    if(categoryOptions.some(c=>c.toLowerCase()===name.toLowerCase())){setError('That category already exists.');return;}
    await save({...data,categories:[...categoryOptions,name]});setNewCategory('');
  }
  async function addSubcategory(e){
    e.preventDefault();const name=newSubcategory.trim();if(!name)return;
    const existing=subcategoryOptions(subcategoryCategory);
    if(existing.some(x=>x.toLowerCase()===name.toLowerCase())){setError('That subcategory already exists.');return;}
    await save({...data,subcategories:{...(data.subcategories||{}),[subcategoryCategory]:[...existing,name]}});
    setNewSubcategory('');
  }
  async function deleteSubcategory(category,name){
    const subcategories={...(data.subcategories||{}),[category]:subcategoryOptions(category).filter(x=>x!==name)};
    const transactions=data.transactions.map(t=>t.category===category&&t.subcategory===name?{...t,subcategory:''}:t);
    const categoryMappings=(data.categoryMappings||[]).map(m=>m.category===category&&m.subcategory===name?{...m,subcategory:''}:m);
    await save({...data,subcategories,transactions,categoryMappings});
  }
  async function deleteCategory(){
    const name=categoryToDelete;if(!name)return;
    const used=data.transactions.some(t=>t.category===name)||(data.categoryMappings||[]).some(m=>m.category===name)||Object.values(data.rules||{}).includes(name);
    if(used&&!replacementCategory){setError('Choose a replacement category before deleting this category.');return;}
    if(used&&replacementCategory===name){setError('Replacement category must be different.');return;}
    const target=used?replacementCategory:'';
    const transactions=data.transactions.map(t=>t.category===name?{...t,category:target,subcategory:''}:t);
    const categoryMappings=(data.categoryMappings||[]).map(m=>m.category===name?{...m,category:target}:m);
    const rules=Object.fromEntries(Object.entries(data.rules||{}).map(([k,v])=>[k,v===name?target:v]));
    const subcategories={...(data.subcategories||{})};delete subcategories[name];
    await save({...data,categories:categoryOptions.filter(c=>c!==name),subcategories,transactions,categoryMappings,rules});
    setCategoryToDelete('');setReplacementCategory('');await refresh();
  }
  function removeCategoryMapping(id){
    const removed=(data.categoryMappings||[]).find(m=>m.id===id);
    const categoryMappings=(data.categoryMappings||[]).filter(m=>m.id!==id);
    const transactions=data.transactions.map(t=>{
      const haystack=`${t.payee||''} ${t.description||''}`.toLowerCase();
      const date=t.date||t.transactionDate||'';
      const matched=removed?.matchText&&haystack.includes(removed.matchText.toLowerCase())&&(!removed.effectiveFrom||date>=removed.effectiveFrom)&&(!removed.effectiveTo||date<=removed.effectiveTo);
      return matched?{...t,category:categoryForTransaction({...t,category:'Other'},categoryMappings,data.rules),subcategory:''}:t;
    });
    save({...data,categoryMappings,transactions});
    if(editingMappingId===id){setEditingMappingId(null);setMapping({payee:'',category:'Other',subcategory:'',effectiveFrom:'',effectiveTo:''});}
  }
  const months=useMemo(()=>['all',...Array.from(new Set([monthKey(localDate()),...data.transactions.map(t=>monthKey(t.date))])).filter(x=>x!=='Unknown')],[data.transactions]);
  const filtered=useMemo(()=>{
    const rows=data.transactions.filter(t=>(month==='all'||monthKey(t.date)===month)
      &&(categoryFilter==='all'||t.category===categoryFilter)
      &&(typeFilter==='all'||(typeFilter==='expense'?t.type!=='income':t.type==='income'))
      &&(!dateFrom||t.date>=dateFrom)&&(!dateTo||t.date<=dateTo)
      &&(minAmount===''||Number(t.amount)>=Number(minAmount))
      &&(maxAmount===''||Number(t.amount)<=Number(maxAmount))
      &&(`${t.description||''} ${t.payee||''} ${t.category||''}`.toLowerCase().includes(query.toLowerCase())));
    return rows.sort((a,b)=>{
      let av=a[sortBy]??'',bv=b[sortBy]??'';
      if(sortBy==='amount'){av=Number(av)||0;bv=Number(bv)||0;}
      else {av=String(av).toLowerCase();bv=String(bv).toLowerCase();}
      const result=av>bv?1:av<bv?-1:0;
      return sortDirection==='asc'?result:-result;
    });
  },[data.transactions,month,categoryFilter,typeFilter,dateFrom,dateTo,minAmount,maxAmount,query,sortBy,sortDirection]);
  useEffect(()=>{setTransactionPage(1);},[query,month,categoryFilter,typeFilter,dateFrom,dateTo,minAmount,maxAmount,sortBy,sortDirection]);
  useEffect(()=>{setTransactionPage(page=>Math.min(page,Math.max(1,Math.ceil(filtered.length/20))));},[filtered.length]);
  useEffect(()=>{try{localStorage.setItem(transactionFilterPreferenceKey,JSON.stringify({month,categoryFilter,typeFilter,dateFrom,dateTo,minAmount,maxAmount,sortBy,sortDirection}));}catch{}},[month,categoryFilter,typeFilter,dateFrom,dateTo,minAmount,maxAmount,sortBy,sortDirection]);
  const transactionSummary=useMemo(()=>{const expenses=filtered.filter(t=>t.type!=='income').reduce((sum,t)=>sum+(Number(t.amount)||0),0);const income=filtered.filter(t=>t.type==='income').reduce((sum,t)=>sum+(Number(t.amount)||0),0);return {expenses,income,net:income-expenses};},[filtered]);
  const transactionPageSize=20;
  const transactionPageCount=Math.max(1,Math.ceil(filtered.length/transactionPageSize));
  const transactionPageRows=filtered.slice((transactionPage-1)*transactionPageSize,transactionPage*transactionPageSize);
  const transactionMonthGroups=useMemo(()=>{
    const months=new Map();
    transactionPageRows.forEach(t=>{
      const date=t.date||t.transactionDate||'Unknown';
      const month=date==='Unknown'?'Date unavailable':new Date(date+'T00:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'});
      if(!months.has(month))months.set(month,new Map());
      const days=months.get(month);
      if(!days.has(date))days.set(date,[]);
      days.get(date).push(t);
    });
    return [...months.entries()].map(([month,days])=>({month,days:[...days.entries()].map(([date,transactions])=>({date,transactions,total:transactions.filter(t=>t.type!=='income').reduce((n,t)=>n+(Number(t.amount)||0),0)})),total:[...days.values()].flat().filter(t=>t.type!=='income').reduce((n,t)=>n+(Number(t.amount)||0),0)}));
  },[transactionPageRows]);
  const transactionDateLabel=date=>date==='Unknown'?'Date unavailable':new Date(date+'T00:00:00').toLocaleDateString('en-IN',{day:'2-digit',month:'short'});
  const transactionColumnOptions=[{key:'select',label:'Select'},{key:'date',label:'Date'},{key:'description',label:'Description'},{key:'payee',label:'Payee'},{key:'category',label:'Category'},{key:'subcategory',label:'Subcategory'},{key:'type',label:'Transaction type'},{key:'amount',label:'Amount'},{key:'actions',label:'Actions'}];
  const transactionColumnPreferenceKey='spendwise.transactionGrid.columns.v1';
  function readTransactionColumnPreferences(){try{return JSON.parse(localStorage.getItem(transactionColumnPreferenceKey)||'{}')||{};}catch{return {};}}
  function getTransactionColumnVisibility(api){return Object.fromEntries(api.getColumnState().map(c=>[c.colId,!c.hide]));}
  function syncTransactionColumnVisibility(api){if(!api)return;const visibility=getTransactionColumnVisibility(api);setColumnVisibility(visibility);try{localStorage.setItem(transactionColumnPreferenceKey,JSON.stringify(visibility));}catch{}}
  function persistTransactionColumnPreferences(api){try{localStorage.setItem(transactionColumnPreferenceKey,JSON.stringify(getTransactionColumnVisibility(api)));}catch{}}
  function applyTransactionColumnPreferences(api){const prefs=readTransactionColumnPreferences();if(Object.keys(prefs).length)api.applyColumnState({state:transactionColumnOptions.filter(c=>c.key!=='actions').map(c=>({colId:c.key,hide:prefs[c.key]===false})),defaultState:{}});api.setColumnsVisible(['actions'],true);setColumnVisibility(getTransactionColumnVisibility(api));}
  function updateGridAggregate(api){if(!api)return;const rows=[];api.forEachNodeAfterFilter(node=>{if(!node.rowPinned&&node.data)rows.push(node.data);});const debit=rows.filter(t=>t.type!=='income').reduce((s,t)=>s+(Number(t.amount)||0),0);const credit=rows.filter(t=>t.type==='income').reduce((s,t)=>s+(Number(t.amount)||0),0);setGridAggregate({count:rows.length,debit,credit,net:debit-credit});}
  function setTransactionColumnVisible(key,visible){if(!transactionGridApi)return;transactionGridApi.setColumnsVisible([key],visible);setColumnVisibility(current=>{const next={...current,[key]:visible};try{localStorage.setItem(transactionColumnPreferenceKey,JSON.stringify(next));}catch{}return next;});}
  function setAllTransactionColumnsVisible(visible){if(!transactionGridApi)return;const keys=transactionColumnOptions.filter(c=>!['select','actions'].includes(c.key)).map(c=>c.key);transactionGridApi.setColumnsVisible(keys,visible);setColumnVisibility(current=>{const next={...current,...Object.fromEntries(keys.map(key=>[key,visible]))};try{localStorage.setItem(transactionColumnPreferenceKey,JSON.stringify(next));}catch{}return next;});}
  const transactionColumns=useMemo(()=>[
    {headerName:'Date',field:'date',flex:1,minWidth:92,filter:'agDateColumnFilter',valueFormatter:p=>p.value?new Date(p.value+'T00:00:00').toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}):''},
    {headerName:'Description',field:'description',flex:2,minWidth:130,filter:'agTextColumnFilter',tooltipField:'description',tooltipValueGetter:p=>p.value||'',cellClass:'description-grid-cell'},
    {headerName:'Payee',field:'payee',flex:1.2,minWidth:100,filter:'agTextColumnFilter'},
    {headerName:'Category',field:'category',flex:1,minWidth:96,filter:'agTextColumnFilter',cellClass:'category-grid-cell'},
    {headerName:'Subcategory',field:'subcategory',flex:1,minWidth:95,filter:'agTextColumnFilter',valueFormatter:p=>p.value||'—'},
    {headerName:'Type',field:'type',flex:.7,minWidth:72,filter:'agTextColumnFilter',valueFormatter:p=>p.value==='income'?'Credit':'Debit'},
    {headerName:'Amount',field:'amount',flex:1,minWidth:90,filter:'agNumberColumnFilter',type:'numericColumn',valueFormatter:p=>money(p.value),cellClass:p=>p.data?.type==='income'?'grid-income':'grid-expense'},
    {headerName:'',colId:'actions',width:112,minWidth:112,maxWidth:112,hide:false,lockVisible:true,sortable:false,filter:false,resizable:false,suppressHeaderMenuButton:true,cellStyle:{overflow:'visible',display:'flex',alignItems:'center',justifyContent:'center'},cellRenderer:p=><div className="grid-row-actions"><button type="button" className="grid-row-action" aria-label={'Edit '+(p.data.description||'transaction')} title="Edit transaction" onClick={e=>{e.stopPropagation();openEditTransaction(p.data);}}>Edit</button><button type="button" className="grid-row-action danger" aria-label={'Delete '+(p.data.description||'transaction')} title="Delete transaction" onClick={e=>{e.stopPropagation();setDeleteTarget(p.data);}}>Delete</button></div>},
  ],[openTransactionMenuId]);
  const transactionPageColumns=useMemo(()=>[
    {headerName:'',colId:'select',width:48,minWidth:48,maxWidth:48,sortable:false,filter:false,resizable:false,suppressHeaderMenuButton:true,headerComponent:()=> <input type="checkbox" aria-label="Select all transactions on this page" checked={transactionPageRows.length>0&&transactionPageRows.every(t=>selectedTransactionIds.includes(t.id))} onChange={e=>setSelectedTransactionIds(ids=>e.target.checked?[...new Set([...ids,...transactionPageRows.map(t=>t.id)])]:ids.filter(id=>!transactionPageRows.some(t=>t.id===id)))}/>,cellRenderer:p=><input type="checkbox" aria-label={'Select '+(p.data.description||'transaction')} checked={selectedTransactionIds.includes(p.data.id)} onChange={()=>toggleTransactionSelection(p.data.id)}/>}
  ,...transactionColumns
  ],[transactionColumns,transactionPageRows,selectedTransactionIds]);
  const expenseGroups=Array.isArray(data.expenseGroups)?data.expenseGroups:[];
  const selectedTransactions=data.transactions.filter(t=>selectedTransactionIds.includes(t.id));
  function toggleTransactionSelection(id){setSelectedTransactionIds(ids=>ids.includes(id)?ids.filter(x=>x!==id):[...ids,id]);}
  function openGroupDialog(){if(!selectedTransactionIds.length)return;setGroupName('');setGroupDescription('');setGroupCategory(selectedTransactions.find(t=>t.type!=='income')?.category||'Entertainment');setGroupTargetId('new');setGroupDialogOpen(true);}
  async function saveTransactionGroup(e){
    e.preventDefault();if(!selectedTransactionIds.length)return;
    const groupId=groupTargetId==='new'?crypto.randomUUID():groupTargetId;
    const current=expenseGroups.find(g=>g.id===groupId);
    if(groupTargetId==='new'&&!groupName.trim())return;
    const existingIds=new Set(expenseGroups.flatMap(g=>g.transactionIds||[]));
    const attachIds=selectedTransactionIds.filter(id=>!existingIds.has(id));
    if(!attachIds.length){setError('All selected transactions already belong to a group.');return;}
    const groups=groupTargetId==='new'?[...expenseGroups,{id:groupId,name:groupName.trim(),category:groupCategory,description:groupDescription.trim(),createdAt:new Date().toISOString(),transactionIds:attachIds}]:expenseGroups.map(g=>g.id===groupId?{...g,transactionIds:[...new Set([...(g.transactionIds||[]),...attachIds])]}:g);
    const saved=await save({...data,expenseGroups:groups});
    if(saved){setSelectedTransactionIds([]);setGroupDialogOpen(false);setActiveScreen('groups');setSelectedGroupId(groupId);}
  }
  async function removeFromGroup(groupId,transactionId){
    const groups=expenseGroups.map(g=>g.id===groupId?{...g,transactionIds:(g.transactionIds||[]).filter(id=>id!==transactionId)}:g).filter(g=>(g.transactionIds||[]).length>0);
    await save({...data,expenseGroups:groups});
  }
  function groupTotals(group){
    const members=data.transactions.filter(t=>(group.transactionIds||[]).includes(t.id));
    const paid=members.filter(t=>t.type!=='income').reduce((n,t)=>n+(Number(t.amount)||0),0);
    const received=members.filter(t=>t.type==='income').reduce((n,t)=>n+(Number(t.amount)||0),0);
    const balance=paid-received;
    return {members,paid,received,net:balance,balance,collectible:Math.max(balance,0),payable:Math.max(-balance,0)};
  }
  const assetAdvances=Array.isArray(data.assetAdvances)?data.assetAdvances:[];
  function advanceTotals(advance){
    const members=data.transactions.filter(t=>(advance.transactionIds||[]).includes(t.id));
    const paid=members.filter(t=>t.type!=='income').reduce((n,t)=>n+(Number(t.amount)||0),0);
    const refunded=members.filter(t=>t.type==='income').reduce((n,t)=>n+(Number(t.amount)||0),0);
    const netPaid=paid-refunded;
    const assetValue=Number(advance.expectedValue)||0;
    const remaining=assetValue>0?Math.max(0,assetValue-netPaid):null;
    return {members,paid,refunded,netPaid,remaining,expectedValue:assetValue,net:netPaid};
  }
  function openAdvanceForm(){
    setAdvanceForm({name:'',assetType:'Land',location:'',seller:'',expectedValue:'',expectedDate:'',notes:'',status:'In progress'});
    setAdvanceTransactionIds([]);setAdvanceSearch('');setShowAdvanceForm(true);setSelectedAdvanceId(null);
  }
  async function saveAssetAdvance(e){
    e.preventDefault();
    if(!advanceForm.name.trim()){setError('Enter a name for this asset advance.');return;}
    if(!advanceTransactionIds.length){setError('Link at least one existing payment transaction.');return;}
    const used=new Set(assetAdvances.flatMap(a=>a.transactionIds||[]));
    const attach=advanceTransactionIds.filter(id=>!used.has(id));
    if(!attach.length){setError('Those transactions are already linked to an asset advance.');return;}
    const record={id:crypto.randomUUID(),...advanceForm,name:advanceForm.name.trim(),location:advanceForm.location.trim(),seller:advanceForm.seller.trim(),expectedValue:Number(advanceForm.expectedValue)||0,notes:advanceForm.notes.trim(),createdAt:new Date().toISOString(),transactionIds:attach};
    const saved=await save({...data,assetAdvances:[...assetAdvances,record]});
    if(saved){setShowAdvanceForm(false);setSelectedAdvanceId(record.id);setAdvanceTransactionIds([]);}
  }
  async function linkTransactionsToAdvance(advanceId){
    const used=new Set(assetAdvances.flatMap(a=>a.transactionIds||[]));
    const attach=advanceTransactionIds.filter(id=>!used.has(id));
    if(!attach.length){setError('Select at least one unlinked transaction.');return;}
    const assetAdvancesNext=assetAdvances.map(a=>a.id===advanceId?{...a,transactionIds:[...new Set([...(a.transactionIds||[]),...attach])]}:a);
    const saved=await save({...data,assetAdvances:assetAdvancesNext});
    if(saved)setAdvanceTransactionIds([]);
  }
  async function updateAssetAdvance(advanceId,patch){
    const assetAdvancesNext=assetAdvances.map(a=>a.id===advanceId?{...a,...patch}:a);
    await save({...data,assetAdvances:assetAdvancesNext});
  }
  async function unlinkAdvanceTransaction(advanceId,transactionId){
    const assetAdvancesNext=assetAdvances.map(a=>a.id===advanceId?{...a,transactionIds:(a.transactionIds||[]).filter(id=>id!==transactionId)}:a);
    await save({...data,assetAdvances:assetAdvancesNext});
  }
  function changeSort(field){if(sortBy===field)setSortDirection(d=>d==='asc'?'desc':'asc');else{setSortBy(field);setSortDirection(field==='date'||field==='amount'?'desc':'asc');}}
  function sortLabel(field,label){return <button type="button" className="sort-header" onClick={()=>changeSort(field)}>{label}<span>{sortBy===field?(sortDirection==='asc'?'↑':'↓'):'↕'}</span></button>;}
  function clearTransactionFilters(){setQuery('');setMonth('all');setCategoryFilter('all');setTypeFilter('all');setDateFrom('');setDateTo('');setMinAmount('');setMaxAmount('');}
  // Keep derived collections referentially stable. This prevents chart/category
  // calculations from repeating on unrelated UI state changes (dialogs, menus, etc.).
  const expenses=useMemo(()=>filtered.filter(t=>t.type!=='income'),[filtered]);
  const incomeTransactions=useMemo(()=>filtered.filter(t=>t.type==='income'),[filtered]);
  const total=transactionSummary.expenses;
  const income=transactionSummary.income;
  const trend=useMemo(()=>{
    const map={};
    expenses.forEach(t=>{const d=new Date(t.date+'T00:00:00');const k=d.toLocaleString('en-IN',{month:'short',year:'2-digit'});map[k]=(map[k]||0)+(Number(t.amount)||0);});
    return Object.entries(map).map(([name,amount])=>({name,amount})).slice(-8);
  },[expenses]);
  const categoryData=useMemo(()=>{const map={};const showSubcategories=categoryFilter!=='all'&&expenses.some(t=>String(t.subcategory||'').trim());expenses.forEach(t=>{const name=showSubcategories?(String(t.subcategory||'').trim()||'Unspecified'): (t.category||'Other');map[name]=(map[name]||0)+Number(t.amount||0);});return Object.entries(map).map(([name,value])=>({name,value})).sort((a,b)=>b.value-a.value);},[expenses,categoryFilter]);
  const categoryChartTitle=categoryFilter!=='all'&&expenses.some(t=>String(t.subcategory||'').trim())?'By subcategory':'By category';
  const categoryChartDescription=categoryChartTitle==='By subcategory'?`Subcategory breakdown for ${categoryFilter}`:'Where your money goes';
  const avg=trend.length?trend.reduce((s,x)=>s+x.amount,0)/trend.length:0;
  const dashboardPeriodFiltered=useMemo(()=>{
    const selectedGroup=dashboardGroupFilter==='all'?null:expenseGroups.find(group=>group.name===dashboardGroupFilter);
    const selectedIds=selectedGroup?new Set(selectedGroup.transactionIds||[]):null;
    const periodRows=dashboardPeriod==='all'?filtered:(()=>{
      const months=Math.max(1,Number(dashboardPeriod)||8);
      const cutoff=new Date();cutoff.setDate(1);cutoff.setMonth(cutoff.getMonth()-(months-1));
      const cutoffKey=`${cutoff.getFullYear()}-${String(cutoff.getMonth()+1).padStart(2,'0')}`;
      return filtered.filter(t=>String(t.date||t.transactionDate||'').slice(0,7)>=cutoffKey);
    })();
    return selectedIds?periodRows.filter(t=>selectedIds.has(t.id)):periodRows;
  },[filtered,dashboardPeriod,dashboardGroupFilter,expenseGroups]);
  const dashboardExpenses=useMemo(()=>dashboardPeriodFiltered.filter(t=>t.type!=='income'),[dashboardPeriodFiltered]);
  const dashboardIncome=useMemo(()=>dashboardPeriodFiltered.filter(t=>t.type==='income'),[dashboardPeriodFiltered]);
  const dashboardSpent=dashboardExpenses.reduce((sum,t)=>sum+(Number(t.amount)||0),0);
  const dashboardReceived=dashboardIncome.reduce((sum,t)=>sum+(Number(t.amount)||0),0);
  const dashboardMonthCount=Math.max(1,Number(dashboardPeriod)||8);
  const dashboardMonthlyStacks=useMemo(()=>{
    const count=dashboardPeriod==='all'?8:Math.max(1,Number(dashboardPeriod)||8);
    const monthDates=Array.from({length:count},(_,index)=>{
      const date=new Date();date.setDate(1);date.setMonth(date.getMonth()-(count-1-index));
      const key=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
      return {key,label:date.toLocaleDateString('en-IN',{month:'short'})};
    });
    const categoryTotals={};
    dashboardExpenses.forEach(t=>{const key=String(t.date||t.transactionDate||'').slice(0,7);if(!monthDates.some(m=>m.key===key))return;const category=String(t.subcategory||t.category||'Other');categoryTotals[category]=(categoryTotals[category]||0)+(Number(t.amount)||0);});
    const topCategories=Object.entries(categoryTotals).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([name])=>name);
    const otherTotal=Object.entries(categoryTotals).filter(([name])=>!topCategories.includes(name)).reduce((sum,[,value])=>sum+value,0);
    const series=[...topCategories.map((name,index)=>({key:name,name,color:['#315f86','#e47a35','#8bc7e8'][index]}))];
    if(otherTotal>0)series.push({key:'__other',name:'Other',color:'#9aa9b8'});
    const rows=monthDates.map(month=>({month:month.label,monthKey:month.key,total:0,...Object.fromEntries(series.map(item=>[item.key,0]))}));
    const rowMap=new Map(rows.map(row=>[row.monthKey,row]));
    dashboardExpenses.forEach(t=>{
      const row=rowMap.get(String(t.date||t.transactionDate||'').slice(0,7));if(!row)return;
      const amount=Number(t.amount)||0;const category=String(t.subcategory||t.category||'Other');
      const key=topCategories.includes(category)?category:(series.some(item=>item.key==='__other')?'__other':null);
      if(key){row[key]+=amount;row.total+=amount;}
    });
    const activeIndexes=rows.map((row,index)=>row.total>0?index:-1).filter(index=>index>=0);
    const visibleRows=activeIndexes.length?rows.slice(activeIndexes[0],activeIndexes[activeIndexes.length-1]+1):rows;
    return {rows:visibleRows,series,highest:visibleRows.reduce((best,row)=>row.total>(best?.total||0)?row:best,null)};
  },[dashboardExpenses,dashboardPeriod]);
  const dashboardSubcategoryData=useMemo(()=>{
    const totals={};
    dashboardExpenses.forEach(t=>{const name=String(t.subcategory||'').trim()||String(t.category||'Other');totals[name]=(totals[name]||0)+(Number(t.amount)||0);});
    return Object.entries(totals).map(([name,value])=>({name,value,percent:dashboardSpent?value/dashboardSpent*100:0})).sort((a,b)=>b.value-a.value).slice(0,5);
  },[dashboardExpenses,dashboardSpent]);
  const dashboardActiveMonthKeys=useMemo(()=>[...new Set(dashboardExpenses.map(t=>String(t.date||t.transactionDate||'').slice(0,7)).filter(key=>/^\d{4}-\d{2}$/.test(key)))].sort(),[dashboardExpenses]);
  const dashboardAverage=dashboardActiveMonthKeys.length?dashboardSpent/dashboardActiveMonthKeys.length:0;
  const dashboardRangeLabel=dashboardActiveMonthKeys.length?`${new Date(dashboardActiveMonthKeys[0]+'-01T00:00:00').toLocaleDateString('en-IN',{month:'short'})}–${new Date(dashboardActiveMonthKeys[dashboardActiveMonthKeys.length-1]+'-01T00:00:00').toLocaleDateString('en-IN',{month:'short'})}`:'No activity';
  const dashboardRows=filtered.slice(0,10);
  const dashboardMobileRows=dashboardPeriodFiltered.slice(0,4);
  const dashboardRecentGroups=useMemo(()=>{
    const groups=new Map();
    dashboardMobileRows.forEach(t=>{const date=t.date||t.transactionDate||'';const label=date?new Date(date+'T00:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'}):'Date unavailable';if(!groups.has(label))groups.set(label,[]);groups.get(label).push(t);});
    return [...groups.entries()].map(([label,rows])=>({label,rows,total:rows.filter(t=>t.type!=='income').reduce((sum,t)=>sum+(Number(t.amount)||0),0)}));
  },[dashboardMobileRows]);
  async function generateInsights(question=insightQuestion){
    if(insightLoading)return;
    setInsightLoading(true);setInsightError('');setInsightResult('');
    const expenseRows=filtered.filter(t=>t.type!=='income');
    const incomeRows=filtered.filter(t=>t.type==='income');
    const byMonth={};const byCategory={};
    for(const t of filtered){
      const period=monthKey(t.date);
      const bucket=byMonth[period]||(byMonth[period]={income:0,expenses:0,transactions:0});
      bucket.transactions++;
      if(t.type==='income')bucket.income+=Number(t.amount)||0;else bucket.expenses+=Number(t.amount)||0;
      if(t.type!=='income'){const category=t.category||'Other';const group=byCategory[category]||(byCategory[category]={amount:0,count:0});group.amount+=Number(t.amount)||0;group.count++;}
    }
    const report={currency:'INR',period:{from:dateFrom||null,to:dateTo||null,month:month==='all'?'All selected months':month},totals:{expenses:expenseRows.reduce((sum,t)=>sum+(Number(t.amount)||0),0),income:incomeRows.reduce((sum,t)=>sum+(Number(t.amount)||0),0),expenseCount:expenseRows.length,incomeCount:incomeRows.length,transactionCount:filtered.length},monthly:Object.entries(byMonth).map(([period,v])=>({period,...Object.fromEntries(Object.entries(v).map(([k,n])=>[k,Math.round(n)]))})).slice(-18),categories:Object.entries(byCategory).map(([category,v])=>({category,amount:Math.round(v.amount),count:v.count})).sort((x,y)=>y.amount-x.amount).slice(0,15),expenseGroups:expenseGroups.map(g=>{const members=filtered.filter(t=>(g.transactionIds||[]).includes(t.id));const paid=members.filter(t=>t.type!=='income').reduce((n,t)=>n+(Number(t.amount)||0),0);const received=members.filter(t=>t.type==='income').reduce((n,t)=>n+(Number(t.amount)||0),0);return {name:g.name,category:g.category,paid:Math.round(paid),received:Math.round(received),net:Math.round(paid-received),transactionCount:members.length};}).filter(g=>g.transactionCount>0)};
    try{const response=await fetch('/api/insights',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({report,question:question.trim()})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not generate insights. Please try again.');setInsightResult(result.insight||'No insight was returned.');}
    catch(error){setInsightError(error.message||'Something went wrong while generating insights.');}
    finally{setInsightLoading(false);}
  }
  async function sendAgentMessage(text=agentInput){
    const question=String(text||'').trim();
    if(!question||agentLoading)return;
    const history=agentMessages.slice(-8).map(m=>({role:m.role,content:m.content}));
    setAgentMessages(messages=>[...messages,{role:'user',content:question}]);
    setAgentInput('');setAgentLoading(true);setAgentError('');setAgentTools([]);
    try{
      const response=await fetch('/api/agent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question,history})});
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result.error||'The Spendwise agent could not answer. Please try again.');
      setAgentMessages(messages=>[...messages,{role:'assistant',content:result.reply||'I could not generate a response.'}]);
      setAgentTools(result.toolsUsed||[]);
    }catch(error){setAgentError(error.message||'Something went wrong. Please try again.');}
    finally{setAgentLoading(false);}
  }
  function exportCsv(){const csv=Papa.unparse(data.transactions);const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='spendwise-transactions.csv';a.click();URL.revokeObjectURL(a.href);}
  async function logout(){await fetch('/api/auth/logout',{method:'POST'});setUser(null);setData(initial);}
  const pageTitles={dashboard:"Overview",transactions:"Transactions",import:"Import CSV",groups:"Expense Groups",advances:"Asset Advances",insights:"AI Insights",agent:"AI Assistant",mapping:"Categorize Other",categories:"Categories"};
  const navigate=(screen)=>{setActiveScreen(screen);setNavOpen(false);if(screen==="import")setCsvImport(null);};
  return <div className="app-shell premium-shell">
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <aside className="app-sidebar" aria-label="Primary navigation">
      <div className="sidebar-brand"><span className="sidebar-brand-mark"><Wallet size={21}/></span><span><b>Spendwise</b><small>Personal finance</small></span></div>
      <div className="sidebar-nav-group"><span className="sidebar-nav-label">WORKSPACE</span>
        <button type="button" aria-current={activeScreen==="dashboard"?"page":undefined} className={activeScreen==="dashboard"?"sidebar-link active":"sidebar-link"} onClick={()=>navigate("dashboard")}><Activity size={17}/>Overview</button>
        <button type="button" aria-current={activeScreen==="transactions"?"page":undefined} className={activeScreen==="transactions"?"sidebar-link active":"sidebar-link"} onClick={()=>navigate("transactions")}><ReceiptText size={17}/>Transactions</button>
        <button type="button" aria-current={activeScreen==="groups"?"page":undefined} className={activeScreen==="groups"?"sidebar-link active":"sidebar-link"} onClick={()=>navigate("groups")}><WalletCards size={17}/>Expense Groups<span className="sidebar-count">{expenseGroups.length}</span></button>
        <button type="button" aria-current={activeScreen==="advances"?"page":undefined} className={activeScreen==="advances"?"sidebar-link active":"sidebar-link"} onClick={()=>navigate("advances")}><IndianRupee size={17}/>Asset Advances<span className="sidebar-count">{assetAdvances.length}</span></button>
        <button type="button" aria-current={activeScreen==="import"?"page":undefined} className={activeScreen==="import"?"sidebar-link active":"sidebar-link"} onClick={()=>navigate("import")}><Upload size={17}/>Import CSV</button>
      </div>
      <div className="sidebar-nav-group"><span className="sidebar-nav-label">INTELLIGENCE</span>
        <button type="button" aria-current={activeScreen==="insights"?"page":undefined} className={activeScreen==="insights"?"sidebar-link active":"sidebar-link"} onClick={()=>navigate("insights")}><TrendingUp size={17}/>AI Insights</button>
        <button type="button" aria-current={activeScreen==="agent"?"page":undefined} className={activeScreen==="agent"?"sidebar-link active":"sidebar-link"} onClick={()=>navigate("agent")}><Sparkles size={17}/>AI Assistant</button>
      </div>
      <div className="sidebar-nav-group"><span className="sidebar-nav-label">CATEGORIZATION</span>
        <button type="button" aria-current={activeScreen==="mapping"?"page":undefined} className={activeScreen==="mapping"?"sidebar-link active":"sidebar-link"} onClick={()=>navigate("mapping")}><Tags size={17}/>Categorize Other<span className="sidebar-count">{data.transactions.filter(t=>t.category==="Other").length}</span></button>
        <button type="button" aria-current={activeScreen==="categories"?"page":undefined} className={activeScreen==="categories"?"sidebar-link active":"sidebar-link"} onClick={()=>navigate("categories")}><SlidersHorizontal size={17}/>Manage Categories</button>
      </div>
      <div className="sidebar-spacer"/>
      <div className="sidebar-account">
        <div className="sidebar-sync-indicator">{syncing?<RefreshCw size={14} className="spin"/>:<ShieldCheck size={14}/>}<span>{syncing?"Syncing changes":user?"Private sync connected":"Private data workspace"}</span></div>
        {user?<div className="sidebar-user"><span className="sidebar-avatar">{String(user.login||"U").slice(0,1).toUpperCase()}</span><span><b>{user.login}</b><small>GitHub account</small></span><button type="button" className="sidebar-signout" onClick={logout} aria-label="Sign out"><LogOut size={16}/></button></div>:<a className="sidebar-login" href="/api/auth/login"><LogIn size={16}/>Sign in with GitHub</a>}
      </div>
    </aside>
    <div className="app-main-column">
      <header className="topbar premium-topbar">
        <div className="topbar-page-title"><span className="topbar-context">SPENDWISE WORKSPACE</span><span className="topbar-page-heading">{pageTitles[activeScreen]||"Overview"}</span></div>
        <div className="auth-actions"><span className="sync-state">{syncing?<RefreshCw size={14} className="spin"/>:<ShieldCheck size={14}/>}<span>{syncing?"Syncing":user?"Private sync":"Not signed in"}</span></span><button type="button" className="primary-button topbar-add-button" onClick={()=>{setActiveScreen("transactions");setShowForm(true);}}><Plus size={16}/>Add transaction</button></div>
      </header>
      {error&&<div className="global-notice" role="status">{error}</div>}
      {navOpen&&<div className="mobile-more-menu" aria-label="More navigation options"><button type="button" onClick={()=>navigate("import")}>Import CSV</button><button type="button" onClick={()=>navigate("insights")}>AI Insights</button><button type="button" onClick={()=>navigate("agent")}>AI Assistant</button><button type="button" onClick={()=>navigate("mapping")}>Categorize Other</button><button type="button" onClick={()=>navigate("advances")}>Asset Advances</button><button type="button" onClick={()=>navigate("categories")}>Manage Categories</button></div>}
    <main id="main-content" className={`main ${activeScreen==="import"?"import-mode":activeScreen==="mapping"?"mapping-mode":activeScreen==="transactions"?"transactions-mode":activeScreen==="insights"?"insights-mode":activeScreen==="agent"?"agent-mode":activeScreen==="groups"?"groups-mode":"dashboard-mode"}`}>
      {activeScreen==='dashboard'&&<><div className="welcome dashboard-desktop-welcome"><div><p className="eyebrow">YOUR MONEY OVERVIEW</p><h1>Spending at a glance</h1><p className="muted">Charts and transactions update together using the filters below.</p></div><button className="secondary-button" onClick={refresh}><RefreshCw size={15}/> Refresh</button></div>
      <div className="dashboard-mobile-header"><div><p className="eyebrow">SPENDWISE WORKSPACE</p><h1>Overview</h1></div><button type="button" className="dashboard-mobile-refresh" onClick={refresh} aria-label="Refresh dashboard"><RefreshCw size={22} className={syncing?'spin':''}/></button></div>
      {!user&&<div className="login-banner"><ShieldCheck size={20}/><div><b>Your data stays private</b><p>Sign in with the authorized GitHub account to load and sync your private data repository.</p></div><a href="/api/auth/login">Continue with GitHub →</a></div>}
      <div className="dashboard-mobile-filter-controls">
        <label className="dashboard-period-select"><select aria-label="Dashboard period" value={dashboardPeriod} onChange={event=>{setDashboardPeriod(event.target.value);setDashboardSelectedMonth(null);}}><option value="3">Last 3 months</option><option value="6">Last 6 months</option><option value="8">Last 8 months</option><option value="12">Last 12 months</option><option value="all">All time</option></select><ChevronDown size={16}/></label>
        {expenseGroups.some(group=>group.name===dashboardGroupFilter)&&dashboardGroupFilter!=='all'&&<button type="button" className="dashboard-filter-chip" onClick={()=>setDashboardGroupFilter('all')}>{dashboardGroupFilter}<span>×</span></button>}{month!=='all'&&<button type="button" className="dashboard-filter-chip" onClick={()=>setMonth('all')}>{month}<span>×</span></button>}{categoryFilter!=='all'&&<button type="button" className="dashboard-filter-chip" onClick={()=>setCategoryFilter('all')}>{categoryFilter}<span>×</span></button>}
        {typeFilter!=='all'&&<button type="button" className="dashboard-filter-chip" onClick={()=>setTypeFilter('all')}>{typeFilter==='income'?'Credit':'Debit'}<span>×</span></button>}
        <button type="button" className={showMobileFilters?'dashboard-filter-add is-open':'dashboard-filter-add'} onClick={()=>setShowMobileFilters(value=>!value)}>{showMobileFilters?'− Close':'＋ Filter'}</button>
      </div>
      <div className={showMobileFilters?'dashboard-mobile-filter-panel is-open':'dashboard-mobile-filter-panel'}>{expenseGroups.length>0&&<label className="dashboard-group-filter-field"><span>Group</span><select value={dashboardGroupFilter} onChange={event=>setDashboardGroupFilter(event.target.value)}><option value="all">All groups</option>{expenseGroups.map(group=><option key={group.id} value={group.name}>{group.name}</option>)}</select></label>}<TransactionFilterPanel months={months} categories={categoryOptions} query={query} setQuery={setQuery} month={month} setMonth={setMonth} categoryFilter={categoryFilter} setCategoryFilter={setCategoryFilter} typeFilter={typeFilter} setTypeFilter={setTypeFilter} dateFrom={dateFrom} setDateFrom={setDateFrom} dateTo={dateTo} setDateTo={setDateTo} minAmount={minAmount} setMinAmount={setMinAmount} maxAmount={maxAmount} setMaxAmount={setMaxAmount} onClear={clearTransactionFilters} resultCount={filtered.length} defaultOpen={true}/></div>
      <div className="dashboard-desktop-filter"><TransactionFilterPanel months={months} categories={categoryOptions} query={query} setQuery={setQuery} month={month} setMonth={setMonth} categoryFilter={categoryFilter} setCategoryFilter={setCategoryFilter} typeFilter={typeFilter} setTypeFilter={setTypeFilter} dateFrom={dateFrom} setDateFrom={setDateFrom} dateTo={dateTo} setDateTo={setDateTo} minAmount={minAmount} setMinAmount={setMinAmount} maxAmount={maxAmount} setMaxAmount={setMaxAmount} onClear={clearTransactionFilters} resultCount={filtered.length} defaultOpen={false}/></div>
      <div className="dashboard-mobile-content">
        <section className="dashboard-mobile-summary">
          <span className="dashboard-card-kicker">Spent · {dashboardRangeLabel}</span>
          <strong>{money(dashboardSpent)}</strong>
          <p>{dashboardPeriodFiltered.length} transactions · about {money(dashboardAverage)} a month</p>
          <div className="dashboard-summary-divider"/>
          <div className="dashboard-summary-bottom"><div><span>Received</span><b className="dashboard-received">{money(dashboardReceived)}</b></div><div><span>Net</span><b className={dashboardReceived-dashboardSpent>=0?'dashboard-net-positive':'dashboard-net-negative'}>{dashboardReceived-dashboardSpent<0?'−':'+'}{money(Math.abs(dashboardReceived-dashboardSpent))}</b></div></div>
        </section>
        <section className="dashboard-mobile-card dashboard-monthly-card">
          <div className="dashboard-mobile-card-heading"><h2>Monthly spending</h2></div>
          <div className="dashboard-chart-legend">{dashboardMonthlyStacks.series.map(item=><span key={item.key}><i style={{background:item.color}}/>{item.name}</span>)}</div>
          {dashboardMonthlyStacks.rows.some(row=>row.total>0)?<ResponsiveContainer width="100%" height={285}><BarChart data={dashboardMonthlyStacks.rows} margin={{top:22,right:2,left:-12,bottom:0}} onClick={state=>{const payload=state?.activePayload?.[0]?.payload;if(payload)setDashboardSelectedMonth(payload.monthKey);}}><CartesianGrid vertical={false} stroke="#dfe7ef" strokeDasharray="3 4"/><XAxis dataKey="month" axisLine={false} tickLine={false} tick={{fill:'#26364b',fontSize:12,fontWeight:600}}/><YAxis axisLine={false} tickLine={false} tick={{fill:'#71839a',fontSize:11}} tickFormatter={value=>value>=1000?'₹'+Math.round(value/1000)+'K': '₹'+value}/><Tooltip formatter={(value,name)=>[money(value),name==='__other'?'Other':name]} labelFormatter={label=>label}/>{dashboardMonthlyStacks.series.map((item,index)=><Bar key={item.key} dataKey={item.key} name={item.name} stackId="monthly" fill={item.color} radius={index===dashboardMonthlyStacks.series.length-1?[5,5,0,0]:[0,0,0,0]} isAnimationActive animationDuration={450}>{index===dashboardMonthlyStacks.series.length-1&&<LabelList dataKey="total" position="top" formatter={value=>value>=1000?'₹'+(value/1000).toFixed(1)+'K':'₹'+Math.round(value)} style={{fill:'#243247',fontSize:11,fontWeight:700}}/>}</Bar>)}</BarChart></ResponsiveContainer>:<div className="dashboard-mobile-empty">Add transactions to see monthly spending.</div>}
          <div className="dashboard-month-insight">{dashboardSelectedMonth?(()=>{const row=dashboardMonthlyStacks.rows.find(item=>item.monthKey===dashboardSelectedMonth);return row?<><b>{row.month}</b> spending: <strong>{money(row.total)}</strong>. {dashboardMonthlyStacks.series.filter(item=>row[item.key]>0).map(item=>item.name+' '+money(row[item.key])).join(' · ')}</>:null;})():dashboardMonthlyStacks.highest?<><b>{dashboardMonthlyStacks.highest.month}</b> was your highest month. Tap a month to see its breakdown.</>:'Your monthly spending insight will appear here.'}</div>
        </section>
        <section className="dashboard-mobile-card dashboard-subcategory-card">
          <div className="dashboard-mobile-card-heading"><h2>By subcategory</h2><span>{dashboardRangeLabel}</span></div>
          {dashboardSubcategoryData.length?dashboardSubcategoryData.map((item,index)=><div className="dashboard-subcategory-row" key={item.name}><span className={'dashboard-subcategory-icon icon-tone-'+(index%3)}>{/saloon|salon|hair/i.test(item.name)?<Scissors size={20}/>:/cricket|badminton|sport/i.test(item.name)?<Trophy size={20}/>:<Tags size={20}/>}</span><div className="dashboard-subcategory-detail"><div><b>{item.name}</b><span><strong>{money(item.value)}</strong> · {Math.round(item.percent)}%</span></div><div className="dashboard-subcategory-track"><i style={{width:`${Math.max(2,item.percent)}%`,background:['#315f86','#e47a35','#8bc7e8'][index%3]}}/></div></div></div>):<div className="dashboard-mobile-empty">Subcategory spending will appear when transactions have categories.</div>}
        </section>
        <section className="dashboard-mobile-card dashboard-recent-card">
          <div className="dashboard-mobile-card-heading"><h2>Recent transactions</h2><button type="button" onClick={()=>navigate('transactions')}>See all {dashboardPeriodFiltered.length}</button></div>
          <div className="dashboard-recent-legend"><span><i className="debit"/>Debit</span><span><i className="credit"/>Credit</span><span><i className="refund"/>Refund</span></div>
          {dashboardRecentGroups.length?dashboardRecentGroups.map(group=><section className="dashboard-recent-month" key={group.label}><header><b>{group.label.toUpperCase()}</b><strong>{money(group.total)}</strong></header>{group.rows.map((transaction,index)=>{const isIncome=transaction.type==='income';const isRefund=String(transaction.type||'').toLowerCase()==='refund'||/refund/i.test(transaction.description||'');const tone=index%3;const transactionGroupName=expenseGroups.find(group=>(group.transactionIds||[]).includes(transaction.id))?.name;return <article className="dashboard-recent-row" key={transaction.id}><span className={'dashboard-recent-icon icon-tone-'+tone}>{/saloon|salon|hair/i.test(transaction.subcategory||transaction.category||'')?<Scissors size={19}/>:/cricket|badminton|sport/i.test(transaction.subcategory||transaction.category||'')?<Trophy size={19}/>:<Tags size={19}/>}</span><div className="dashboard-recent-copy"><b>{transaction.description||transaction.payee||'Transaction'}</b><span>{transaction.subcategory||transaction.category||'Other'}{transactionGroupName?' · '+transactionGroupName:''}</span></div><div className="dashboard-recent-amount"><strong className={isIncome?'credit-text':'debit-text'}>{isIncome?'+':'−'}{money(transaction.amount)}</strong><small>{isRefund?'Refund':isIncome?'Credit':'Debit'}</small></div><div className="dashboard-recent-menu"><button type="button" aria-label={'Actions for '+(transaction.description||'transaction')} aria-expanded={dashboardOpenMenuId===transaction.id} onClick={()=>setDashboardOpenMenuId(id=>id===transaction.id?null:transaction.id)}>⋮</button>{dashboardOpenMenuId===transaction.id&&<><button type="button" className="dashboard-menu-dismiss" aria-label="Close actions" onClick={()=>setDashboardOpenMenuId(null)}/><div className="dashboard-recent-action-menu"><button type="button" onClick={()=>{setDashboardOpenMenuId(null);openEditTransaction(transaction);}}><Pencil size={14}/> Edit</button><button type="button" onClick={()=>{setDashboardOpenMenuId(null);setDeleteTarget(transaction);}}><Trash2 size={14}/> Delete</button></div></>}</div></article>;})}</section>):<div className="dashboard-mobile-empty">No recent transactions match these filters.</div>}
        </section>
      </div>
      <CollapsibleSection title="Financial summary" subtitle="Income, expenses and transaction volume" className="dashboard-section"><section className="financial-kpis" aria-label="Financial summary">
        <article className="kpi-card kpi-expense"><div className="kpi-top"><span>Total expenses</span><span className="kpi-icon"><ArrowDownRight size={18}/></span></div><strong>{money(total)}</strong><small><span className="kpi-dot expense-dot"></span>{expenses.length} debit transactions</small></article>
        <article className="kpi-card kpi-income"><div className="kpi-top"><span>Total income</span><span className="kpi-icon"><ArrowUpRight size={18}/></span></div><strong>{money(income)}</strong><small><span className="kpi-dot income-dot"></span>{incomeTransactions.length} credit transactions</small></article>
        <article className={`kpi-card ${income-total>=0?'kpi-positive':'kpi-negative'}`}><div className="kpi-top"><span>Net cash flow</span><span className="kpi-icon"><Activity size={18}/></span></div><strong>{money(income-total)}</strong><small>{income-total>=0?'Income exceeds expenses':'Expenses exceed income'}</small></article>
        <article className="kpi-card kpi-volume"><div className="kpi-top"><span>Transactions</span><span className="kpi-icon"><ReceiptText size={18}/></span></div><strong>{filtered.length.toLocaleString('en-IN')}</strong><small>Across selected filters</small></article>
      </section></CollapsibleSection>
      <CollapsibleSection title="Spending analysis" subtitle="Explore monthly trends and category distribution" className="dashboard-section"><section className="charts-grid">
        <article className="panel"><div className="panel-heading"><div><h2>Expense trend</h2><p>Monthly spending over time</p></div><span className="chart-label">Last 8 months</span></div>
          {trend.length?<ResponsiveContainer width="100%" height={245}><AreaChart role="img" aria-label={`Monthly expense trend: ${trend.map(x=>`${x.name} ${money(x.amount)}`).join(", ")}`} data={trend} margin={{top:10,right:8,left:0,bottom:0}}><defs><linearGradient id="fillSpend" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#7666e8" stopOpacity={.25}/><stop offset="100%" stopColor="#7666e8" stopOpacity={0}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#ececf2"/><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill:'#9292a1',fontSize:12}}/><YAxis axisLine={false} tickLine={false} tick={{fill:'#9292a1',fontSize:11}} tickFormatter={v=>v>=1000?(v/1000)+'k':v}/><Tooltip formatter={v=>money(v)}/><Area type="monotone" dataKey="amount" stroke="#7666e8" strokeWidth={2.5} fill="url(#fillSpend)"/></AreaChart></ResponsiveContainer>:<div className="empty-chart">Add transactions to see your spending trend.</div>}
        </article>
        <article className="panel"><div className="panel-heading"><div><h2>{categoryChartTitle}</h2><p>{categoryChartDescription}</p></div></div>
          {categoryData.length?<><div className="donut-wrap"><ResponsiveContainer width="58%" height={220}><PieChart role="img" aria-label={`Expense distribution ${categoryChartTitle.toLowerCase()}: ${categoryData.slice(0,6).map(x=>`${x.name} ${money(x.value)}`).join(", ")}`}><Pie data={categoryData} dataKey="value" nameKey="name" innerRadius={57} outerRadius={88} paddingAngle={3}>{categoryData.map((x,i)=><Cell key={x.name} fill={COLORS[i%COLORS.length]}/>)}</Pie><Tooltip formatter={v=>money(v)}/></PieChart></ResponsiveContainer><div className="legend">{categoryData.slice(0,6).map((x,i)=><div key={x.name}><i style={{background:COLORS[i%COLORS.length]}}/><span>{x.name}</span><b>{money(x.value)}</b></div>)}</div></div><div className="category-share-list">{categoryData.slice(0,5).map((x,i)=><div className="category-share-row" key={x.name}><div className="category-share-meta"><span><i style={{background:COLORS[i%COLORS.length]}}/>{x.name}</span><b>{money(x.value)}</b></div><div className="category-share-track"><span style={{width:`${Math.max(2,(x.value/categoryData[0].value)*100)}%`,background:COLORS[i%COLORS.length]}}/></div><small>{Math.round((x.value/total)*100)}% of expenses</small></div>)}</div></>:<div className="empty-chart">Category breakdown appears after you add data.</div>}
        </article>
      </section></CollapsibleSection>
      <CollapsibleSection title="Transaction data" subtitle="Recent activity · reusable data view" className="dashboard-section"><TransactionDataSection rows={dashboardRows} columns={transactionColumns} view={transactionView} onViewChange={next=>{setTransactionView(next);try{localStorage.setItem('spendwise.transactionView',next==='classic'?'classic':'redesigned');}catch{}}} onEdit={openEditTransaction} onDelete={setDeleteTarget} compact title="Recent transactions" subtitle={`Latest 10 matching records · ${filtered.length} transactions match your filters`}/></CollapsibleSection>
      </>}
      {(activeScreen==='transactions'||activeScreen==='import')&&<section className={`${activeScreen==='import'?'panel transactions-panel':'transactions-page-shell'} ${activeScreen==='transactions'?'transactions-page-panel transaction-view-'+transactionView:''}`}>{activeScreen==='import'&&<div className="panel-heading transaction-heading"><div><h2>Import transactions</h2><p>Upload a CSV, map its columns, and review categories before importing.</p></div><div className="action-row"><label className="secondary-button upload-button"><Upload size={15}/> {activeScreen==='import'?'Choose CSV file':'Import PhonePe CSV'}<input type="file" accept=".csv,text/csv" onChange={e=>importCsv(e.target.files?.[0])}/></label>{activeScreen==='transactions'&&<button className="primary-button" onClick={()=>setShowForm(!showForm)}><Plus size={16}/> Add expense</button>}</div></div>}
        {activeScreen==='import'&&!csvImport&&<div className="import-guide panel"><div className="import-guide-copy"><span className="eyebrow">A SIMPLE 3-STEP PROCESS</span><h3>Bring your PhonePe history into Spendwise</h3><p>Your original CSV is processed in this browser. Review the columns, categories and duplicates before anything is saved.</p></div><ol className="import-guide-steps"><li><span>1</span><div><b>Choose your CSV</b><small>Upload the transaction export from PhonePe.</small></div></li><li><span>2</span><div><b>Review the mapping</b><small>Match date, amount, payee and transaction type.</small></div></li><li><span>3</span><div><b>Check and import</b><small>Review duplicates and categories, then confirm.</small></div></li></ol><div className="import-guide-note"><ShieldCheck size={15}/> Nothing is imported until you confirm the preview.</div></div>}
        {csvImport&&<div className="csv-mapper"><div className="csv-mapper-head"><div><h3>Map CSV columns and payee categories</h3><p>{csvImport.fileName} · {csvImport.rows.length} rows · {csvImport.payees.length} payees</p></div><button type="button" className="icon-button" onClick={()=>setCsvImport(null)}>✕</button></div>
          <p className="mapper-help">Match the CSV headers to Spendwise fields, then assign a category to each payee. Your payee rules are saved privately and reused on future imports.</p>
          <div className="mapper-grid">{[['date','Transaction date'],['amount','Amount'],['type','Transaction type'],['description','Description'],['payee','Paid to / Payee'],['reference','Reference / UTR'],['status','Status']].map(([k,label])=><label className="mapper-field" key={k}><span>{label}{['date','amount','type'].includes(k)?' *':''}</span><select value={csvImport.mapping[k]||''} onChange={e=>updateCsvMapping(k,e.target.value)}><option value="">— Not mapped —</option>{csvImport.headers.map(h=><option key={h}>{h}</option>)}</select></label>)}</div>
          <div className="payee-category-map"><h4>Payee → Category</h4><p>Example: map “Paid to Rahul” to Family. The mapping will be remembered next time.</p><div className="payee-category-list">{csvImport.payees.map(p=><label className="payee-category-row" key={p}><span title={p}>{p}</span><div className="other-category-selects"><select value={csvImport.payeeCategories[p]||'Other'} onChange={e=>updatePayeeCategory(p,e.target.value)}>{categoryOptions.map(c=><option key={c}>{c}</option>)}</select>{csvImport.payeeCategories[p]&&csvImport.payeeCategories[p]!=='Other'&&<select value={csvImport.payeeSubcategories?.[p]||''} onChange={e=>updatePayeeSubcategory(p,e.target.value)}><option value="">No subcategory</option>{subcategoryOptions(csvImport.payeeCategories[p]).map(sub=><option key={sub}>{sub}</option>)}</select>}</div></label>)}</div></div>
          <div className="mapper-preview"><div className="panel-heading"><div><b>CSV data preview</b><p>{csvImport.rows.length.toLocaleString('en-IN')} source rows detected. All source columns will be available in the detailed review below.</p></div></div></div>
          {csvImport.preview&&<div className="mapper-preview duplicate-review"><div className="panel-heading"><div><b>Detailed import review</b><p>{csvImport.preview.length.toLocaleString('en-IN')} transactions · {csvImport.preview.filter(t=>!t.duplicate).length} new · {csvImport.preview.filter(t=>t.duplicate).length} duplicates · {csvImport.preview.filter(t=>t.included).length} selected</p><small>Every CSV column is shown. Categories and inclusion can be changed row by row before saving.</small></div><button type="button" className="secondary-button" onClick={()=>setCsvImport(c=>({...c,preview:null}))}>Recheck</button></div><div className="table-scroll"><table><thead><tr><th>Include</th>{csvImport.headers.map(h=><th key={h}>{h}</th>)}<th>Mapped Category</th><th>Status</th></tr></thead><tbody>{csvImport.preview.map(t=><tr key={t.id} style={{background:t.duplicate?'#fff8ed':undefined}}><td><input aria-label={'Include transaction '+(t.rowIndex+1)} type="checkbox" checked={t.included} onChange={e=>setCsvImport(c=>({...c,preview:c.preview.map(x=>x.id===t.id?{...x,included:e.target.checked}:x)}))}/></td>{csvImport.headers.map(h=><td key={h}>{String(t.rawRow?.[h]??'')}</td>)}<td><select aria-label={'Mapped category for '+t.description} value={t.category||'Other'} onChange={e=>setCsvImport(c=>({...c,preview:c.preview.map(x=>x.id===t.id?{...x,category:e.target.value,subcategory:''}:x)}))}>{categoryOptions.map(category=><option key={category} value={category}>{category}</option>)}</select></td><td><span className={t.duplicate?'duplicate-status':'new-status'}>{t.duplicate?'Duplicate':'New'}</span></td></tr>)}</tbody></table></div><div className="mapper-actions"><button type="button" className="secondary-button" onClick={()=>setCsvImport(c=>({...c,preview:c.preview.map(t=>({...t,included:!t.duplicate}))}))}>Select new only</button><button type="button" className="secondary-button" onClick={()=>setCsvImport(c=>({...c,preview:c.preview.map(t=>({...t,included:true}))}))}>Include all</button><button type="button" className="secondary-button" onClick={()=>setCsvImport(c=>({...c,preview:c.preview.map(t=>({...t,included:false}))}))}>Exclude all</button></div></div>}
          <div className="mapper-actions"><button type="button" className="secondary-button" onClick={()=>setCsvImport(null)}>Cancel</button><button type="button" className="primary-button" onClick={confirmCsvImport}>{csvImport.preview?`Import ${csvImport.preview.filter(t=>t.included).length} selected`:'Check duplicates'}</button></div></div>}

      {activeScreen==='transactions'&&showForm&&<form className="entry-form" onSubmit={addTransaction}><input type="date" aria-label="Transaction date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/><input aria-label="Transaction description" placeholder="Description" required value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/><input aria-label="Payee or merchant" placeholder="Payee / merchant" value={form.payee} onChange={e=>setForm({...form,payee:e.target.value})}/><select value={form.category} onChange={e=>setForm({...form,category:e.target.value,subcategory:''})}>{categoryOptions.map(c=><option key={c}>{c}</option>)}</select><select value={form.subcategory} onChange={e=>setForm({...form,subcategory:e.target.value})}><option value=''>No subcategory</option>{subcategoryOptions(form.category).map(c=><option key={c}>{c}</option>)}</select><input aria-label="Transaction amount in rupees" type="number" min="0.01" step="0.01" placeholder="Amount ₹" required value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})}/><select value={form.type} onChange={e=>setForm({...form,type:e.target.value})}><option value="expense">Expense</option><option value="income">Income</option></select><button className="primary-button" type="submit">Save transaction</button></form>}
        {activeScreen==='transactions'&&<>
        <TransactionFilterPanel months={months} categories={categoryOptions} query={query} setQuery={setQuery} month={month} setMonth={setMonth} categoryFilter={categoryFilter} setCategoryFilter={setCategoryFilter} typeFilter={typeFilter} setTypeFilter={setTypeFilter} dateFrom={dateFrom} setDateFrom={setDateFrom} dateTo={dateTo} setDateTo={setDateTo} minAmount={minAmount} setMinAmount={setMinAmount} maxAmount={maxAmount} setMaxAmount={setMaxAmount} onClear={clearTransactionFilters} resultCount={filtered.length} defaultOpen={true}/>
{filtered.length>0?<>
        <CollapsibleSection title="Transaction data" subtitle={`Showing ${transactionPageRows.length} transactions on this page`} className="transaction-collapsible-data" actions={(transactionPageRows||[]).length>0&&<div className="transaction-view-switch" role="group" aria-label="Transaction layout"><span>View</span><button type="button" className={transactionView==='redesigned'?'active':''} aria-pressed={transactionView==='redesigned'} onClick={()=>{setTransactionView('redesigned');setOpenTransactionMenuId(null);try{localStorage.setItem('spendwise.transactionView','redesigned');}catch{}}}><ReceiptText size={15}/> Redesigned</button><button type="button" className={transactionView==='classic'?'active':''} aria-pressed={transactionView==='classic'} onClick={()=>{setTransactionView('classic');setOpenTransactionMenuId(null);try{localStorage.setItem('spendwise.transactionView','classic');}catch{}}}><SlidersHorizontal size={15}/> Classic table</button></div>}><div className="minimal-table-toolbar"><div className="minimal-table-actions">{selectedTransactionIds.length>0&&<button type="button" className="secondary-button" onClick={openGroupDialog}><Tags size={15}/> Group selected ({selectedTransactionIds.length})</button>}{transactionView==='classic'&&<div className="column-picker-wrap"><button type="button" className="minimal-utility-button column-picker-trigger" onClick={()=>setShowColumnPicker(v=>!v)}><SlidersHorizontal size={16}/> Columns <ChevronDown size={14}/></button>{showColumnPicker&&<><button type="button" className="column-picker-backdrop" aria-label="Close column options" onClick={()=>setShowColumnPicker(false)}></button><div className="column-picker-menu"><div className="column-picker-head"><b>Show / hide columns</b><button type="button" onClick={()=>setShowColumnPicker(false)} aria-label="Close">×</button></div><div className="column-picker-actions"><button type="button" onClick={()=>setAllTransactionColumnsVisible(true)}>Show all</button><button type="button" onClick={()=>setAllTransactionColumnsVisible(false)}>Hide all</button></div>{transactionColumnOptions.filter(col=>col.key!=='actions').map(col=><label className="column-picker-option" key={col.key}><input type="checkbox" checked={columnVisibility[col.key]??true} onChange={e=>setTransactionColumnVisible(col.key,e.target.checked)}/><span>{col.label}</span></label>)}<p>Choose which columns appear in the grid.</p></div></>}</div>}</div></div>
        <TransactionDataSection rows={transactionPageRows} columns={transactionPageColumns} view={transactionView} onViewChange={next=>{setTransactionView(next);setOpenTransactionMenuId(null);setShowColumnPicker(false);try{localStorage.setItem('spendwise.transactionView',next==='classic'?'classic':'redesigned');}catch{}}} selectedIds={selectedTransactionIds} onToggleSelection={toggleTransactionSelection} onEdit={openEditTransaction} onDelete={setDeleteTarget} onGridReady={params=>{setTransactionGridApi(params.api);applyTransactionColumnPreferences(params.api);updateGridAggregate(params.api);}} onGridFilterChanged={params=>updateGridAggregate(params.api)} hideHeading selectionEnabled/>
        <div className="minimal-transactions-footer"><span>Showing {filtered.length?((transactionPage-1)*transactionPageSize+1):0}–{Math.min(transactionPage*transactionPageSize,filtered.length)} of {filtered.length} transactions</span><div className="minimal-summary-values"><span>Total income <b className="summary-income">{money(transactionSummary.income)}</b></span><span>Total expenses <b className="summary-expense">{money(transactionSummary.expenses)}</b></span><span>Net <b className={transactionSummary.net>=0?'summary-net-positive':'summary-net-negative'}>{transactionSummary.net>=0?'+':''}{money(transactionSummary.net)}</b></span></div><div className="minimal-pagination"><button type="button" aria-label="Previous page" disabled={transactionPage<=1} onClick={()=>setTransactionPage(p=>Math.max(1,p-1))}>‹</button><b>{transactionPage} / {transactionPageCount}</b><button type="button" aria-label="Next page" disabled={transactionPage>=transactionPageCount} onClick={()=>setTransactionPage(p=>Math.min(transactionPageCount,p+1))}>›</button></div></div></CollapsibleSection>
</>:<section className="transaction-empty-state" role="status">
  <div className="transaction-empty-icon"><ReceiptText size={30}/></div>
  <span className="eyebrow">{data.transactions.length?'NO MATCHING ACTIVITY':'YOUR TRANSACTION SPACE'}</span>
  <h3>{data.transactions.length?'No transactions found':'No transactions yet'}</h3>
  <p>{data.transactions.length?'Try changing or clearing your filters to see more activity.':'Your transactions will appear here once you add them or import your PhonePe history.'}</p>
  <div className="transaction-empty-actions">
    {data.transactions.length>0?<button type="button" className="secondary-button" onClick={clearTransactionFilters}><RefreshCw size={15}/> Clear filters</button>:<><button type="button" className="primary-button" onClick={()=>setShowForm(true)}><Plus size={16}/> Add transaction</button><button type="button" className="secondary-button" onClick={()=>navigate('import')}><Upload size={15}/> Import CSV</button></>}
  </div>
</section>}
      </>}
      </section>}
      {activeScreen==='insights'&&<><div className="welcome"><div><p className="eyebrow">SPENDWISE INTELLIGENCE</p><h1>AI spending insights</h1><p className="muted">Ask questions and explore practical insights from your selected financial data.</p></div><button className="secondary-button" onClick={refresh}><RefreshCw size={15}/> Refresh data</button></div>
      {error&&<div className="notice">{error}</div>}
      <section className="ai-insights-panel panel">
      <div className="ai-insights-heading"><div className="ai-sparkle-icon"><Sparkles size={19}/></div><div><span className="ai-kicker">SPENDWISE INTELLIGENCE</span><h2>Ask your money a question</h2><p>Get practical insights from your spending patterns.</p></div></div>
      <div className="ai-insights-input"><textarea aria-label="Question for AI spending insights" value={insightQuestion} onChange={e=>setInsightQuestion(e.target.value)} placeholder="e.g. Where am I spending more than usual? How can I save ₹5,000 next month?" rows={2} maxLength={500}/><button className="primary-button" onClick={()=>generateInsights()} disabled={insightLoading||!filtered.length}><Sparkles size={16}/>{insightLoading?'Analysing…':'Generate insights'}</button></div>
      <div className="ai-suggested-questions"><button type="button" onClick={()=>{setInsightQuestion('Which categories should I focus on to reduce my expenses?');setInsightResult('');}}>Where can I save?</button><button type="button" onClick={()=>{setInsightQuestion('What changed in my spending month over month?');setInsightResult('');}}>Spending trends</button><button type="button" onClick={()=>{setInsightQuestion('What unusual patterns or potential overspending do you see?');setInsightResult('');}}>Spot unusual spending</button></div>
      {insightLoading&&<div className="ai-loading"><span className="ai-spinner"></span>Reviewing your spending summary…</div>}
      {insightError&&<div className="ai-error" role="alert">{insightError}</div>}
      {insightResult&&<div className="ai-result"><div className="ai-result-title"><Sparkles size={15}/> Your spending insights</div><div className="ai-result-content">{insightResult}</div><small>AI-generated observations based on the selected report. Verify figures before making financial decisions.</small></div>}
      <div className="ai-privacy-note"><ShieldCheck size={14}/> Only totals, monthly aggregates and category summaries are sent for analysis. Transaction descriptions and payee names are not shared.</div>
      </section>
      </>}

      {activeScreen==='agent'&&<section className="agent-page">
        <div className="welcome"><div><p className="eyebrow">SPENDWISE INTELLIGENCE</p><h1>Your AI finance assistant</h1><p className="muted">Ask questions about your actual transactions, spending patterns and expense groups.</p></div><button className="secondary-button" onClick={()=>{setAgentMessages([]);setAgentError('');setAgentTools([]);}}>New conversation</button></div>
        {!user&&<div className="login-banner"><ShieldCheck size={20}/><div><b>Sign in to use your finance agent</b><p>Your agent reads your private Spendwise data only after you authenticate.</p></div><a href="/api/auth/login">Continue with GitHub →</a></div>}
        <section className="panel agent-chat-panel">
          <div className="agent-chat-heading"><div className="ai-sparkle-icon"><Sparkles size={19}/></div><div><span className="ai-kicker">READ-ONLY AGENT · MILESTONE 1</span><h2>How can I help with your money?</h2><p>I can search transactions, calculate spending, compare months and inspect expense groups.</p></div></div>
          {!agentMessages.length&&<div className="agent-starters">
            <button type="button" onClick={()=>sendAgentMessage('Summarise my spending and cash flow.')}>Summarise my spending</button>
            <button type="button" onClick={()=>sendAgentMessage('Which categories cost me the most?')}>Where does my money go?</button>
            <button type="button" onClick={()=>sendAgentMessage('Show my latest monthly spending trend.')}>Show monthly trends</button>
            <button type="button" onClick={()=>sendAgentMessage('List my expense groups and explain reimbursements.')}>Review expense groups</button>
          </div>}
          <div className="agent-conversation" aria-live="polite">
            {agentMessages.map((message,index)=><article className={message.role==='user'?'agent-message agent-message-user':'agent-message agent-message-assistant'} key={index}><span>{message.role==='user'?'You':'Spendwise Agent'}</span><p>{message.content}</p></article>)}
            {agentLoading&&<article className="agent-message agent-message-assistant"><span>Spendwise Agent</span><p className="agent-thinking"><span className="ai-spinner"></span> Thinking, checking your data and using tools…</p></article>}
          </div>
          {agentError&&<div className="ai-error" role="alert">{agentError}</div>}
          {!!agentTools.length&&<div className="agent-tool-trace"><b><ShieldCheck size={14}/> Tools used</b>{agentTools.map(tool=><span key={tool}>{tool.replaceAll('_',' ')}</span>)}</div>}
          <form className="agent-composer" onSubmit={e=>{e.preventDefault();sendAgentMessage();}}>
            <textarea aria-label="Message to Spendwise AI assistant" value={agentInput} onChange={e=>setAgentInput(e.target.value)} placeholder="Ask Spendwise about your transactions…" rows={2} maxLength={1500} disabled={!user||agentLoading}/>
            <button className="primary-button" type="submit" disabled={!user||agentLoading||!agentInput.trim()}><Sparkles size={16}/>{agentLoading?'Working…':'Ask agent'}</button>
          </form>
          <div className="ai-privacy-note"><ShieldCheck size={14}/> Your data is loaded server-side from your private repository. Only the tool results needed to answer your question are sent to OpenAI. This first milestone is read-only; the agent cannot change transactions or budgets.</div>
        </section>
      </section>}
      {activeScreen==='advances'&&<section className="asset-advances-page">
        <div className="welcome"><div><p className="eyebrow">ASSET & CAPITAL TRACKING</p><h1>Asset Advances</h1><p className="muted">Track deposits and staged payments for land or other assets without treating them as everyday spending.</p></div><button className="primary-button" onClick={openAdvanceForm}><Plus size={16}/>New advance</button></div>
        <div className="advance-overview-grid">
          <article><small>Total advanced</small><b>{money(assetAdvances.reduce((n,a)=>n+advanceTotals(a).paid,0))}</b></article>
          <article><small>Refunds received</small><b>{money(assetAdvances.reduce((n,a)=>n+advanceTotals(a).refunded,0))}</b></article>
          <article><small>Total remaining to pay</small><b>{money(assetAdvances.reduce((n,a)=>n+(advanceTotals(a).remaining??0),0))}</b></article>
          <article><small>Tracked deals</small><b>{assetAdvances.length}</b></article>
        </div>
        {showAdvanceForm&&<section className="panel advance-form-panel"><div className="panel-heading"><div><h2>Create asset advance</h2><p>Link existing transactions. You can add more payments or refunds later.</p></div><button className="secondary-button" type="button" onClick={()=>setShowAdvanceForm(false)}>Cancel</button></div>
          <form className="advance-form" onSubmit={saveAssetAdvance}>
            <label>Advance / asset name<input required maxLength="100" placeholder="e.g. Land purchase — Muzaffarpur" value={advanceForm.name} onChange={e=>setAdvanceForm(v=>({...v,name:e.target.value}))}/></label>
            <label>Asset type<select value={advanceForm.assetType} onChange={e=>setAdvanceForm(v=>({...v,assetType:e.target.value}))}>{['Land','Property','Vehicle','Equipment','Other asset'].map(x=><option key={x}>{x}</option>)}</select></label>
            <label>Location / description<input maxLength="160" placeholder="Village, plot or property details" value={advanceForm.location} onChange={e=>setAdvanceForm(v=>({...v,location:e.target.value}))}/></label>
            <label>Seller / recipient<input maxLength="120" placeholder="Seller or broker name" value={advanceForm.seller} onChange={e=>setAdvanceForm(v=>({...v,seller:e.target.value}))}/></label>
            <label>Expected asset value (₹)<input type="number" min="0" step="0.01" value={advanceForm.expectedValue} onChange={e=>setAdvanceForm(v=>({...v,expectedValue:e.target.value}))} placeholder="Optional"/></label>
            <label>Expected settlement date<input type="date" value={advanceForm.expectedDate} onChange={e=>setAdvanceForm(v=>({...v,expectedDate:e.target.value}))}/></label>
            <label className="advance-form-wide">Notes<textarea rows="2" value={advanceForm.notes} onChange={e=>setAdvanceForm(v=>({...v,notes:e.target.value}))} placeholder="Agreement, next instalment, registration details…"/></label>
            <div className="advance-transaction-picker advance-form-wide"><div className="panel-heading"><div><h3>Link existing transactions</h3><p>Select one or more payments already recorded in Spendwise.</p></div><b>{advanceTransactionIds.length} selected</b></div>
              <input type="search" placeholder="Search description, payee or category…" value={advanceSearch} onChange={e=>setAdvanceSearch(e.target.value)}/>
              <div className="advance-transaction-list">{data.transactions.filter(t=>!assetAdvances.some(a=>(a.transactionIds||[]).includes(t.id))).filter(t=>`${t.description||''} ${t.payee||''} ${t.category||''}`.toLowerCase().includes(advanceSearch.toLowerCase())).slice(0,100).map(t=><label className="advance-transaction-option" key={t.id}><input type="checkbox" checked={advanceTransactionIds.includes(t.id)} onChange={e=>setAdvanceTransactionIds(ids=>e.target.checked?[...ids,t.id]:ids.filter(id=>id!==t.id))}/><span><b>{t.description||t.payee||'Transaction'}</b><small>{t.date} · {t.type==='income'?'Refund / money received':'Payment'} · {t.category||'Other'}</small></span><strong>{money(t.amount)}</strong></label>)}</div>
            </div>
            <div className="advance-form-actions advance-form-wide"><button type="submit" className="primary-button" disabled={!advanceTransactionIds.length}>Create advance and link {advanceTransactionIds.length} transactions</button></div>
          </form>
        </section>}
        {selectedAdvanceId&&assetAdvances.some(a=>a.id===selectedAdvanceId)?(()=>{const advance=assetAdvances.find(a=>a.id===selectedAdvanceId);const totals=advanceTotals(advance);const linked=new Set(assetAdvances.flatMap(a=>a.transactionIds||[]));const available=data.transactions.filter(t=>!linked.has(t.id)).filter(t=>`${t.description||''} ${t.payee||''} ${t.category||''}`.toLowerCase().includes(advanceSearch.toLowerCase()));return <section className="panel advance-detail-panel"><button className="group-back-button" onClick={()=>{setSelectedAdvanceId(null);setAdvanceTransactionIds([]);setAdvanceSearch('');}}>← All advances</button><div className="advance-detail-heading"><div><span className="group-category-label">{advance.assetType||'Asset'} advance</span><h2>{advance.name}</h2><p>{[advance.location,advance.seller&&`Seller: ${advance.seller}`].filter(Boolean).join(' · ')||'Asset advance details'}</p></div><select aria-label="Advance status" value={advance.status||'In progress'} onChange={e=>updateAssetAdvance(advance.id,{status:e.target.value})}>{['Pending','In progress','Completed','Refunded','Disputed'].map(x=><option key={x}>{x}</option>)}</select></div><div className="advance-overview-grid"><article><small>Total paid</small><b>{money(totals.paid)}</b></article><article><small>Refunds received</small><b>{money(totals.refunded)}</b></article><article><small>Remaining amount to pay</small><b>{totals.remaining===null?'—':money(totals.remaining)}</b></article><article><small>Expected asset value</small><b>{advance.expectedValue?money(advance.expectedValue):'—'}</b></article></div><div className="advance-progress"><div><span>Purchase payment progress</span><b>{totals.remaining===null?'Add asset value':`${Math.round(Math.min(100,Math.max(0,(totals.netPaid/totals.expectedValue)*100)))}% paid`}</b></div><div className="advance-progress-track"><span style={{width:`${totals.expectedValue>0?Math.min(100,Math.max(0,(totals.netPaid/totals.expectedValue)*100)):0}%`}}/></div></div>
          <div className="advance-linked-transactions"><div className="panel-heading"><div><h3>Payment history</h3><p>Original transactions stay unchanged in your transaction ledger.</p></div></div>{totals.members.map(t=><div className="advance-transaction-option" key={t.id}><span><b>{t.description||t.payee||'Transaction'}</b><small>{t.date} · {t.type==='income'?'Refund received':'Advance payment'} · {t.category||'Other'}</small></span><strong className={t.type==='income'?'group-positive':'group-negative'}>{t.type==='income'?'+':'−'}{money(t.amount)}</strong><button className="group-remove-button" title="Unlink transaction" onClick={()=>unlinkAdvanceTransaction(advance.id,t.id)}>×</button></div>)}{!totals.members.length&&<p className="muted">No linked transactions.</p>}</div>
          <div className="advance-add-transactions"><h3>Link another payment or refund</h3><p className="muted">Select later transactions to keep the advance history up to date.</p><input type="search" placeholder="Search unlinked transactions…" value={advanceSearch} onChange={e=>setAdvanceSearch(e.target.value)}/><div className="advance-transaction-list">{available.slice(0,100).map(t=><label className="advance-transaction-option" key={t.id}><input type="checkbox" checked={advanceTransactionIds.includes(t.id)} onChange={e=>setAdvanceTransactionIds(ids=>e.target.checked?[...ids,t.id]:ids.filter(id=>id!==t.id))}/><span><b>{t.description||t.payee||'Transaction'}</b><small>{t.date} · {t.type==='income'?'Refund / money received':'Payment'}</small></span><strong>{money(t.amount)}</strong></label>)}</div><button className="primary-button" disabled={!advanceTransactionIds.length} onClick={()=>linkTransactionsToAdvance(advance.id)}>Link selected transactions ({advanceTransactionIds.length})</button></div>
          {advance.notes&&<div className="advance-notes"><b>Notes</b><p>{advance.notes}</p></div>}{advance.expectedDate&&<p className="muted">Expected settlement: {advance.expectedDate}</p>}
        </section>})():<div className="advance-cards-grid">{assetAdvances.map(advance=>{const totals=advanceTotals(advance);return <button type="button" className="advance-card" key={advance.id} onClick={()=>{setSelectedAdvanceId(advance.id);setAdvanceTransactionIds([]);setAdvanceSearch('');setShowAdvanceForm(false);}}><div className="advance-card-top"><span>{advance.assetType||'Asset'}</span><span className="advance-status">{advance.status||'In progress'}</span></div><h2>{advance.name}</h2><p>{advance.location||advance.seller||'No location or seller added'}</p><div className="advance-card-metrics"><div><small>Total paid</small><b>{money(totals.paid)}</b></div><div><small>Refunded</small><b>{money(totals.refunded)}</b></div><div><small>Remaining to pay</small><b>{totals.remaining===null?'—':money(totals.remaining)}</b></div></div><footer>{totals.members.length} linked transactions <span>View details →</span></footer></button>})}{!assetAdvances.length&&<div className="panel groups-empty"><IndianRupee size={30}/><h2>No asset advances tracked yet</h2><p>Create an advance and link the existing payments. Later instalments and refunds can be linked to the same record.</p><button className="primary-button" onClick={openAdvanceForm}>Create your first advance</button></div>}</div>}
      </section>}
      {activeScreen==='groups'&&<section className="groups-page"><div className="welcome"><div><p className="eyebrow">CONNECTED TRANSACTIONS</p><h1>Expense Groups</h1><p className="muted">Bring related payments and reimbursements together without merging original records.</p></div><button className="secondary-button" onClick={()=>setActiveScreen('transactions')}>Select transactions</button></div>
      {(()=>{const summary=expenseGroups.map(group=>groupTotals(group)).reduce((a,t)=>({paid:a.paid+t.paid,received:a.received+t.received,balance:a.balance+t.balance,collectible:a.collectible+t.collectible,payable:a.payable+t.payable}),{paid:0,received:0,balance:0,collectible:0,payable:0});return <div className="group-settlement-summary"><div className="group-settlement-heading"><div><span>OVERALL SETTLEMENT</span><h2>Where things stand</h2><p>Combined position across all your expense groups</p></div><span className="group-summary-count">{expenseGroups.length} groups</span></div><div className="group-settlement-metrics"><div><small>Total paid by you</small><b>{money(summary.paid)}</b></div><div><small>Money received</small><b className="group-positive">{money(summary.received)}</b></div><div className="group-collect-card"><small>Others owe you</small><b>{money(summary.collectible)}</b></div><div className="group-pay-card"><small>You owe</small><b>{money(summary.payable)}</b></div></div><p className="group-settlement-note">Directional estimate based on payments and money received recorded in each group. It does not calculate individual shares or equal splits.</p></div>})()}
      {selectedGroupId&&expenseGroups.some(g=>g.id===selectedGroupId)?(()=>{const group=expenseGroups.find(g=>g.id===selectedGroupId);const totals=groupTotals(group);return <section className="panel group-detail-panel"><button className="group-back-button" onClick={()=>setSelectedGroupId(null)}>← All groups</button><div className="group-detail-heading"><div><span className="group-category-label">{group.category||'Other'}</span><h2>{group.name}</h2><p>{group.description||'Grouped transactions'} · {totals.members.length} records</p></div></div><div className="group-total-grid"><div><small>Total paid by you</small><b>{money(totals.paid)}</b></div><div><small>Money received</small><b className="group-positive">{money(totals.received)}</b></div><div><small>Net personal expense</small><b>{money(totals.net)}</b></div></div><div className="group-balance-banner"><div><small>{totals.balance>0?'Others owe you':totals.balance<0?'You owe':'All settled'}</small><b className={totals.balance<0?'group-negative':'group-positive'}>{money(Math.abs(totals.balance))}</b><span>{totals.balance>0?'Potential amount to collect':totals.balance<0?'Potential amount to pay':'No outstanding net balance'}</span></div><div className="group-balance-symbol">{totals.balance>0?'↗':totals.balance<0?'↙':'✓'}</div></div><h3>Transactions in this group</h3>{totals.members.map(t=><div className="group-member-row" key={t.id}><div><b>{t.description||t.payee}</b><small>{t.date} · {t.category||'Other'} · {t.type==='income'?'Money received':'Payment'}</small></div><strong className={t.type==='income'?'group-positive':'group-negative'}>{t.type==='income'?'+':'−'}{money(t.amount)}</strong><button className="group-remove-button" title="Remove from group" onClick={()=>removeFromGroup(group.id,t.id)}>×</button></div>)}</section>})():<div className="groups-grid">{expenseGroups.map(group=>{const totals=groupTotals(group);return <button type="button" className="expense-group-card" key={group.id} onClick={()=>setSelectedGroupId(group.id)}><div className="expense-group-card-top"><span>{group.category||'Other'}</span><Tags size={18}/></div><h2>{group.name}</h2><p>{group.description||'Related transactions grouped together'}</p><div className="expense-group-card-stats"><div><small>Paid</small><b>{money(totals.paid)}</b></div><div><small>Received</small><b className="group-positive">{money(totals.received)}</b></div><div><small>Net expense</small><b>{money(totals.net)}</b></div></div><div className={'expense-group-balance '+(totals.balance<0?'is-payable':totals.balance>0?'is-collectible':'is-settled')}><span>{totals.balance>0?'Others owe you':totals.balance<0?'You owe':'Settled'}</span><b>{money(Math.abs(totals.balance))}</b></div><footer>{totals.members.length} transactions <span>View group →</span></footer></button>})}{!expenseGroups.length&&<div className="panel groups-empty"><Tags size={30}/><h2>No expense groups yet</h2><p>Select related transactions in Transactions and choose “Group selected”. You can include both payments and reimbursements.</p><button className="primary-button" onClick={()=>setActiveScreen('transactions')}>Go to Transactions</button></div>}</div>}</section>}
      {activeScreen==='mapping'&&(()=>{const groups=Object.values(data.transactions.filter(t=>t.category==='Other').reduce((acc,t)=>{const key=String(t.description||'').trim()||'Unspecified description';if(!acc[key])acc[key]={description:key,count:0,total:0};acc[key].count++;acc[key].total+=Number(t.amount)||0;return acc;},{})).sort((a,b)=>b.total-a.total);const visibleGroups=groups.filter(g=>g.description.toLowerCase().includes(otherMappingSearch.trim().toLowerCase()));return <section className="panel mapping-panel review-other-panel"><div className="panel-heading"><div><h2>Descriptions needing categories</h2><p>Each description is listed once, even if it appears in many transactions. Choose categories, then update all mappings together.</p><small>{groups.length} unique descriptions · {data.transactions.filter(t=>t.category==='Other').length} transactions currently in Other</small></div><button className="primary-button" onClick={updateOtherMappings} disabled={!Object.values(otherCategoryChoices).some(v=>v&&v!=='Other')}>Update mappings</button></div><div className="other-mapping-search"><Search size={16}/><input type="search" placeholder="Filter descriptions or payees…" value={otherMappingSearch} onChange={e=>setOtherMappingSearch(e.target.value)}/>{otherMappingSearch&&<button type="button" onClick={()=>setOtherMappingSearch('')}>Clear</button>}<span>{visibleGroups.length} of {groups.length}</span></div>{groups.length?(visibleGroups.length?<div className="description-mapping-list">{visibleGroups.map(g=><div className="description-mapping-row" key={g.description}><div className="description-mapping-text"><b>{g.description}</b><small>{g.count} transaction{g.count===1?'':'s'} · Total {money(g.total)}</small></div><div className="other-category-selects"><select value={otherCategoryChoices[g.description]||'Other'} onChange={e=>{setOtherCategoryChoices(c=>({...c,[g.description]:e.target.value}));setOtherSubcategoryChoices(c=>({...c,[g.description]:''}));}}><option value="Other">Select category…</option>{categoryOptions.filter(c=>c!=='Other').map(c=><option key={c}>{c}</option>)}</select>{otherCategoryChoices[g.description]&&otherCategoryChoices[g.description]!=='Other'&&<select value={otherSubcategoryChoices[g.description]||''} onChange={e=>setOtherSubcategoryChoices(c=>({...c,[g.description]:e.target.value}))}><option value="">No subcategory</option>{subcategoryOptions(otherCategoryChoices[g.description]).map(sub=><option key={sub}>{sub}</option>)}</select>}</div></div>)}</div>:<div className="empty-table">No descriptions match your filter.</div>):<div className="empty-table">All transactions are categorized. Nothing needs review.</div>}</section>})()}

      {activeScreen==='categories'&&<section className="panel category-management-panel"><div className="panel-heading"><div><h2>Manage categories</h2><p>Add categories or safely remove one. Existing transactions and rules will be reassigned before deletion.</p></div></div><form className="category-add-form" onSubmit={addCategory}><input value={newCategory} onChange={e=>setNewCategory(e.target.value)} placeholder="New category name" maxLength={40} required/><button className="primary-button" type="submit"><Plus size={15}/> Add category</button></form><div className="subcategory-manager"><h3>Subcategories</h3><p>Optional detail under each category, such as Groceries → Milk, Vegetables, Rice or Family → Rahul.</p><form className="category-add-form" onSubmit={addSubcategory}><select value={subcategoryCategory} onChange={e=>setSubcategoryCategory(e.target.value)}>{categoryOptions.filter(c=>c!=='Other').map(c=><option key={c}>{c}</option>)}</select><input value={newSubcategory} onChange={e=>setNewSubcategory(e.target.value)} placeholder="New subcategory name" maxLength={40} required/><button className="primary-button" type="submit"><Plus size={15}/> Add subcategory</button></form><div className="subcategory-chip-groups">{categoryOptions.filter(c=>(data.subcategories?.[c]||[]).length).map(c=><div key={c}><b>{c}</b><div>{subcategoryOptions(c).map(sub=><span className="subcategory-chip" key={sub}>{sub}<button type="button" onClick={()=>deleteSubcategory(c,sub)} aria-label={'Delete '+sub}>×</button></span>)}</div></div>)}</div></div><div className="category-admin-list">{categoryOptions.map(c=><div className="category-admin-row" key={c}><span>{c}</span><small>{data.transactions.filter(t=>t.category===c).length} transactions</small><button type="button" className="secondary-button" onClick={()=>{setCategoryToDelete(c);setReplacementCategory(categoryOptions.find(x=>x!==c)||'');}}>Delete</button></div>)}</div>{categoryToDelete&&<div className="category-delete-dialog" role="dialog" aria-modal="true"><div className="category-delete-card"><h3>Delete “{categoryToDelete}”?</h3><p>{data.transactions.some(t=>t.category===categoryToDelete)?'This category contains transactions. Choose a replacement category; all affected transactions and mapping rules will be reassigned.':'This category is unused and can be safely deleted.'}</p>{(data.transactions.some(t=>t.category===categoryToDelete)||(data.categoryMappings||[]).some(m=>m.category===categoryToDelete)||Object.values(data.rules||{}).includes(categoryToDelete))&&<label>Move everything to<select value={replacementCategory} onChange={e=>setReplacementCategory(e.target.value)}><option value="">Choose replacement category</option>{categoryOptions.filter(c=>c!==categoryToDelete).map(c=><option key={c}>{c}</option>)}</select></label>}<div className="category-dialog-actions"><button className="secondary-button" type="button" onClick={()=>{setCategoryToDelete('');setReplacementCategory('');}}>Cancel</button><button className="primary-button danger-button" type="button" onClick={deleteCategory}>Confirm delete & recalculate</button></div></div></div>}</section>}
      {activeScreen==='categories'&&(()=>{const mappings=data.categoryMappings||[];const totalMapped=mappings.reduce((sum,m)=>sum+data.transactions.filter(t=>{const h=(t.payee||'')+' '+(t.description||'');const d=t.date||t.transactionDate||'';return h.toLowerCase().includes(String(m.matchText||'').toLowerCase())&&(!m.effectiveFrom||d>=m.effectiveFrom)&&(!m.effectiveTo||d<=m.effectiveTo);}).length,0);const visible=mappings.filter(m=>(m.matchText||'').toLowerCase().includes(savedMappingSearch.trim().toLowerCase())&&(savedMappingCategory==='All'||m.category===savedMappingCategory));return <section className="mapping-workspace">
        <div className="mapping-hero"><div><p className="eyebrow">AUTOMATION & CONTROL</p><h1>Category mapping rules</h1><p>Automatically categorize transactions by payee or description. Update a rule once and matching history is recalculated.</p></div><div className="mapping-hero-icon"><Tags size={26}/></div></div>
        <div className="mapping-metrics"><div><span>Saved rules</span><strong>{mappings.length}</strong><small>Payee & description rules</small></div><div><span>Transactions covered</span><strong>{totalMapped}</strong><small>Matches across your history</small></div><div><span>Categories used</span><strong>{new Set(mappings.map(m=>m.category)).size}</strong><small>Across saved rules</small></div></div>
        <section className={'panel mapping-editor-card '+(editingMappingId?'is-editing':'')}><div className="mapping-editor-heading"><div><span className="mapping-step">{editingMappingId?'EDIT RULE':'CREATE A RULE'}</span><h2>{editingMappingId?'Update category mapping':'Add a new mapping'}</h2><p>{editingMappingId?'Changes will be applied to matching transactions.':'Choose what to match, then decide how those transactions should be categorized.'}</p></div>{editingMappingId&&<span className="mapping-edit-indicator">Editing existing rule</span>}</div>
          <form className="mapping-editor-form" onSubmit={addMapping}><label className="mapping-field mapping-match-field"><span>Payee or description contains</span><input placeholder="e.g. Zomato, Amazon, Rahul…" value={mapping.payee} onChange={e=>setMapping({...mapping,payee:e.target.value})} required/><small>Matches transactions whose payee or description contains this text.</small></label><label className="mapping-field"><span>Category</span><select value={mapping.category} onChange={e=>setMapping({...mapping,category:e.target.value,subcategory:''})}>{categoryOptions.map(c=><option key={c}>{c}</option>)}</select></label><label className="mapping-field"><span>Subcategory <em>Optional</em></span><select value={mapping.subcategory} onChange={e=>setMapping({...mapping,subcategory:e.target.value})}><option value="">No subcategory</option>{subcategoryOptions(mapping.category).map(c=><option key={c}>{c}</option>)}</select></label><label className="mapping-field"><span>Start date</span><input type="date" value={mapping.effectiveFrom} onChange={e=>setMapping({...mapping,effectiveFrom:e.target.value})}/></label><label className="mapping-field"><span>End date <em>Optional</em></span><input type="date" value={mapping.effectiveTo} onChange={e=>setMapping({...mapping,effectiveTo:e.target.value})}/></label><div className="mapping-editor-actions"><button className="primary-button" type="submit"><Plus size={16}/>{editingMappingId?'Update rule':'Save mapping'}</button>{editingMappingId&&<button type="button" className="secondary-button" onClick={()=>{setEditingMappingId(null);setMapping({payee:'',category:'Other',subcategory:'',effectiveFrom:'',effectiveTo:''});}}>Cancel</button>}</div></form><div className="mapping-rule-note"><ShieldCheck size={16}/><span><b>How date ranges work:</b> Leave the end date blank to keep a rule active for future transactions. If rules overlap, the rule with the latest start date wins.</span></div>
        </section>
        <section className="panel saved-mappings-card"><div className="saved-mappings-heading"><div><h2>Saved mapping rules</h2><p>Search, review, edit or remove existing rules.</p></div><span className="mapping-count-pill">{visible.length} of {mappings.length} rules</span></div>
          <div className="mapping-toolbar"><div className="mapping-search"><Search size={16}/><input type="search" placeholder="Search payee or description…" value={savedMappingSearch} onChange={e=>setSavedMappingSearch(e.target.value)}/>{savedMappingSearch&&<button type="button" onClick={()=>setSavedMappingSearch('')}>×</button>}</div><select aria-label="Filter by category" value={savedMappingCategory} onChange={e=>setSavedMappingCategory(e.target.value)}><option value="All">All categories</option>{categoryOptions.map(c=><option key={c}>{c}</option>)}</select></div>
          <div className="mapping-table-head"><span>PAYEE / DESCRIPTION</span><span>CATEGORY</span><span>ACTIVE PERIOD</span><span>TRANSACTIONS</span><span>ACTIONS</span></div>
          <div className="saved-mapping-list">{visible.map(m=>{const count=data.transactions.filter(t=>{const h=((t.payee||'')+' '+(t.description||'')).toLowerCase();const d=t.date||t.transactionDate||'';return h.includes(String(m.matchText||'').toLowerCase())&&(!m.effectiveFrom||d>=m.effectiveFrom)&&(!m.effectiveTo||d<=m.effectiveTo);}).length;return <article className={'saved-mapping-row '+(editingMappingId===m.id?'selected':'')} key={m.id}><div className="mapping-name-cell"><span className="mapping-rule-icon"><Tags size={15}/></span><div><b>{m.matchText}</b><small>Contains match</small></div></div><div className="mapping-category-cell"><b>{m.category}</b>{m.subcategory&&<small>{m.subcategory}</small>}</div><div className="mapping-period-cell"><b>{m.effectiveFrom||'Any date'}</b><small>{m.effectiveTo?'Through '+m.effectiveTo:'No end date · ongoing'}</small></div><div className="mapping-usage-cell"><b>{count}</b><small>transactions</small></div><div className="mapping-row-actions"><button type="button" className="mapping-edit-action" onClick={()=>editCategoryMapping(m)}>Edit</button><button type="button" className="mapping-unmap-action" onClick={()=>removeCategoryMapping(m.id)}>Unmap</button></div></article>})}{!visible.length&&<div className="mapping-empty-state"><Tags size={24}/><b>{mappings.length?'No rules match your search':'No saved mappings yet'}</b><p>{mappings.length?'Try another search or category filter.':'Create your first rule above to automatically categorize matching transactions.'}</p></div>}</div>
          {!mappings.length&&Object.entries(data.rules||{}).length>0&&<div className="legacy-mapping-note">You also have {Object.keys(data.rules).length} legacy mappings. They remain available as fallback rules.</div>}
        </section>
      </section>})()}
      {groupDialogOpen&&<div className="transaction-delete-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setGroupDialogOpen(false);}}><div className="transaction-edit-dialog group-create-dialog" role="dialog" aria-modal="true" aria-labelledby="group-dialog-title"><div className="transaction-edit-heading"><div><h3 id="group-dialog-title">Group transactions</h3><p>{selectedTransactions.length} selected records</p></div><button type="button" className="icon-button" onClick={()=>setGroupDialogOpen(false)}>×</button></div><form onSubmit={saveTransactionGroup}><label>Choose action<select value={groupTargetId} onChange={e=>setGroupTargetId(e.target.value)}><option value="new">Create a new group</option>{expenseGroups.map(g=><option value={g.id} key={g.id}>Add to: {g.name}</option>)}</select></label>{groupTargetId==='new'&&<><label>Group name<input required maxLength="80" placeholder="e.g. Movie Night – November" value={groupName} onChange={e=>setGroupName(e.target.value)}/></label><label>Category<select value={groupCategory} onChange={e=>setGroupCategory(e.target.value)}>{categoryOptions.map(cat=><option key={cat}>{cat}</option>)}</select></label><label>Description (optional)<input maxLength="200" placeholder="What were these transactions for?" value={groupDescription} onChange={e=>setGroupDescription(e.target.value)}/></label></>}<div className="transaction-edit-actions"><button type="button" className="secondary-button" onClick={()=>setGroupDialogOpen(false)}>Cancel</button><button type="submit" className="primary-button">Save group</button></div></form></div></div>}
      {editTarget&&editForm&&<div className="transaction-delete-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget){setEditTarget(null);setEditForm(null);}}}><div className="transaction-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-transaction-title"><div className="transaction-edit-heading"><div><h3 id="edit-transaction-title">Edit transaction</h3><p>Update the transaction details below.</p></div><button type="button" className="icon-button" onClick={()=>{setEditTarget(null);setEditForm(null);}} aria-label="Close">×</button></div><form onSubmit={saveEditedTransaction}><div className="transaction-edit-fields"><label>Date<input type="date" required value={editForm.date} onChange={e=>setEditForm({...editForm,date:e.target.value})}/></label><label>Description<input required value={editForm.description} onChange={e=>setEditForm({...editForm,description:e.target.value})}/></label><label>Payee / recipient<input value={editForm.payee} onChange={e=>setEditForm({...editForm,payee:e.target.value})}/></label><label>Amount (₹)<input type="number" min="0.01" step="0.01" required value={editForm.amount} onChange={e=>setEditForm({...editForm,amount:e.target.value})}/></label><label>Transaction type<select value={editForm.type} onChange={e=>setEditForm({...editForm,type:e.target.value})}><option value="expense">Debit / Expense</option><option value="income">Credit / Income</option></select></label><label>Category<select value={editForm.category} onChange={e=>setEditForm({...editForm,category:e.target.value,subcategory:''})}>{categoryOptions.map(c=><option key={c}>{c}</option>)}</select></label><label>Subcategory (optional)<select value={editForm.subcategory} onChange={e=>setEditForm({...editForm,subcategory:e.target.value})}><option value="">No subcategory</option>{subcategoryOptions(editForm.category).map(c=><option key={c}>{c}</option>)}</select></label><label>Reference / UTR<input value={editForm.reference} onChange={e=>setEditForm({...editForm,reference:e.target.value})}/></label><label>Source<input value={editForm.source} onChange={e=>setEditForm({...editForm,source:e.target.value})}/></label><label>Currency<input value={editForm.currency} onChange={e=>setEditForm({...editForm,currency:e.target.value})}/></label></div><div className="transaction-edit-actions"><button type="button" className="secondary-button" onClick={()=>{setEditTarget(null);setEditForm(null);}}>Cancel</button><button type="submit" className="primary-button" disabled={editSaving}>{editSaving?<><span className="button-spinner" aria-hidden="true"></span> Saving…</>:<><ShieldCheck size={15}/> Save changes</>}</button></div></form></div></div>}
      {deleteTarget&&<div className="transaction-delete-overlay" role="presentation"><div className="transaction-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-transaction-title"><h3 id="delete-transaction-title">Delete transaction?</h3><p>This will permanently remove <b>{deleteTarget.description||'this transaction'}</b> ({money(deleteTarget.amount)}) from your private Spendwise data.</p><div className="category-dialog-actions"><button type="button" className="secondary-button" onClick={()=>setDeleteTarget(null)}>Cancel</button><button type="button" className="primary-button danger-button" onClick={()=>deleteTransaction(deleteTarget)}><Trash2 size={15}/> Delete transaction</button></div></div></div>}
      <footer>Spendwise · Private data stored in your GitHub repository · <a href="https://github.com/vishwashyadav/spendwise-data" target="_blank" rel="noreferrer">Data repository</a></footer>
    </main>
    <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
      <button type="button" aria-current={activeScreen==="dashboard"?"page":undefined} className={activeScreen==="dashboard"?"mobile-nav-item active":"mobile-nav-item"} onClick={()=>navigate("dashboard")}><Activity size={19}/><span>Overview</span></button>
      <button type="button" aria-current={activeScreen==="transactions"?"page":undefined} className={activeScreen==="transactions"?"mobile-nav-item active":"mobile-nav-item"} onClick={()=>navigate("transactions")}><ReceiptText size={19}/><span>Activity</span></button>
      <button type="button" className="mobile-nav-add" onClick={()=>{setActiveScreen("transactions");setShowForm(true);setNavOpen(false);}} aria-label="Add transaction"><Plus size={22}/></button>
      <button type="button" aria-current={activeScreen==="groups"?"page":undefined} className={activeScreen==="groups"?"mobile-nav-item active":"mobile-nav-item"} onClick={()=>navigate("groups")}><WalletCards size={19}/><span>Groups</span></button>
      <button type="button" className={navOpen?"mobile-nav-item active":"mobile-nav-item"} onClick={()=>setNavOpen(v=>!v)} aria-expanded={navOpen}><SlidersHorizontal size={19}/><span>More</span></button>
    </nav>
    </div>
  </div>;
}
