import React, { useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { AgGridReact } from 'ag-grid-react';
import { AllCommunityModule, ModuleRegistry } from 'ag-grid-community';
ModuleRegistry.registerModules([AllCommunityModule]);
import { Wallet, Plus, Upload, Download, LogIn, LogOut, RefreshCw, Search, Trash2, Tags, ShieldCheck, SlidersHorizontal, ChevronDown, ChevronLeft, ChevronRight, Pencil, ReceiptText, Sparkles, LayoutGrid, Layers, Landmark, Inbox, Send, FileUp, Check, X, MoreHorizontal, ArrowLeft, Table2, ListChecks, KeyRound, CircleUser, Users, List as ListIcon, Trophy } from 'lucide-react';
import { CategoryIcon, CategoryPill, categoryMeta } from './ui/categoryMeta.jsx';
import { ruleFor, ruleMatches, classify, validateRule, describeAmountRange } from './lib/rules.js';
import { ME, effectiveTransactions, shareOf, detachTransaction, balances } from './lib/splits.js';
import { SplitDialog, SettleDialog, SplitsPeople } from './ui/Splits.jsx';
import AuthScreen from './ui/AuthScreen.jsx';
import AccountPage from './ui/AccountPage.jsx';
import EventsPage from './ui/Events.jsx';

const CATEGORIES = ['Food & Dining','Groceries','Transport','Shopping','Bills & Utilities','Entertainment','Health','Travel','Education','Rent','Family & Personal','EMI & Loans','Gifts & Donations','Investments','Cash Withdrawal','Home','Other'];
const COLORS = ['#7666e8','#19a78b','#f59e0b','#e76f51','#4c91d8','#b56bd6','#d65d87','#84934b','#5e718b','#c18a52','#929292'];
const money = n => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(Number(n)||0);
const monthKey = d => { const x = new Date(d); return Number.isNaN(+x) ? 'Unknown' : x.toLocaleString('en-IN',{month:'short',year:'2-digit'}); };
const localDate = () => { const d = new Date(); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const initial = { transactions: [], rules: {}, schemaVersion: 1 };
const APP_VERSION = '0.3.0';
const BUILD_ID = 'multi-user-d1';
const COLLECTIONS = ['transactions','categoryMappings','expenseGroups','assetAdvances','people','splits','settlements'];
const metaOf = d => Object.fromEntries(Object.entries(d || {}).filter(([k]) => !COLLECTIONS.includes(k)));
// Work out what changed between the last saved snapshot and the next one, so a
// save only sends the changed rows (keeps the server inside its CPU budget).
function diffData(prev, next) {
  const upsert = {}, remove = {};
  let count = 0;
  for (const key of COLLECTIONS) {
    const before = new Map((prev[key] || []).map(r => [String(r.id), JSON.stringify(r)]));
    const seen = new Set(), ups = [];
    for (const r of next[key] || []) { const id = String(r.id); seen.add(id); if (before.get(id) !== JSON.stringify(r)) ups.push(r); }
    const dels = [...before.keys()].filter(id => !seen.has(id));
    if (ups.length) upsert[key] = ups;
    if (dels.length) remove[key] = dels;
    count += ups.length + dels.length;
  }
  const meta = JSON.stringify(metaOf(prev)) === JSON.stringify(metaOf(next)) ? undefined : metaOf(next);
  return { upsert, delete: remove, meta, empty: !count && meta === undefined };
}
function chunkChanges(diff, size = 1500) {
  const items = [];
  for (const [key, list] of Object.entries(diff.upsert)) list.forEach(r => items.push(['upsert', key, r]));
  for (const [key, list] of Object.entries(diff.delete)) list.forEach(id => items.push(['delete', key, id]));
  const chunks = [];
  for (let i = 0; i < Math.max(items.length, 1); i += size) {
    const body = { upsert: {}, delete: {} };
    if (i === 0 && diff.meta !== undefined) body.meta = diff.meta;
    for (const [kind, key, value] of items.slice(i, i + size)) (body[kind][key] ||= []).push(value);
    chunks.push(body);
  }
  return chunks;
}
const ensureIds = d => ({ ...d, ...Object.fromEntries(COLLECTIONS.map(k => [k, (Array.isArray(d[k]) ? d[k] : []).map(r => r && (r.id === undefined || r.id === null || r.id === '') ? { ...r, id: crypto.randomUUID() } : r)])) });
function extractCounterparty(description) {
  const text=String(description||'').trim();
  const match=text.match(/^(?:paid\s+to|received\s+from)\s+(.+?)\s*$/i);
  if(match)return match[1].trim();
  const service=text.match(/^paid\s*[-–:]\s*(.+?)\s*$/i);
  return service?service[1].trim():'';
}
const EMPTY_RULE={payee:'',category:'Other',subcategory:'',effectiveFrom:'',effectiveTo:'',minAmount:'',maxAmount:''};
function recategorizeTransactions(transactions,mappings,legacyRules={}) {
  return transactions.map(t=>{const r=classify(t,mappings,legacyRules);return r.rule?{...t,category:r.category,subcategory:r.subcategory}:{...t,category:r.category};});
}

// Pre-fills the import mapper: category and subcategory for a payee, from the first of its
// rows that a rule matches (rules can depend on amount, so each row is checked).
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
    const amount=Math.abs(Number(String(row[mapping.amount]||'').replace(/[^0-9.-]/g,''))||0);
    const result=classify({payee,description:String(row[mapping.description]||''),date,amount,category:'Other'},categoryMappings,legacyRules);
    if(result.category&&result.category!=='Other')return {category:result.category,subcategory:result.subcategory||''};
  }
  return {category:guessCategory(payee,legacyRules),subcategory:''};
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

function PageHeader({title,subtitle,children}){
  return <header className="sw-page-head"><div><h1>{title}</h1>{subtitle&&<p>{subtitle}</p>}</div>{children&&<div className="sw-actions">{children}</div>}</header>;
}
function Stat({label,value,note,tone,hero=false,onClick}){
  const body=<><span>{label}</span><strong className={tone||undefined}>{value}</strong>{note&&<small>{note}</small>}</>;
  return onClick?<button type="button" className={'sw-card sw-stat'+(hero?' is-hero':'')} onClick={onClick}>{body}</button>:<div className={'sw-card sw-stat'+(hero?' is-hero':'')}>{body}</div>;
}
function ChipSelect({label,value,onChange,options,on=false}){
  return <label className={'sw-chip-select'+(on?' is-on':'')}><select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select><ChevronDown size={14}/></label>;
}
function Dialog({title,subtitle,onClose,children,small=false,labelId}){
  const id=labelId||('dlg-'+String(title).replace(/[^a-z0-9]+/gi,'-').toLowerCase());
  return <div className="sw-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <div className={'sw-dialog'+(small?' is-sm':'')} role="dialog" aria-modal="true" aria-labelledby={id}>
      <div className="sw-dialog-head"><div><h3 id={id}>{title}</h3>{subtitle&&<p>{subtitle}</p>}</div><button type="button" className="sw-icon-btn" aria-label="Close" onClick={onClose}><X size={18}/></button></div>
      {children}
    </div>
  </div>;
}
function BarRow({category,label,value,percent,width,change}){
  const meta=categoryMeta(category);
  return <div className="sw-bar-row"><CategoryIcon category={category} size={32}/><div className="sw-bar-body"><div className="sw-bar-top"><span>{label||category}</span><span><b>{money(value)}</b>{change!==undefined&&<small style={{marginLeft:7,color:change===null?'var(--muted)':change>0?'var(--neg)':change<0?'var(--pos)':'var(--muted)'}}>{change===null?'No prior data':`${change>0?'+':''}${change.toFixed(1)}% vs prior period`}</small>}{percent!==undefined&&<small> · {Math.round(percent)}% of total</small>}</span></div><div className="sw-track"><i style={{width:`${Math.max(2,Math.min(100,width??percent??0))}%`,background:meta.fg,opacity:.75}}/></div></div></div>;
}
const dayLabel=date=>date==='Unknown'?'Date unavailable':new Date(date+'T00:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
const shortDate=date=>date?new Date(date+'T00:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}):'';
function familyMemberAllocation(transaction, memberId) { const ids=Array.isArray(transaction?.familyMemberIds)?transaction.familyMemberIds:[]; if(!ids.length||!ids.includes(memberId))return 0; const cents=Math.round((Number(transaction.amount)||0)*100),base=Math.floor(cents/ids.length),remainder=cents%ids.length; return (base+(ids.indexOf(memberId)<remainder?1:0))/100; }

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
  const [authChecked,setAuthChecked] = useState(false);
  const lastSaved = useRef(null);
  const [setupRequired,setSetupRequired] = useState(false);
  const [error,setError] = useState('');
  const [query,setQuery] = useState('');
  const transactionFilterPreferenceKey='spendwise.transactionFilters.v1';
  function readTransactionFilterPreferences(){try{return JSON.parse(localStorage.getItem(transactionFilterPreferenceKey)||'{}')||{};}catch{return {};}}
  const [savedFilterPreferences] = useState(()=>readTransactionFilterPreferences());
  const currentMonthLabel=monthKey(localDate());
  const [month,setMonth] = useState(()=>savedFilterPreferences.month&&savedFilterPreferences.month!==currentMonthLabel?savedFilterPreferences.month:'all');
  const [categoryFilter,setCategoryFilter] = useState(()=>savedFilterPreferences.categoryFilter??'all');
  const [subcategoryFilter,setSubcategoryFilter] = useState(()=>savedFilterPreferences.subcategoryFilter??'all');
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
  const [selectMode,setSelectMode]=useState(false);
  const [splitDraft,setSplitDraft]=useState(null);
  const [settleDraft,setSettleDraft]=useState(null);
  const [splitsTab,setSplitsTab]=useState('people');
  const [dragOver,setDragOver]=useState(false);
  const [categoriesTab,setCategoriesTab]=useState('categories');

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
  const [savedMappingSubcategory,setSavedMappingSubcategory] = useState('All');
  const [form,setForm] = useState({date:localDate(),description:'',payee:'',category:'Other',subcategory:'',amount:'',type:'expense',familyMemberIds:[]});
  const [mapping,setMapping] = useState(EMPTY_RULE);
  const [editingMappingId,setEditingMappingId] = useState(null);
  const [csvImport,setCsvImport] = useState(null);
  const [activeScreen,setActiveScreen] = useState('dashboard');
  const [navOpen,setNavOpen] = useState(false);
  const [showMobileFilters,setShowMobileFilters] = useState(false);
  const [dashboardPeriod,setDashboardPeriod] = useState('6');
  const [dashboardGroupFilter,setDashboardGroupFilter] = useState('all');
  const [dashboardFamilyMemberFilter,setDashboardFamilyMemberFilter] = useState('all');
  const [familyMemberDraft,setFamilyMemberDraft]=useState('');
  const familyMembers=Array.isArray(data.familyMembers)?data.familyMembers:[];
  const [dashboardCategory,setDashboardCategory] = useState('all');
  const [dashboardSubcategory,setDashboardSubcategory] = useState('all');
  const [dashboardMonthFilter,setDashboardMonthFilter] = useState('all');
  const [dashboardTextFilter,setDashboardTextFilter] = useState('');
  const [dashboardFilterOpen,setDashboardFilterOpen] = useState(false);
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
  const subcategoryFilterOptions=(category)=>category==='all'?[...new Set(Object.values(data.subcategories||{}).flat())].sort((a,b)=>a.localeCompare(b)):subcategoryOptions(category);

  async function refresh() {
    setSyncing(true); setError('');
    try {
      // /api/data already validates the session and returns the user, so a
      // separate /api/me request only adds another sequential network round trip.
      const requestStarted=performance.now();
      const res = await fetch('/api/data',{cache:'no-store'});
      const responseReceived=performance.now();
      if (res.status===401) {
        const body=await res.json().catch(()=>({}));
        setUser(null);
        setData(initial);
        localStorage.removeItem('spendwise-cache');
        setSetupRequired(!!body.setupRequired);
        setAuthChecked(true);
        return;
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
      lastSaved.current=freshData;
      setUser(json.user||null);
      setAuthChecked(true);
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
    } catch(e) { setError(e.message); setAuthChecked(true); }
    finally { setSyncing(false); }
  }
  useEffect(()=>{ refresh(); },[]);
  async function save(next) {
    next=ensureIds(next);
    setData(next); try{localStorage.setItem('spendwise-cache',JSON.stringify(next));}catch{}
    setSyncing(true); setError('');
    const fail=async res=>{ if(res.status===401){setUser(null);setAuthChecked(true);throw new Error('Your session expired. Sign in again.');} const j=await res.json().catch(()=>({})); throw new Error(j.error||'Could not save your changes.'); };
    try {
      if(lastSaved.current){
        const diff=diffData(lastSaved.current,next);
        if(!diff.empty){
          for(const body of chunkChanges(diff)){
            const res=await fetch('/api/data',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
            if(!res.ok)await fail(res);
          }
        }
      } else {
        const res=await fetch('/api/data',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)});
        if(!res.ok)await fail(res);
      }
      lastSaved.current=next;
      return true;
    } catch(e) { setError(e.message); return false; }
    finally { setSyncing(false); }
  }
  // One-time migration: copy the old GitHub data file into this account.
  // Only rows missing from Spendwise are added, so re-running never undoes later edits
  // and nothing already in Spendwise is deleted.
  async function importFromGithub(){
    const res=await fetch('/api/admin/github-file',{cache:'no-store'});
    if(!res.ok){const j=await res.json().catch(()=>({}));throw new Error(j.error||'Could not read the GitHub data file.');}
    const source=ensureIds(await res.json());
    if(!Array.isArray(source.transactions))throw new Error('The GitHub file has no transactions list.');
    const base=lastSaved.current||data;
    const merged={...base,...metaOf(source),categories:[...new Set([...(base.categories||[]),...(source.categories||[])])],subcategories:{...(base.subcategories||{}),...(source.subcategories||{})},rules:{...(base.rules||{}),...(source.rules||{})}};
    for(const key of COLLECTIONS){const map=new Map((base[key]||[]).map(r=>[String(r.id),r]));(source[key]||[]).forEach(r=>{if(!map.has(String(r.id)))map.set(String(r.id),r);});merged[key]=[...map.values()];}
    if(!(await save(merged)))throw new Error('Saving failed part-way. Run the copy again — it picks up where it stopped.');
    const check=await fetch('/api/data',{cache:'no-store'}).then(r=>r.json());
    await refresh();
    const sum=(rows,income)=>Math.round((rows||[]).filter(t=>income?t.type==='income':t.type!=='income').reduce((n,t)=>n+(Number(t.amount)||0),0));
    const summary=d=>({transactions:(d.transactions||[]).length,spent:sum(d.transactions,false),received:sum(d.transactions,true),rules:(d.categoryMappings||[]).length,groups:(d.expenseGroups||[]).length,advances:(d.assetAdvances||[]).length,categories:(d.categories||[]).length});
    return {github:summary(source),database:summary(check.data||{})};
  }
  function openEditTransaction(transaction){
    setEditTarget(transaction);
    setEditForm({...transaction,date:transaction.date||transaction.transactionDate||localDate(),description:transaction.description||'',payee:transaction.payee||'',category:transaction.category||'Other',subcategory:transaction.subcategory||'',amount:String(transaction.amount??''),type:transaction.type||'expense',familyMemberIds:Array.isArray(transaction.familyMemberIds)?transaction.familyMemberIds:[],reference:transaction.reference||'',source:transaction.source||'',currency:transaction.currency||'INR'});
  }
  async function saveEditedTransaction(e){
    e.preventDefault();if(!editTarget||!editForm||editSaving)return;
    const amount=Number(editForm.amount);
    if(!editForm.description.trim()||!Number.isFinite(amount)||amount<=0){setError('Enter a description and a valid amount greater than zero.');return;}
    const updated={...editTarget,...editForm,date:editForm.date,transactionDate:editForm.date,description:editForm.description.trim(),payee:editForm.payee.trim()||editForm.description.trim(),category:editForm.category,subcategory:editForm.subcategory||'',amount,type:editForm.type,familyMemberIds:Array.isArray(editForm.familyMemberIds)?editForm.familyMemberIds:[]};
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
    const next={...data,transactions:data.transactions.filter(t=>t.id!==transaction.id),...detachTransaction(transaction.id,data.splits,data.settlements)};
    await save(next);
  }
  function addTransaction(e) {
    e.preventDefault();
    const amount=Number(form.amount);
    if(!form.description.trim()||!amount||amount<=0) return;
    const payee=form.payee.trim()||form.description.trim();
    const next={...data,transactions:[{...form,familyMemberIds:Array.isArray(form.familyMemberIds)?form.familyMemberIds:[],id:crypto.randomUUID(),payee,amount,source:'Manual'},...data.transactions]};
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
        const cats={},subs={};payees.forEach(p=>{const r=resolveImportedPayeeCategory(p,rows,map,data.categoryMappings,data.rules);cats[p]=r.category;subs[p]=r.subcategory;});
        setCsvImport({batchId:crypto.randomUUID(),fileName:file.name,headers,rows,mapping:map,payees,payeeCategories:cats,payeeSubcategories:subs,payeeTouched:{},preview:null});
        setError('');
      },error:()=>setError('Unable to read CSV file.')});
    }catch{setError('Unable to read CSV file.');}
  }
  function updateCsvMapping(field,value){
    setCsvImport(c=>{
      const mapping={...c.mapping,[field]:value};
      if(field==='payee'||field==='description'){
        const payees=[...new Set(c.rows.map(r=>{const explicit=mapping.payee&&mapping.payee!==mapping.description?String(r[mapping.payee]||'').trim():'';return explicit||extractCounterparty(r[mapping.description])||'Unspecified payee';}).filter(Boolean))];
        const payeeCategories={},payeeSubcategories={};payees.forEach(p=>{if(c.payeeTouched?.[p]){payeeCategories[p]=c.payeeCategories[p];payeeSubcategories[p]=c.payeeSubcategories?.[p]||'';}else{const r=resolveImportedPayeeCategory(p,c.rows,mapping,data.categoryMappings,data.rules);payeeCategories[p]=r.category;payeeSubcategories[p]=r.subcategory;}});
        return {...c,mapping,payees,payeeCategories,payeeSubcategories,preview:null};
      }
      return {...c,mapping,preview:null};
    });
  }
  // A payee the person changes by hand keeps their choice for every row; otherwise each
  // row is matched against the rules on import (amount ranges can differ per row).
  function updatePayeeCategory(payee,category){setCsvImport(c=>({...c,preview:null,payeeCategories:{...c.payeeCategories,[payee]:category},payeeSubcategories:{...c.payeeSubcategories,[payee]:''},payeeTouched:{...c.payeeTouched,[payee]:true}}));}
  function updatePayeeSubcategory(payee,subcategory){setCsvImport(c=>({...c,preview:null,payeeSubcategories:{...c.payeeSubcategories,[payee]:subcategory},payeeTouched:{...c.payeeTouched,[payee]:true}}));}
  function buildCsvImportPreview(){
    const {rows,mapping:m,fileName,payeeCategories,payeeSubcategories={},payeeTouched={}}=csvImport;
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
      let category,subcategory;
      if(payeeTouched[payee]){category=payeeCategories[payee]||'Other';subcategory=payeeSubcategories[payee]||'';}
      else{
        const r=classify({date,payee,description,amount,category:'Other'},data.categoryMappings,data.rules);
        if(r.rule){category=r.category;subcategory=r.subcategory;}
        else{category=payeeCategories[payee]&&payeeCategories[payee]!=='Other'?payeeCategories[payee]:(r.category!=='Other'?r.category:guessCategory(payee+' '+description,data.rules));subcategory=payeeSubcategories[payee]||'';}
      }
      imported.push({id:`csv-${csvImport.batchId}-${rowIndex}`,rowIndex,date,transactionDate:date,description,payee,amount,currency:'INR',type,category,subcategory,reference:val('reference')||undefined,source:fileName,rawRow:row});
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
    const previous=(data.categoryMappings||[]).find(m=>m.id===editingMappingId);
    const amountOrBlank=v=>v===''||v===null||v===undefined?'':Number(v);
    const rule={id:editingMappingId||crypto.randomUUID(),matchText:mapping.payee.trim(),category:mapping.category,subcategory:mapping.subcategory||'',effectiveFrom:mapping.effectiveFrom||'',effectiveTo:mapping.effectiveTo||'',minAmount:amountOrBlank(mapping.minAmount),maxAmount:amountOrBlank(mapping.maxAmount),createdAt:previous?.createdAt||new Date().toISOString()};
    const invalid=validateRule(rule);
    if(invalid){setError(invalid);return;}
    const categoryMappings=editingMappingId?(data.categoryMappings||[]).map(m=>m.id===editingMappingId?rule:m):[...(data.categoryMappings||[]),rule];
    // Re-check only transactions this rule matches now or matched before the edit.
    const transactions=data.transactions.map(t=>{
      if(!ruleMatches(rule,t)&&!(previous&&ruleMatches(previous,t)))return t;
      const r=classify({...t,category:'Other',subcategory:''},categoryMappings,data.rules);
      return {...t,category:r.category,subcategory:r.subcategory};
    });
    save({...data,categoryMappings,transactions});
    setMapping(EMPTY_RULE);
    setEditingMappingId(null);
    setError('');
  }
  function editCategoryMapping(rule){
    setEditingMappingId(rule.id);
    setMapping({payee:rule.matchText||'',category:rule.category||'Other',subcategory:rule.subcategory||'',effectiveFrom:rule.effectiveFrom||'',effectiveTo:rule.effectiveTo||'',minAmount:rule.minAmount??'',maxAmount:rule.maxAmount??''});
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
      const existing=categoryMappings.findIndex(m=>m.matchText?.toLowerCase()===matchText.toLowerCase()&&!m.effectiveFrom&&!m.effectiveTo&&(m.minAmount===undefined||m.minAmount==='')&&(m.maxAmount===undefined||m.maxAmount===''));
      const rule={id:existing>=0?categoryMappings[existing].id:crypto.randomUUID(),matchText,category,subcategory:otherSubcategoryChoices[description]||'',effectiveFrom:'',effectiveTo:'',minAmount:'',maxAmount:'',createdAt:new Date().toISOString()};
      if(existing>=0)categoryMappings[existing]=rule;else categoryMappings.push(rule);
    }
    const transactions=recategorizeTransactions(data.transactions,categoryMappings,data.rules);
    await save({...data,categoryMappings,transactions});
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
      if(!ruleMatches(removed,t))return t;
      const r=classify({...t,category:'Other',subcategory:''},categoryMappings,data.rules);
      return {...t,category:r.category,subcategory:r.subcategory};
    });
    save({...data,categoryMappings,transactions});
    if(editingMappingId===id){setEditingMappingId(null);setMapping(EMPTY_RULE);}
  }
  const months=useMemo(()=>['all',...Array.from(new Set([monthKey(localDate()),...data.transactions.map(t=>monthKey(t.date))])).filter(x=>x!=='Unknown')],[data.transactions]);
  const filtered=useMemo(()=>{
    const rows=data.transactions.filter(t=>(month==='all'||monthKey(t.date)===month)
      &&(categoryFilter==='all'||t.category===categoryFilter)
      &&(subcategoryFilter==='all'||String(t.subcategory||'')===subcategoryFilter)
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
  },[data.transactions,month,categoryFilter,subcategoryFilter,typeFilter,dateFrom,dateTo,minAmount,maxAmount,query,sortBy,sortDirection]);
  useEffect(()=>{setTransactionPage(1);},[query,month,categoryFilter,subcategoryFilter,typeFilter,dateFrom,dateTo,minAmount,maxAmount,sortBy,sortDirection]);
  useEffect(()=>{setTransactionPage(page=>Math.min(page,Math.max(1,Math.ceil(filtered.length/20))));},[filtered.length]);
  useEffect(()=>{try{localStorage.setItem(transactionFilterPreferenceKey,JSON.stringify({month,categoryFilter,subcategoryFilter,typeFilter,dateFrom,dateTo,minAmount,maxAmount,sortBy,sortDirection}));}catch{}},[month,categoryFilter,subcategoryFilter,typeFilter,dateFrom,dateTo,minAmount,maxAmount,sortBy,sortDirection]);
  // Split payments count only your share; money moved to settle up is neither spending nor income.
  const effectiveTx=useMemo(()=>effectiveTransactions(data.transactions,data.splits,data.settlements),[data.transactions,data.splits,data.settlements]);
  const effectiveById=useMemo(()=>new Map(effectiveTx.map(t=>[t.id,t])),[effectiveTx]);
  const splitByTx=useMemo(()=>new Map((data.splits||[]).filter(x=>x.transactionId).map(x=>[x.transactionId,x])),[data.splits]);
  const settlementByTx=useMemo(()=>new Map((data.settlements||[]).filter(x=>x.transactionId).map(x=>[x.transactionId,x])),[data.settlements]);
  const transactionSummary=useMemo(()=>{let expenses=0,income=0;for(const t of filtered){const e=effectiveById.get(t.id);if(!e)continue;if(e.type==='income')income+=Number(e.amount)||0;else expenses+=Number(e.amount)||0;}return {expenses,income,net:income-expenses};},[filtered,effectiveById]);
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
    {headerName:'',colId:'actions',width:112,minWidth:112,maxWidth:112,hide:false,lockVisible:true,sortable:false,filter:false,resizable:false,suppressHeaderMenuButton:true,cellStyle:{overflow:'visible',display:'flex',alignItems:'center',justifyContent:'center'},cellRenderer:p=><div className="sw-grid-actions"><button type="button" aria-label={'Edit '+(p.data.description||'transaction')} title="Edit transaction" onClick={e=>{e.stopPropagation();openEditTransaction(p.data);}}>Edit</button><button type="button" className="is-danger" aria-label={'Delete '+(p.data.description||'transaction')} title="Delete transaction" onClick={e=>{e.stopPropagation();setDeleteTarget(p.data);}}>Delete</button></div>},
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
    if(saved){setSelectedTransactionIds([]);setGroupDialogOpen(false);setActiveScreen('groups');setSplitsTab('groups');setSelectedGroupId(groupId);}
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
  function clearTransactionFilters(){setQuery('');setMonth('all');setCategoryFilter('all');setSubcategoryFilter('all');setTypeFilter('all');setDateFrom('');setDateTo('');setMinAmount('');setMaxAmount('');}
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
  // Overview filters are independent of the Transactions page filters.
  const dashboardMonthOptions=useMemo(()=>[...new Set(effectiveTx.map(t=>String(t.date||t.transactionDate||'').slice(0,7)).filter(key=>/^\d{4}-\d{2}$/.test(key)))].sort((a,b)=>b.localeCompare(a)),[effectiveTx]);
  const dashboardBase=useMemo(()=>{
    const selectedGroup=dashboardGroupFilter==='all'?null:expenseGroups.find(group=>group.id===dashboardGroupFilter);
    const selectedIds=selectedGroup?new Set(selectedGroup.transactionIds||[]):null;
    const search=dashboardTextFilter.trim().toLocaleLowerCase();
    return effectiveTx.filter(t=>{
      const category=t.category||'Other';
      const date=String(t.date||t.transactionDate||'');
      const haystack=[t.description,t.payee,t.category,t.subcategory].filter(Boolean).join(' ').toLocaleLowerCase();
      return (dashboardCategory==='all'||category===dashboardCategory)
        &&(dashboardSubcategory==='all'||String(t.subcategory||'')===dashboardSubcategory)
        &&(dashboardFamilyMemberFilter==='all'||(t.familyMemberIds||[]).includes(dashboardFamilyMemberFilter))
        &&(!selectedIds||selectedIds.has(t.id))
        &&(dashboardMonthFilter==='all'||date.slice(0,7)===dashboardMonthFilter)
        &&(!search||haystack.includes(search));
    });
  },[effectiveTx,dashboardCategory,dashboardSubcategory,dashboardFamilyMemberFilter,dashboardGroupFilter,dashboardMonthFilter,dashboardTextFilter,expenseGroups]);
  const dashboardPeriodFiltered=useMemo(()=>{
    if(dashboardPeriod==='all')return dashboardBase;
    const months=Math.max(1,Number(dashboardPeriod)||6);
    const cutoff=new Date();cutoff.setDate(1);cutoff.setMonth(cutoff.getMonth()-(months-1));
    const cutoffKey=`${cutoff.getFullYear()}-${String(cutoff.getMonth()+1).padStart(2,'0')}`;
    return dashboardBase.filter(t=>String(t.date||t.transactionDate||'').slice(0,7)>=cutoffKey);
  },[dashboardBase,dashboardPeriod,dashboardFamilyMemberFilter]);
  const dashboardPreviousPeriod=useMemo(()=>{
    if(dashboardPeriod==='all')return [];
    const months=Math.max(1,Number(dashboardPeriod)||6);
    const currentStart=new Date();currentStart.setDate(1);currentStart.setMonth(currentStart.getMonth()-(months-1));
    const previousStart=new Date(currentStart);previousStart.setMonth(previousStart.getMonth()-months);
    const startKey=`${previousStart.getFullYear()}-${String(previousStart.getMonth()+1).padStart(2,'0')}`;
    const endKey=`${currentStart.getFullYear()}-${String(currentStart.getMonth()+1).padStart(2,'0')}`;
    return dashboardBase.filter(t=>{const key=String(t.date||t.transactionDate||'').slice(0,7);return key>=startKey&&key<endKey;});
  },[dashboardBase,dashboardPeriod]);
  const dashboardPreviousExpenses=useMemo(()=>dashboardPreviousPeriod.filter(t=>t.type!=='income'),[dashboardPreviousPeriod]);
  const percentageChange=(current,previous)=>previous>0?((current-previous)/previous)*100:null;
  const dashboardExpenses=useMemo(()=>dashboardPeriodFiltered.filter(t=>t.type!=='income'),[dashboardPeriodFiltered]);
  const dashboardIncome=useMemo(()=>dashboardPeriodFiltered.filter(t=>t.type==='income'),[dashboardPeriodFiltered]);
  const dashboardSpent=dashboardExpenses.reduce((sum,t)=>sum+(dashboardFamilyMemberFilter==='all'?(Number(t.amount)||0):familyMemberAllocation(t,dashboardFamilyMemberFilter)),0);
  const dashboardReceived=dashboardIncome.reduce((sum,t)=>sum+(dashboardFamilyMemberFilter==='all'?(Number(t.amount)||0):familyMemberAllocation(t,dashboardFamilyMemberFilter)),0);
  const dashboardMonthCount=Math.max(1,Number(dashboardPeriod)||8);
  const dashboardMonthlyStacks=useMemo(()=>{
    const count=dashboardPeriod==='all'?8:Math.max(1,Number(dashboardPeriod)||8);
    const monthDates=Array.from({length:count},(_,index)=>{
      const date=new Date();date.setDate(1);date.setMonth(date.getMonth()-(count-1-index));
      const key=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
      return {key,label:date.toLocaleDateString('en-IN',{month:'short'})};
    });
    const categoryTotals={};
    dashboardExpenses.forEach(t=>{const key=String(t.date||t.transactionDate||'').slice(0,7);if(!monthDates.some(m=>m.key===key))return;const category=dashboardCategory!=='all'?(String(t.subcategory||'').trim()||'Unspecified'):String(t.category||'Other');categoryTotals[category]=(categoryTotals[category]||0)+(Number(t.amount)||0);});
    const topCategories=Object.entries(categoryTotals).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([name])=>name);
    const otherTotal=Object.entries(categoryTotals).filter(([name])=>!topCategories.includes(name)).reduce((sum,[,value])=>sum+value,0);
    const series=[...topCategories.map((name,index)=>({key:name,name,color:['#315f86','#e47a35','#8bc7e8'][index]}))];
    if(otherTotal>0)series.push({key:'__other',name:'Other',color:'#9aa9b8'});
    const rows=monthDates.map(month=>({month:month.label,monthKey:month.key,total:0,...Object.fromEntries(series.map(item=>[item.key,0]))}));
    const rowMap=new Map(rows.map(row=>[row.monthKey,row]));
    dashboardExpenses.forEach(t=>{
      const row=rowMap.get(String(t.date||t.transactionDate||'').slice(0,7));if(!row)return;
      const amount=dashboardFamilyMemberFilter==='all'?(Number(t.amount)||0):familyMemberAllocation(t,dashboardFamilyMemberFilter);const category=dashboardCategory!=='all'?(String(t.subcategory||'').trim()||'Unspecified'):String(t.category||'Other');
      const key=topCategories.includes(category)?category:(series.some(item=>item.key==='__other')?'__other':null);
      if(key){row[key]+=amount;row.total+=amount;}
    });
    const activeIndexes=rows.map((row,index)=>row.total>0?index:-1).filter(index=>index>=0);
    const visibleRows=activeIndexes.length?rows.slice(activeIndexes[0],activeIndexes[activeIndexes.length-1]+1):rows;
    return {rows:visibleRows,series,highest:visibleRows.reduce((best,row)=>row.total>(best?.total||0)?row:best,null)};
  },[dashboardExpenses,dashboardPeriod,dashboardCategory]);
  const dashboardSubcategoryData=useMemo(()=>{
    const totals={};
    dashboardExpenses.forEach(t=>{const name=dashboardCategory!=='all'?(String(t.subcategory||'').trim()||'Unspecified'):(t.category||'Other');totals[name]=(totals[name]||0)+(dashboardFamilyMemberFilter==='all'?(Number(t.amount)||0):familyMemberAllocation(t,dashboardFamilyMemberFilter));});
    return Object.entries(totals).map(([name,value])=>({name,value,percent:dashboardSpent?value/dashboardSpent*100:0})).sort((a,b)=>b.value-a.value).slice(0,5);
  },[dashboardExpenses,dashboardSpent,dashboardCategory,dashboardFamilyMemberFilter]);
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
    const familyMemberExpenses=familyMembers.map(member=>({memberId:member.id,name:member.name,allocatedAmount:Math.round(expenseRows.reduce((sum,t)=>sum+familyMemberAllocation(t,member.id),0)*100)/100,transactionCount:expenseRows.filter(t=>(t.familyMemberIds||[]).includes(member.id)).length})).filter(member=>member.allocatedAmount>0);
    const report={currency:'INR',familyMemberExpenses,period:{from:dateFrom||null,to:dateTo||null,month:month==='all'?'All selected months':month},totals:{expenses:expenseRows.reduce((sum,t)=>sum+(Number(t.amount)||0),0),income:incomeRows.reduce((sum,t)=>sum+(Number(t.amount)||0),0),expenseCount:expenseRows.length,incomeCount:incomeRows.length,transactionCount:filtered.length},monthly:Object.entries(byMonth).map(([period,v])=>({period,...Object.fromEntries(Object.entries(v).map(([k,n])=>[k,Math.round(n)]))})).slice(-18),categories:Object.entries(byCategory).map(([category,v])=>({category,amount:Math.round(v.amount),count:v.count})).sort((x,y)=>y.amount-x.amount).slice(0,15),expenseGroups:expenseGroups.map(g=>{const members=filtered.filter(t=>(g.transactionIds||[]).includes(t.id));const paid=members.filter(t=>t.type!=='income').reduce((n,t)=>n+(Number(t.amount)||0),0);const received=members.filter(t=>t.type==='income').reduce((n,t)=>n+(Number(t.amount)||0),0);return {name:g.name,category:g.category,paid:Math.round(paid),received:Math.round(received),net:Math.round(paid-received),transactionCount:members.length};}).filter(g=>g.transactionCount>0)};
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
  async function logout(){await fetch('/api/auth/logout',{method:'POST'}).catch(()=>{});try{localStorage.removeItem('spendwise-cache');}catch{}setUser(null);setData(initial);setActiveScreen('dashboard');setNavOpen(false);setAuthChecked(true);setSetupRequired(false);}
  const navigate=(screen)=>{setActiveScreen(screen==="insights"?"agent":screen);setNavOpen(false);setOpenTransactionMenuId(null);if(screen!=="transactions")setSelectMode(false);if(screen==="import")setCsvImport(null);if(screen==="groups")setSelectedGroupId(null);if(screen==="advances")setSelectedAdvanceId(null);window.scrollTo?.(0,0);};
  // ── Derived values used only by the redesigned screens ──────────────────
  const otherTransactions=data.transactions.filter(t=>t.category==='Other');
  const groupNameByTransaction=useMemo(()=>{const map=new Map();expenseGroups.forEach(g=>(g.transactionIds||[]).forEach(id=>map.set(id,g.name)));return map;},[expenseGroups]);
  const categoryStats=useMemo(()=>{const stats={};data.transactions.forEach(t=>{const c=t.category||'Other';const s=stats[c]||(stats[c]={count:0,spent:0});s.count++;if(t.type!=='income')s.spent+=Number(t.amount)||0;});return stats;},[data.transactions]);
  const quickCategories=useMemo(()=>Object.entries(categoryStats).filter(([c])=>c!=='Other'&&categoryOptions.includes(c)).sort((a,b)=>b[1].count-a[1].count).slice(0,4).map(([c])=>c),[categoryStats,categoryOptions]);
  const dashboardTopCategories=useMemo(()=>{const totals={},previous={};const amountFor=t=>dashboardFamilyMemberFilter==='all'?(Number(t.amount)||0):familyMemberAllocation(t,dashboardFamilyMemberFilter);for(const t of dashboardExpenses){const name=dashboardCategory!=='all'?(String(t.subcategory||'').trim()||'Unspecified'):(t.category||'Other');totals[name]=(totals[name]||0)+amountFor(t);}for(const t of dashboardPreviousExpenses){const name=dashboardCategory!=='all'?(String(t.subcategory||'').trim()||'Unspecified'):(t.category||'Other');previous[name]=(previous[name]||0)+amountFor(t);}return Object.entries(totals).map(([name,value])=>({name,value,percent:dashboardSpent?value/dashboardSpent*100:0,change:percentageChange(value,previous[name]||0)})).sort((a,b)=>b.value-a.value).slice(0,5);},[dashboardExpenses,dashboardPreviousExpenses,dashboardSpent,dashboardCategory,dashboardFamilyMemberFilter]);
  const dashboardRecent=useMemo(()=>[...dashboardPeriodFiltered].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,6),[dashboardPeriodFiltered]);
  const monthlyBars=useMemo(()=>{
    const count=dashboardPeriod==='all'||Number(dashboardPeriod)>=12?12:Math.max(6,Number(dashboardPeriod)||6);
    const months=Array.from({length:count},(_,i)=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-(count-1-i));return {key:`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`,label:d.toLocaleDateString('en-IN',{month:'short'}),long:d.toLocaleDateString('en-IN',{month:'long',year:'numeric'}),total:0,byCategory:{}};});
    const index=new Map(months.map(m=>[m.key,m]));
    dashboardPeriodFiltered.forEach(t=>{if(t.type==='income')return;const m=index.get(String(t.date||t.transactionDate||'').slice(0,7));if(!m)return;const amount=dashboardFamilyMemberFilter==='all'?(Number(t.amount)||0):familyMemberAllocation(t,dashboardFamilyMemberFilter);m.total+=amount;const c=dashboardCategory!=='all'?(String(t.subcategory||'').trim()||'Unspecified'):(t.category||'Other');m.byCategory[c]=(m.byCategory[c]||0)+amount;});
    const max=Math.max(1,...months.map(m=>m.total));
    months.forEach((month,index)=>{month.change=index>0?percentageChange(month.total,months[index-1].total):null;});
    const highest=months.reduce((best,m)=>m.total>(best?.total||0)?m:best,null);
    return {months,max,highest};
  },[dashboardPeriodFiltered,dashboardPeriod,dashboardFamilyMemberFilter,dashboardCategory]);
  const selectedBar=monthlyBars.months.find(m=>m.key===dashboardSelectedMonth)||null;
  const groupSummary=useMemo(()=>expenseGroups.map(g=>groupTotals(g)).reduce((a,t)=>({paid:a.paid+t.paid,received:a.received+t.received,collectible:a.collectible+t.collectible,payable:a.payable+t.payable}),{paid:0,received:0,collectible:0,payable:0}),[expenseGroups,data.transactions]);
  const dashboardGroupName=dashboardGroupFilter==='all'?'':(expenseGroups.find(g=>g.id===dashboardGroupFilter)?.name||'');
  const dashboardMonthLabel=dashboardMonthFilter==='all'?'':new Date(`${dashboardMonthFilter}-01T00:00:00`).toLocaleDateString('en-IN',{month:'short',year:'numeric'});
  const dashboardFilterCount=(dashboardCategory!=='all'?1:0)+(dashboardSubcategory!=='all'?1:0)+(dashboardFamilyMemberFilter!=='all'?1:0)+(dashboardGroupName?1:0)+(dashboardMonthFilter!=='all'?1:0)+(dashboardTextFilter.trim()?1:0);
  const advancedFilterCount=[dateFrom,dateTo,minAmount,maxAmount].filter(Boolean).length;
  const activeFilterCount=[query.trim(),month!=='all',categoryFilter!=='all',subcategoryFilter!=='all',typeFilter!=='all'].filter(Boolean).length+advancedFilterCount;
  const selectedTotal=selectedTransactions.reduce((n,t)=>n+(t.type==='income'?0:Number(t.amount)||0),0);
  const screen=activeScreen==='insights'?'agent':activeScreen;
  const aiEnabled=!!user?.aiEnabled;
  const isMoreScreen=['events','advances','mapping','agent','import','categories','family','account'].includes(screen);
  const importStep=!csvImport?1:csvImport.preview?3:2;
  const splitBalances=balances(data.people||[],data.splits,data.settlements);
  const navItems=[
    ['dashboard','Overview',LayoutGrid,null],
    ['transactions','Transactions',ReceiptText,null],
    ['groups','Splits',Users,(data.people||[]).filter(p=>splitBalances.byPerson.get(p.id)).length||null],
    ['advances','Advances',Landmark,assetAdvances.length||null],
    ['events','Events',Trophy,null],
    ['LABEL','Tools'],
    ['mapping','Needs review',Inbox,otherTransactions.length||null],
    ...(aiEnabled?[['agent','Ask AI',Sparkles,null]]:[])
  ];
  const utilityItems=[['import','Import CSV',Upload],['categories','Categories & rules',Tags],['family','Family members',Users]];
  const navButton=([key,label,Icon,count])=>key==='LABEL'?<span className="sw-nav-label" key={label}>{label}</span>:<button type="button" key={key} aria-current={screen===key?'page':undefined} className={'sw-nav-link'+(screen===key?' is-active':'')} onClick={()=>navigate(key)}><Icon size={17}/>{label}{count?<span className="sw-count">{count}</span>:null}</button>;
  const openAddTransaction=()=>{setForm(f=>({...f,date:localDate(),description:'',payee:'',amount:'',familyMemberIds:[]}));setShowForm(true);setNavOpen(false);};

  const personName=id=>id===ME?'You':((data.people||[]).find(p=>p.id===id)?.name||'Someone');
  function renderTxRow(t,{selectable=false}={}){
    const selected=selectedTransactionIds.includes(t.id);
    const isIncome=t.type==='income';
    const split=t.virtual?(data.splits||[]).find(x=>x.id===t.splitId):splitByTx.get(t.id);
    const settlement=settlementByTx.get(t.id);
    const full=Number(t.fullAmount??t.amount)||0;
    const shown=split&&!t.virtual&&Number(split.total)>0?Math.round(shareOf(split,ME)*(full/Number(split.total))*100)/100:Number(t.amount)||0;
    const splitWith=split?(split.shares||[]).filter(x=>x.personId!==ME).map(x=>personName(x.personId)).join(', '):'';
    const familyTags=(t.familyMemberIds||[]).map(id=>familyMembers.find(member=>member.id===id)?.name).filter(Boolean).join(', ');
    const meta=[t.payee&&t.payee!==t.description?t.payee:null,t.subcategory,groupNameByTransaction.get(t.id),familyTags?`For ${familyTags}`:null].filter(Boolean).join(' · ');
    const tag=t.virtual?<span className="sw-tag"><Users size={11}/>Paid by {personName(split?.paidBy)} · your share</span>:split?<span className="sw-tag"><Users size={11}/>Split with {splitWith}</span>:settlement?<span className="sw-tag is-pos"><Check size={11}/>Settlement · {personName(settlement.personId)}</span>:null;
    return <div className={'sw-row'+(selected?' is-selected':'')} key={t.id}>
      {selectable&&<input type="checkbox" className="sw-col-check" aria-label={'Select '+(t.description||'transaction')} checked={selected} onChange={()=>toggleTransactionSelection(t.id)}/>}
      <CategoryIcon category={t.category} type={t.type} size={34}/>
      <div className="sw-row-copy"><b>{t.description||t.payee||'Transaction'}</b><span><i className="only-mobile">{isIncome?'Received':(t.category||'Other')}{meta||tag?' · ':''}</i>{meta}{meta&&tag?' ':''}{tag}{!meta&&!tag&&<i className="is-desktop">{isIncome?'Received':'Payment'}</i>}</span></div>
      <div className="sw-col-cat"><CategoryPill category={t.category||'Other'}/></div>
      <div className="sw-col-amt"><span className={'sw-amount'+(isIncome?' is-in':'')+(settlement?' is-muted':'')}>{isIncome?'+':''}{money(shown)}</span>{split&&!t.virtual&&<small className="sw-run">of {money(full)}</small>}</div>
      <div className="sw-menu-wrap sw-col-act">
        {!t.virtual&&<button type="button" className="sw-icon-btn" aria-label={'Actions for '+(t.description||'transaction')} aria-expanded={openTransactionMenuId===t.id} onClick={()=>setOpenTransactionMenuId(id=>id===t.id?null:t.id)}><MoreHorizontal size={18}/></button>}
        {t.virtual&&<button type="button" className="sw-icon-btn" aria-label={'Edit split '+(t.description||'')} onClick={()=>setSplitDraft({split})}><Pencil size={15}/></button>}
        {openTransactionMenuId===t.id&&<><button type="button" className="sw-menu-scrim" aria-label="Close menu" onClick={()=>setOpenTransactionMenuId(null)}/><div className="sw-menu" role="menu">
          {!isIncome&&!settlement&&<button type="button" role="menuitem" onClick={()=>{setOpenTransactionMenuId(null);setSplitDraft(split?{split,transaction:t}:{transaction:t});}}><Users size={15}/>{split?'Edit split':'Split…'}</button>}
          <button type="button" role="menuitem" onClick={()=>{setOpenTransactionMenuId(null);openEditTransaction(t);}}><Pencil size={15}/>Edit</button>
          <button type="button" role="menuitem" className="is-danger" onClick={()=>{setOpenTransactionMenuId(null);setDeleteTarget(t);}}><Trash2 size={15}/>Delete</button></div></>}
      </div>
    </div>;
  }
  const emptyList=(title,text,action)=><div className="sw-empty"><span className="sw-empty-icon"><ReceiptText size={24}/></span><h3>{title}</h3><p>{text}</p>{action}</div>;

  if(authChecked&&!user)return <AuthScreen setupRequired={setupRequired} notice={error} onSignedIn={u=>{setUser(u);setError('');setSetupRequired(false);setActiveScreen('dashboard');refresh();}}/>;

  return <div className="sw-app">
    <a className="sw-skip" href="#main-content">Skip to main content</a>
    <aside className="sw-sidebar" aria-label="Primary navigation">
      <div className="sw-brand"><span className="sw-brand-mark"><Wallet size={17}/></span><b>Spendwise</b></div>
      {navItems.map(navButton)}
      <div className="sw-sidebar-spacer"/>
      {utilityItems.map(([key,label,Icon])=>navButton([key,label,Icon,null]))}
      <div className="sw-account">
        {user?<><button type="button" className={'sw-account-link'+(screen==='account'?' is-active':'')} onClick={()=>navigate('account')} aria-label="Account"><span className="sw-avatar">{String(user.name||user.email||'U').slice(0,1).toUpperCase()}</span><span className="sw-account-copy"><b>{user.name||user.email}</b><span className={'sw-sync'+(syncing?' is-busy':'')}>{syncing?<RefreshCw size={12} className="spin"/>:<ShieldCheck size={12}/>}{syncing?'Saving…':'Saved'}</span></span></button><button type="button" className="sw-icon-btn" onClick={refresh} aria-label="Refresh data"><RefreshCw size={16} className={syncing?'spin':''}/></button></>:<span className="muted" style={{fontSize:13,padding:'0 6px'}}>Checking your session…</span>}
      </div>
    </aside>

    <main id="main-content" className="sw-main">
      <div className="sw-mobile-top">
        <div className="sw-brand"><span className="sw-brand-mark"><Wallet size={17}/></span><b>Spendwise</b></div>
        {user&&<button type="button" className="sw-icon-btn is-bordered" onClick={refresh} aria-label="Refresh data"><RefreshCw size={18} className={syncing?'spin':''}/></button>}
      </div>
      <div className="sw-content">
        {error&&<div className="sw-notice" role="status"><span>{error}</span><button type="button" className="sw-icon-btn" aria-label="Dismiss message" onClick={()=>setError('')}><X size={16}/></button></div>}
        {user?.mustChangePassword&&screen!=='account'&&<div className="sw-notice" role="status"><KeyRound size={16}/><span>You’re using a temporary password. Pick your own in Account.</span><button type="button" className="sw-btn sw-btn-sm" onClick={()=>navigate('account')}>Change password</button></div>}

        {/* ── Overview ───────────────────────────────────────── */}
        {screen==='dashboard'&&<>
          <PageHeader title="Overview" subtitle={`${dashboardRangeLabel} · ${dashboardPeriodFiltered.length.toLocaleString('en-IN')} transactions${dashboardFilterCount?' · filtered':''}`}>
            <div className="sw-seg" role="group" aria-label="Overview period">{[['1','1M'],['3','3M'],['6','6M'],['12','1Y'],['all','All']].map(([v,l])=><button type="button" key={v} className={dashboardPeriod===v?'is-on':''} aria-pressed={dashboardPeriod===v} onClick={()=>{setDashboardPeriod(v);setDashboardSelectedMonth(null);}}>{l}</button>)}</div>
            <button type="button" className={'sw-chip'+(dashboardFilterCount?' is-on':'')} style={{height:40}} onClick={()=>setDashboardFilterOpen(true)}><SlidersHorizontal size={15}/>Filter{dashboardFilterCount?` · ${dashboardFilterCount}`:''}</button>
            <button type="button" className="sw-btn is-desktop" onClick={openAddTransaction}><Plus size={16}/>Add transaction</button>
          </PageHeader>
          {dashboardFilterCount>0&&<div className="sw-chips" aria-label="Active filters">
            {dashboardCategory!=='all'&&<button type="button" className="sw-chip" aria-label={'Remove filter '+dashboardCategory} onClick={()=>{setDashboardCategory('all');setDashboardSelectedMonth(null);}}>{dashboardCategory}<X size={13}/></button>}
            {dashboardFamilyMemberFilter!=='all'&&<button type="button" className="sw-chip" aria-label="Remove family member filter" onClick={()=>setDashboardFamilyMemberFilter('all')}>{familyMembers.find(p=>p.id===dashboardFamilyMemberFilter)?.name||'Family member'}<X size={13}/></button>}
            {dashboardGroupName&&<button type="button" className="sw-chip" aria-label={'Remove filter '+dashboardGroupName} onClick={()=>{setDashboardGroupFilter('all');setDashboardSelectedMonth(null);}}><Layers size={13}/>{dashboardGroupName}<X size={13}/></button>}
            {dashboardMonthLabel&&<button type="button" className="sw-chip" aria-label={'Remove month filter '+dashboardMonthLabel} onClick={()=>setDashboardMonthFilter('all')}>{dashboardMonthLabel}<X size={13}/></button>}
            {dashboardTextFilter.trim()&&<button type="button" className="sw-chip" aria-label="Remove text filter" onClick={()=>setDashboardTextFilter('')}>“{dashboardTextFilter.trim()}”<X size={13}/></button>}
          </div>}
          <section className="sw-stats" aria-label="Summary">
            <Stat hero label="Spent" value={money(dashboardSpent)} note={`≈ ${money(dashboardAverage)} a month`}/>
            <Stat label="Received" value={money(dashboardReceived)} tone="pos" note="Refunds and credits"/>
            <Stat label="Net" value={(dashboardReceived-dashboardSpent<0?'−':'+')+money(Math.abs(dashboardReceived-dashboardSpent))} tone={dashboardReceived-dashboardSpent<0?'neg':'pos'} note={dashboardReceived-dashboardSpent<0?'Spent more than received':'Received more than spent'}/>
            <Stat label="Needs review" value={otherTransactions.length.toLocaleString('en-IN')} note={<>{otherTransactions.length?'Sort uncategorised':'All sorted'}<ChevronRight size={13}/></>} onClick={()=>navigate('mapping')}/>
          </section>
          <div className="sw-grid-2">
            <section className="sw-card sw-card-pad is-main">
              <div className="sw-card-head"><h2>Monthly spending</h2><span className="muted">{monthlyBars.highest?`${monthlyBars.highest.label} was the highest`:'No spending yet'}</span></div>
              <div className="sw-bars" role="group" aria-label="Monthly spending">{monthlyBars.months.map((m,i)=>{const on=dashboardSelectedMonth?m.key===dashboardSelectedMonth:i===monthlyBars.months.length-1;return <button type="button" key={m.key} className={'sw-bar-col'+(on?' is-on':'')} aria-label={`${m.long}: ${money(m.total)}`} aria-pressed={m.key===dashboardSelectedMonth} onClick={()=>setDashboardSelectedMonth(k=>k===m.key?null:m.key)}>{m.total>0&&<em title={`${money(m.total)} · ${m.change===null?'No prior month data':`${m.change>0?'+':''}${m.change.toFixed(1)}% vs previous month`}`}>{m.total>=1000?'₹'+(m.total/1000).toFixed(1)+'K':money(m.total)}{m.change!==null&&<small style={{display:'block',fontSize:9,color:m.change>0?'var(--neg)':m.change<0?'var(--pos)':'var(--muted)'}}>{m.change>0?'+':''}{m.change.toFixed(0)}%</small>}</em>}<i style={{height:`${(m.total/monthlyBars.max)*86}%`}}/></button>;})}</div>
              <div className="sw-bar-labels" aria-hidden="true">{monthlyBars.months.map(m=><span key={m.key}>{m.label}</span>)}</div>
              <p className="sw-chart-note">{selectedBar?<><b>{selectedBar.long}:</b> {money(selectedBar.total)}{Object.entries(selectedBar.byCategory).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([c,v])=>` · ${c} ${money(v)}`).join('')}</>:'Tap a month to see where the money went.'}</p>
            </section>
            <section className="sw-card sw-card-pad is-side">
              <div className="sw-card-head" style={{marginBottom:0}}><h2>{dashboardCategory!=='all'?'Subcategory breakdown':'Top categories'}</h2><button type="button" className="sw-btn-ghost sw-btn-sm" onClick={()=>navigate('categories')}>See all</button></div>
              {dashboardTopCategories.length?<div className="sw-bar-list">{dashboardTopCategories.map(c=><BarRow key={c.name} category={c.name} value={c.value} percent={c.percent} change={c.change} width={(c.value/dashboardTopCategories[0].value)*100}/>)}</div>:<p className="muted">Category totals appear once you add spending.</p>}
            </section>
          </div>
          <div className="sw-grid-2">
            <section className="sw-card sw-list is-main">
              <div className="sw-list-head"><h2>Recent transactions</h2><button type="button" className="sw-btn-ghost sw-btn-sm" onClick={()=>navigate('transactions')}>View all</button></div>
              {dashboardRecent.length?dashboardRecent.map(t=>renderTxRow(t)):emptyList('Nothing here yet','Add a transaction or import your PhonePe CSV to get started.',<button type="button" className="sw-btn-2" onClick={()=>navigate('import')}><Upload size={15}/>Import CSV</button>)}
            </section>
            <div className="is-side">
              <button type="button" className="sw-card sw-card-pad" style={{textAlign:'left',display:'flex',flexDirection:'column',gap:12}} onClick={()=>navigate('groups')}>
                <span className="sw-card-head" style={{margin:0,width:'100%'}}><h2>Splits</h2><span className="muted">{(data.people||[]).length} {(data.people||[]).length===1?'person':'people'}</span></span>
                <span><span className="muted" style={{fontSize:12,fontWeight:500}}>{splitBalances.net>=0?'Overall, you’re owed':'Overall, you owe'}</span><strong style={{display:'block',fontSize:24,fontWeight:700}} className={splitBalances.net<0?'neg':'pos'}>{money(Math.abs(splitBalances.net))}</strong></span>
              </button>
              {familyMembers.length>0&&<section className="sw-card sw-card-pad" style={{marginTop:14}}><div className="sw-card-head"><h2>Expenses by family member</h2><span className="muted">Allocated shares · {dashboardRangeLabel}</span></div><div className="sw-bar-list">{familyMembers.map(member=>{const amount=dashboardExpenses.reduce((sum,t)=>sum+familyMemberAllocation(t,member.id),0);const previous=dashboardPreviousExpenses.reduce((sum,t)=>sum+familyMemberAllocation(t,member.id),0);const change=percentageChange(amount,previous);return amount>0?<div className="sw-bar-row" key={member.id}><div className="sw-bar-body"><div className="sw-bar-top"><span>{member.name}</span><span><b>{money(amount)}</b><small style={{marginLeft:7,color:change===null?'var(--muted)':change>0?'var(--neg)':change<0?'var(--pos)':'var(--muted)'}}>{change===null?'No prior data':`${change>0?'+':''}${change.toFixed(1)}% vs prior period`}</small></span></div><div className="sw-track"><i style={{width:`${dashboardSpent?Math.min(100,amount/dashboardSpent*100):0}%`}}/></div></div></div>:null;})}</div></section>}
              {aiEnabled&&<section className="sw-card-pad" style={{borderRadius:14,background:'var(--accent-soft)',display:'flex',flexDirection:'column',gap:12}}>
                <b style={{display:'flex',alignItems:'center',gap:8,color:'var(--accent-ink)',fontSize:14}}><Sparkles size={17}/>Ask AI</b>
                <p style={{fontSize:14,lineHeight:1.5,color:'#1E1B4B'}}>Ask about your spending in plain words, like “Where did my money go last month?”</p>
                <button type="button" className="sw-btn sw-btn-sm" style={{alignSelf:'flex-start'}} onClick={()=>navigate('agent')}>Ask a question</button>
              </section>}
            </div>
          </div>
        </>}

        {/* ── Transactions ───────────────────────────────────── */}
        {screen==='transactions'&&<>
          <PageHeader title="Transactions" subtitle={`${filtered.length.toLocaleString('en-IN')} transactions · ${money(transactionSummary.expenses)} spent · ${money(transactionSummary.income)} received`}>
            <button type="button" className={'sw-btn-2 only-mobile-flex'+(selectMode?' is-on':'')} aria-pressed={selectMode} onClick={()=>{setSelectMode(v=>!v);setSelectedTransactionIds([]);}}><ListChecks size={16}/>{selectMode?'Done':'Select'}</button>
            <button type="button" className="sw-btn-2" onClick={exportCsv}><Download size={16}/><span className="is-desktop">Export</span><span className="sr-only">Export</span></button>
            <button type="button" className="sw-btn-2 is-desktop" onClick={()=>navigate('import')}><Upload size={16}/>Import</button>
            <button type="button" className="sw-btn is-desktop" onClick={openAddTransaction}><Plus size={16}/>Add transaction</button>
          </PageHeader>
          <div className="sw-toolbar">
            <label className="sw-search"><Search size={16}/><input className="sw-input" type="search" aria-label="Search transactions" placeholder="Search payee, description or category" value={query} onChange={e=>setQuery(e.target.value)}/></label>
            <div className="sw-filter-chips">
              <ChipSelect label="Filter by month" value={month} onChange={setMonth} on={month!=='all'} options={[['all','All months'],...months.filter(m=>m!=='all').map(m=>[m,m])]}/>
              <ChipSelect label="Filter by category" value={categoryFilter} onChange={value=>{setCategoryFilter(value);setSubcategoryFilter('all');}} on={categoryFilter!=='all'} options={[['all','All categories'],...categoryOptions.map(c=>[c,c])]}/>
              <ChipSelect label="Filter by subcategory" value={subcategoryFilter} onChange={setSubcategoryFilter} on={subcategoryFilter!=='all'} options={[['all','All subcategories'],...subcategoryFilterOptions(categoryFilter).map(c=>[c,c])]}/>
              <div className="sw-seg" role="group" aria-label="Transaction type">{[['all','All'],['expense','Spent'],['income','Received']].map(([v,l])=><button type="button" key={v} className={typeFilter===v?'is-on':''} aria-pressed={typeFilter===v} onClick={()=>setTypeFilter(v)}>{l}</button>)}</div>
              <button type="button" className={'sw-chip'+(advancedFilterCount?' is-on':'')} aria-expanded={showAdvancedTransactionFilters} onClick={()=>setShowAdvancedTransactionFilters(v=>!v)}><SlidersHorizontal size={14}/>More filters{advancedFilterCount?` · ${advancedFilterCount}`:''}</button>
              {activeFilterCount>0&&<button type="button" className="sw-btn-ghost sw-btn-sm" onClick={clearTransactionFilters}>Clear all</button>}
              <div className="sw-seg is-desktop" role="group" aria-label="Layout" style={{marginLeft:'auto'}}><button type="button" className={transactionView!=='classic'?'is-on':''} aria-pressed={transactionView!=='classic'} onClick={()=>{setTransactionView('redesigned');try{localStorage.setItem('spendwise.transactionView','redesigned');}catch{}}}><ListIcon size={14} style={{verticalAlign:'-2px'}}/> List</button><button type="button" className={transactionView==='classic'?'is-on':''} aria-pressed={transactionView==='classic'} onClick={()=>{setTransactionView('classic');try{localStorage.setItem('spendwise.transactionView','classic');}catch{}}}><Table2 size={14} style={{verticalAlign:'-2px'}}/> Table</button></div>
            </div>
          </div>
          {showAdvancedTransactionFilters&&<section className="sw-card sw-filter-panel" aria-label="More filters">
            <label className="sw-field">From<input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/></label>
            <label className="sw-field">To<input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)}/></label>
            <label className="sw-field">Minimum amount (₹)<input type="number" min="0" placeholder="Any" value={minAmount} onChange={e=>setMinAmount(e.target.value)}/></label>
            <label className="sw-field">Maximum amount (₹)<input type="number" min="0" placeholder="Any" value={maxAmount} onChange={e=>setMaxAmount(e.target.value)}/></label>
          </section>}
          {selectedTransactionIds.length>0&&<div className="sw-selection" role="region" aria-label="Selection"><b>{selectedTransactionIds.length} selected</b><span>{money(selectedTotal)}</span><span className="grow"/><button type="button" className="sw-btn-2" onClick={openGroupDialog}><Layers size={14}/>Add to group</button><button type="button" className="sw-icon-btn" aria-label="Clear selection" onClick={()=>setSelectedTransactionIds([])}><X size={16}/></button></div>}
          {filtered.length?<section className={'sw-card sw-list'+(selectMode?' is-selecting':'')}>
            {transactionView==='classic'?<div style={{padding:12}}>
              <div style={{display:'flex',justifyContent:'flex-end',marginBottom:10}} className="sw-columns">
                <button type="button" className="sw-btn-2 sw-btn-sm" aria-expanded={showColumnPicker} onClick={()=>setShowColumnPicker(v=>!v)}><SlidersHorizontal size={14}/>Columns</button>
                {showColumnPicker&&<><button type="button" className="sw-menu-scrim" aria-label="Close column options" onClick={()=>setShowColumnPicker(false)}/><div className="sw-columns-menu"><div className="row"><button type="button" className="sw-btn-2 sw-btn-sm" onClick={()=>setAllTransactionColumnsVisible(true)}>Show all</button><button type="button" className="sw-btn-2 sw-btn-sm" onClick={()=>setAllTransactionColumnsVisible(false)}>Hide all</button></div>{transactionColumnOptions.filter(c=>!['actions','select'].includes(c.key)).map(c=><label className="column-picker-option" key={c.key}><input type="checkbox" checked={columnVisibility[c.key]??true} onChange={e=>setTransactionColumnVisible(c.key,e.target.checked)}/>{c.label}</label>)}</div></>}
              </div>
              <div className="ag-theme-quartz sw-grid"><AgGridReact theme="legacy" rowData={transactionPageRows} columnDefs={transactionPageColumns} defaultColDef={{sortable:true,filter:true,resizable:true}} rowHeight={48} headerHeight={44} suppressCellFocus enableCellTextSelection domLayout="autoHeight" onGridReady={params=>{setTransactionGridApi(params.api);applyTransactionColumnPreferences(params.api);updateGridAggregate(params.api);}} onFilterChanged={params=>updateGridAggregate(params.api)}/></div>
            </div>:<>
              <div className="sw-list-cols"><input type="checkbox" className="sw-col-check" aria-label="Select all transactions on this page" checked={transactionPageRows.length>0&&transactionPageRows.every(t=>selectedTransactionIds.includes(t.id))} onChange={e=>setSelectedTransactionIds(ids=>e.target.checked?[...new Set([...ids,...transactionPageRows.map(t=>t.id)])]:ids.filter(id=>!transactionPageRows.some(t=>t.id===id)))}/><span className="sw-col-icon"/><span style={{flex:1}}>Transaction</span><span className="sw-col-cat">Category</span><span className="sw-col-amt">Amount</span><span className="sw-col-act"/></div>
              {transactionMonthGroups.flatMap(g=>g.days).map(day=><React.Fragment key={day.date}><div className="sw-day"><span>{dayLabel(day.date)}</span><span>{day.total?money(day.total)+' spent':''}</span></div>{day.transactions.map(t=>renderTxRow(t,{selectable:true}))}</React.Fragment>)}
            </>}
            <div className="sw-list-foot"><span>Showing {(transactionPage-1)*transactionPageSize+1}–{Math.min(transactionPage*transactionPageSize,filtered.length)} of {filtered.length.toLocaleString('en-IN')} transactions</span><div className="sw-pager"><button type="button" className="sw-icon-btn is-bordered" aria-label="Previous page" disabled={transactionPage<=1} onClick={()=>setTransactionPage(p=>Math.max(1,p-1))}><ChevronLeft size={18}/></button><b>{transactionPage} / {transactionPageCount}</b><button type="button" className="sw-icon-btn is-bordered" aria-label="Next page" disabled={transactionPage>=transactionPageCount} onClick={()=>setTransactionPage(p=>Math.min(transactionPageCount,p+1))}><ChevronRight size={18}/></button></div></div>
          </section>:<section className="sw-card">{data.transactions.length?emptyList('No transactions found','Try changing or clearing your filters.',<button type="button" className="sw-btn-2" onClick={clearTransactionFilters}>Clear filters</button>):emptyList('No transactions yet','Add one by hand or import your PhonePe history.',<div className="sw-actions"><button type="button" className="sw-btn" onClick={openAddTransaction}><Plus size={16}/>Add transaction</button><button type="button" className="sw-btn-2" onClick={()=>navigate('import')}><Upload size={15}/>Import CSV</button></div>)}</section>}
        </>}

        {/* ── Groups ─────────────────────────────────────────── */}
        {screen==='groups'&&<>
          <PageHeader title="Splits" subtitle="Shared costs with family and friends. Your spending counts only your share.">
            {splitsTab==='people'?<button type="button" className="sw-btn" onClick={()=>setSplitDraft({})}><Plus size={16}/>Add shared expense</button>:<button type="button" className="sw-btn" onClick={()=>{navigate('transactions');setSelectMode(true);}}><Plus size={16}/>New group</button>}
          </PageHeader>
          <div className="sw-tabs" role="tablist"><button type="button" role="tab" aria-selected={splitsTab==='people'} className={splitsTab==='people'?'is-on':''} onClick={()=>setSplitsTab('people')}>People <span className="sw-count">{(data.people||[]).length}</span></button><button type="button" role="tab" aria-selected={splitsTab==='groups'} className={splitsTab==='groups'?'is-on':''} onClick={()=>setSplitsTab('groups')}>Groups <span className="sw-count">{expenseGroups.length}</span></button></div>
          {splitsTab==='people'&&<SplitsPeople data={data} save={save} money={money} shortDate={shortDate} Stat={Stat} onSplit={sp=>setSplitDraft({split:sp,transaction:sp.transactionId?data.transactions.find(t=>t.id===sp.transactionId):null})} onSettle={(person,balance,suggestion)=>setSettleDraft({person,balance,suggestion})} onAddShared={personId=>setSplitDraft({personId:typeof personId==='string'?personId:undefined})}/>}
          {splitsTab==='groups'&&<>
          <section className="sw-stats" aria-label="Group summary">
            <Stat hero label="Others owe you" value={money(groupSummary.collectible)} tone="pos" note="Estimate — not a split"/>
            <Stat label="You paid" value={money(groupSummary.paid)} note={`Across ${expenseGroups.length} groups`}/>
            <Stat label="Paid back to you" value={money(groupSummary.received)} tone="pos"/>
            <Stat label="You owe" value={money(groupSummary.payable)} tone={groupSummary.payable?'neg':undefined}/>
          </section>
          {selectedGroupId&&expenseGroups.some(g=>g.id===selectedGroupId)?(()=>{const group=expenseGroups.find(g=>g.id===selectedGroupId);const totals=groupTotals(group);return <section className="sw-card sw-detail">
            <button type="button" className="sw-btn-2 sw-btn-sm sw-back" onClick={()=>setSelectedGroupId(null)}><ArrowLeft size={15}/>All groups</button>
            <div className="sw-detail-head"><div className="sw-detail-title"><CategoryIcon category={group.category} size={44}/><div><h2>{group.name}</h2><p>{group.description||'Grouped transactions'} · {totals.members.length} records</p></div></div><CategoryPill category={group.category||'Other'}/></div>
            <div className="sw-tiles"><div className="sw-tile"><span>You paid</span><b>{money(totals.paid)}</b></div><div className="sw-tile"><span>Paid back</span><b className="pos">{money(totals.received)}</b></div><div className="sw-tile"><span>Net cost to you</span><b>{money(totals.net)}</b></div><div className="sw-tile"><span>{totals.balance>0?'Others owe you':totals.balance<0?'You owe':'Settled'}</span><b className={totals.balance<0?'neg':'pos'}>{money(Math.abs(totals.balance))}</b></div></div>
            <div className="sw-subhead"><h3>Transactions in this group</h3></div>
            <div className="sw-boxed">{totals.members.map(t=><div className="sw-row" key={t.id}><CategoryIcon category={t.category} type={t.type} size={34}/><div className="sw-row-copy"><b>{t.description||t.payee}</b><span>{shortDate(t.date)} · {t.type==='income'?'Money received':'Payment'}</span></div><span className={'sw-amount'+(t.type==='income'?' is-in':'')}>{t.type==='income'?'+':''}{money(t.amount)}</span><button type="button" className="sw-icon-btn" aria-label={'Remove '+(t.description||'transaction')+' from group'} onClick={()=>removeFromGroup(group.id,t.id)}><X size={16}/></button></div>)}</div>
          </section>;})():<div className="sw-cards">
            {expenseGroups.map(group=>{const totals=groupTotals(group);const pct=totals.paid?Math.round(totals.received/totals.paid*100):0;return <button type="button" className="sw-card sw-group-card" key={group.id} onClick={()=>setSelectedGroupId(group.id)}>
              <div className="sw-group-top"><CategoryIcon category={group.category} size={40}/><div><b>{group.name}</b><p>{group.description||group.category||'Related transactions'}</p></div></div>
              <div className="sw-group-net"><div><span>Net cost to you</span><strong>{money(totals.net)}</strong></div><em className={totals.balance<0?'neg':'pos'}>{totals.balance>0?`${money(totals.balance)} to collect`:totals.balance<0?`You owe ${money(-totals.balance)}`:'Settled'}</em></div>
              <div style={{display:'flex',flexDirection:'column',gap:6}}><div className="sw-track is-pos"><i style={{width:`${Math.max(2,Math.min(100,pct))}%`}}/></div><div className="sw-group-meta"><span>Paid {money(totals.paid)} · Back {money(totals.received)}</span><span>{pct}% recovered</span></div></div>
              <div className="sw-group-foot"><span>{totals.members.length} transactions</span><b>Open<ChevronRight size={14}/></b></div>
            </button>;})}
            <button type="button" className="sw-add-card" onClick={()=>{navigate('transactions');setSelectMode(true);}}><Plus size={22}/>New group<small className="muted" style={{fontWeight:400}}>Select transactions to group</small></button>
          </div>}
        </>}
        </>}

        {/* ── Advances ───────────────────────────────────────── */}
        {screen==='advances'&&<>
          <PageHeader title="Advances" subtitle="Deposits and staged payments for land or other assets — kept out of everyday spending."><button type="button" className="sw-btn" onClick={openAdvanceForm}><Plus size={16}/>New advance</button></PageHeader>
          <section className="sw-stats" aria-label="Advance summary">
            <Stat hero label="Paid so far" value={money(assetAdvances.reduce((n,a)=>n+advanceTotals(a).paid,0))} note={`${assetAdvances.length} ${assetAdvances.length===1?'deal':'deals'}`}/>
            <Stat label="Still to pay" value={money(assetAdvances.reduce((n,a)=>n+(advanceTotals(a).remaining??0),0))}/>
            <Stat label="Refunds" value={money(assetAdvances.reduce((n,a)=>n+advanceTotals(a).refunded,0))} tone="pos"/>
            <Stat label="Open deals" value={assetAdvances.filter(a=>!['Completed','Refunded'].includes(a.status)).length}/>
          </section>
          {showAdvanceForm&&<section className="sw-card sw-detail" aria-label="New advance">
            <div className="sw-dialog-head"><div><h3 style={{fontSize:18,fontWeight:600}}>New advance</h3><p className="muted" style={{fontSize:13,marginTop:4}}>Link payments you’ve already recorded. You can add more later.</p></div><button type="button" className="sw-icon-btn" aria-label="Close" onClick={()=>setShowAdvanceForm(false)}><X size={18}/></button></div>
            <form className="sw-form-grid" onSubmit={saveAssetAdvance}>
              <label className="sw-field">Name<input required maxLength="100" placeholder="e.g. Plot in Muzaffarpur" value={advanceForm.name} onChange={e=>setAdvanceForm(v=>({...v,name:e.target.value}))}/></label>
              <label className="sw-field">Asset type<select value={advanceForm.assetType} onChange={e=>setAdvanceForm(v=>({...v,assetType:e.target.value}))}>{['Land','Property','Vehicle','Equipment','Other asset'].map(x=><option key={x}>{x}</option>)}</select></label>
              <label className="sw-field">Location<input maxLength="160" placeholder="Village, plot or property" value={advanceForm.location} onChange={e=>setAdvanceForm(v=>({...v,location:e.target.value}))}/></label>
              <label className="sw-field">Seller<input maxLength="120" placeholder="Seller or broker" value={advanceForm.seller} onChange={e=>setAdvanceForm(v=>({...v,seller:e.target.value}))}/></label>
              <label className="sw-field"><span>Deal value (₹) <em>optional</em></span><input type="number" min="0" step="0.01" value={advanceForm.expectedValue} onChange={e=>setAdvanceForm(v=>({...v,expectedValue:e.target.value}))}/></label>
              <label className="sw-field">Expected settlement<input type="date" value={advanceForm.expectedDate} onChange={e=>setAdvanceForm(v=>({...v,expectedDate:e.target.value}))}/></label>
              <label className="sw-field is-wide">Notes<textarea rows="2" value={advanceForm.notes} onChange={e=>setAdvanceForm(v=>({...v,notes:e.target.value}))} placeholder="Agreement, next instalment, registration…"/></label>
              <div className="is-wide" style={{display:'flex',flexDirection:'column',gap:10}}>
                <div className="sw-subhead"><h3>Link payments</h3><span className="muted" style={{fontSize:13}}>{advanceTransactionIds.length} selected</span></div>
                <label className="sw-search"><Search size={16}/><input className="sw-input" type="search" aria-label="Search payments to link" placeholder="Search description, payee or category" value={advanceSearch} onChange={e=>setAdvanceSearch(e.target.value)}/></label>
                <div className="sw-pick-list">{data.transactions.filter(t=>!assetAdvances.some(a=>(a.transactionIds||[]).includes(t.id))).filter(t=>`${t.description||''} ${t.payee||''} ${t.category||''}`.toLowerCase().includes(advanceSearch.toLowerCase())).slice(0,100).map(t=><label className="sw-row" key={t.id}><input type="checkbox" checked={advanceTransactionIds.includes(t.id)} onChange={e=>setAdvanceTransactionIds(ids=>e.target.checked?[...ids,t.id]:ids.filter(id=>id!==t.id))}/><div className="sw-row-copy"><b>{t.description||t.payee||'Transaction'}</b><span>{shortDate(t.date)} · {t.type==='income'?'Money received':'Payment'} · {t.category||'Other'}</span></div><span className={'sw-amount'+(t.type==='income'?' is-in':'')}>{money(t.amount)}</span></label>)}</div>
              </div>
              <div className="is-wide sw-dialog-actions"><button type="button" className="sw-btn-2" onClick={()=>setShowAdvanceForm(false)}>Cancel</button><button type="submit" className="sw-btn" disabled={!advanceTransactionIds.length}>Create advance</button></div>
            </form>
          </section>}
          {selectedAdvanceId&&assetAdvances.some(a=>a.id===selectedAdvanceId)?(()=>{const advance=assetAdvances.find(a=>a.id===selectedAdvanceId);const totals=advanceTotals(advance);const linked=new Set(assetAdvances.flatMap(a=>a.transactionIds||[]));const available=data.transactions.filter(t=>!linked.has(t.id)).filter(t=>`${t.description||''} ${t.payee||''} ${t.category||''}`.toLowerCase().includes(advanceSearch.toLowerCase()));const pct=totals.expectedValue>0?Math.min(100,Math.max(0,totals.netPaid/totals.expectedValue*100)):0;return <section className="sw-card sw-detail">
            <button type="button" className="sw-btn-2 sw-btn-sm sw-back" onClick={()=>{setSelectedAdvanceId(null);setAdvanceTransactionIds([]);setAdvanceSearch('');}}><ArrowLeft size={15}/>All advances</button>
            <div className="sw-detail-head"><div className="sw-detail-title"><span className="sw-cat-icon" style={{width:48,height:48,background:'#E0ECFF',color:'#1D4ED8',borderRadius:12}}><Landmark size={22}/></span><div><h2>{advance.name}</h2><p>{[advance.assetType,advance.location,advance.seller&&`Seller: ${advance.seller}`].filter(Boolean).join(' · ')}</p></div></div><label className="sw-chip-select"><select aria-label="Advance status" value={advance.status||'In progress'} onChange={e=>updateAssetAdvance(advance.id,{status:e.target.value})}>{['Pending','In progress','Completed','Refunded','Disputed'].map(x=><option key={x}>{x}</option>)}</select><ChevronDown size={14}/></label></div>
            <div style={{display:'flex',flexDirection:'column',gap:8}}><div style={{display:'flex',justifyContent:'space-between',flexWrap:'wrap',gap:8,fontSize:14}}><span><b>{money(totals.netPaid)}</b> <span className="muted">paid{totals.expectedValue?` of ${money(totals.expectedValue)}`:''}</span></span>{advance.expectedDate&&<span className="muted">Expected by {shortDate(advance.expectedDate)}</span>}</div><div className="sw-track is-lg"><i style={{width:`${Math.max(totals.expectedValue?1:0,pct)}%`}}/></div></div>
            <div className="sw-tiles"><div className="sw-tile"><span>Deal value</span><b>{advance.expectedValue?money(advance.expectedValue):'—'}</b></div><div className="sw-tile"><span>Paid</span><b>{money(totals.paid)}</b></div><div className="sw-tile"><span>Refunded</span><b>{money(totals.refunded)}</b></div><div className="sw-tile"><span>Remaining</span><b>{totals.remaining===null?'—':money(totals.remaining)}</b></div></div>
            <div className="sw-subhead"><h3>Linked payments</h3></div>
            <div className="sw-boxed">{totals.members.length?totals.members.map(t=><div className="sw-row" key={t.id}><CategoryIcon category={t.category} type={t.type} size={34}/><div className="sw-row-copy"><b>{t.description||t.payee||'Transaction'}</b><span>{shortDate(t.date)} · {t.type==='income'?'Refund received':'Advance payment'}</span></div><span className={'sw-amount'+(t.type==='income'?' is-in':'')}>{t.type==='income'?'+':''}{money(t.amount)}</span><button type="button" className="sw-icon-btn" aria-label={'Unlink '+(t.description||'transaction')} onClick={()=>unlinkAdvanceTransaction(advance.id,t.id)}><X size={16}/></button></div>):<p className="muted" style={{padding:16}}>No linked payments.</p>}</div>
            <div className="sw-subhead"><h3>Link more payments or refunds</h3><button type="button" className="sw-btn sw-btn-sm" disabled={!advanceTransactionIds.length} onClick={()=>linkTransactionsToAdvance(advance.id)}>Link {advanceTransactionIds.length||''} selected</button></div>
            <label className="sw-search"><Search size={16}/><input className="sw-input" type="search" aria-label="Search unlinked transactions" placeholder="Search unlinked transactions" value={advanceSearch} onChange={e=>setAdvanceSearch(e.target.value)}/></label>
            <div className="sw-pick-list">{available.slice(0,100).map(t=><label className="sw-row" key={t.id}><input type="checkbox" checked={advanceTransactionIds.includes(t.id)} onChange={e=>setAdvanceTransactionIds(ids=>e.target.checked?[...ids,t.id]:ids.filter(id=>id!==t.id))}/><div className="sw-row-copy"><b>{t.description||t.payee||'Transaction'}</b><span>{shortDate(t.date)} · {t.type==='income'?'Money received':'Payment'}</span></div><span className="sw-amount">{money(t.amount)}</span></label>)}</div>
            {advance.notes&&<div className="sw-tile"><span>Notes</span><p style={{fontSize:14,lineHeight:1.5}}>{advance.notes}</p></div>}
          </section>;})():<div className="sw-cards">
            {assetAdvances.map(advance=>{const totals=advanceTotals(advance);const pct=totals.expectedValue>0?Math.min(100,Math.max(0,totals.netPaid/totals.expectedValue*100)):0;return <button type="button" className="sw-card sw-group-card" key={advance.id} onClick={()=>{setSelectedAdvanceId(advance.id);setAdvanceTransactionIds([]);setAdvanceSearch('');setShowAdvanceForm(false);}}>
              <div className="sw-group-top"><span className="sw-cat-icon" style={{width:40,height:40,background:'#E0ECFF',color:'#1D4ED8',borderRadius:11}}><Landmark size={19}/></span><div><b>{advance.name}</b><p>{[advance.assetType,advance.location||advance.seller].filter(Boolean).join(' · ')}</p></div><span className={'sw-status'+(['Completed'].includes(advance.status)?' is-done':'')}>{advance.status||'In progress'}</span></div>
              <div className="sw-group-net"><div><span>Paid so far</span><strong>{money(totals.netPaid)}</strong></div><em className="muted">{totals.remaining===null?'No deal value':`${money(totals.remaining)} to go`}</em></div>
              <div className="sw-track"><i style={{width:`${Math.max(totals.expectedValue?1:0,pct)}%`}}/></div>
              <div className="sw-group-foot"><span>{totals.members.length} linked payments</span><b>Open<ChevronRight size={14}/></b></div>
            </button>;})}
            {!assetAdvances.length&&!showAdvanceForm&&<button type="button" className="sw-add-card" onClick={openAdvanceForm}><Plus size={22}/>Track your first advance<small className="muted" style={{fontWeight:400}}>Link existing payments to a deal</small></button>}
          </div>}
        </>}

        {/* ── Import ─────────────────────────────────────────── */}
        {screen==='import'&&<>
          <PageHeader title="Import CSV" subtitle="Bring in your PhonePe statement. Nothing is saved until you confirm."/>
          <ol className="sw-steps" aria-label="Import steps">{['Choose file','Match columns','Review and import'].map((label,i)=><li key={label} className={importStep===i+1?'is-on':importStep>i+1?'is-done':''} aria-current={importStep===i+1?'step':undefined}><span>{importStep>i+1?<Check size={14}/>:i+1}</span>{label}</li>)}</ol>
          {!csvImport?<div className="sw-grid-2">
            <section className="sw-card sw-card-pad is-main">
              <div className={'sw-drop'+(dragOver?' is-over':'')} onDragOver={e=>{e.preventDefault();setDragOver(true);}} onDragLeave={()=>setDragOver(false)} onDrop={e=>{e.preventDefault();setDragOver(false);importCsv(e.dataTransfer.files?.[0]);}}>
                <span className="sw-empty-icon" style={{width:56,height:56}}><Upload size={26}/></span>
                <b>Drop your PhonePe CSV here</b><p>or</p>
                <label className="sw-btn sw-file-btn"><FileUp size={16}/>Choose CSV file<input type="file" accept=".csv,text/csv" aria-label="Choose CSV file" onChange={e=>{importCsv(e.target.files?.[0]);e.target.value='';}}/></label>
                <p style={{fontSize:12}}>Read in your browser · nothing is uploaded until you import</p>
              </div>
            </section>
            <section className="sw-card sw-card-pad is-side">
              <h2 style={{fontSize:15,fontWeight:600}}>What happens next</h2>
              <div className="sw-checklist"><div><Check size={18}/>We find the header row, even with PhonePe’s account lines on top.</div><div><Check size={18}/>Payees get categories from your saved rules.</div><div><Check size={18}/>Duplicates are flagged and left out by default.</div></div>
              <div className="sw-safe"><ShieldCheck size={16}/><span>Your file stays in this browser until you confirm the import.</span></div>
            </section>
          </div>:<section className="sw-card sw-mapper">
            <div className="sw-dialog-head"><div><h3>Map CSV columns and payee categories</h3><p className="muted" style={{fontSize:13,marginTop:4}}>{csvImport.fileName} · {csvImport.rows.length} rows · {csvImport.payees.length} payees</p></div><button type="button" className="sw-icon-btn" aria-label="Cancel import" onClick={()=>setCsvImport(null)}><X size={18}/></button></div>
            <div className="sw-form-grid">{[['date','Transaction date'],['amount','Amount'],['type','Transaction type'],['description','Description'],['payee','Paid to / Payee'],['reference','Reference / UTR'],['status','Status']].map(([k,label])=><label className="sw-field" key={k}>{label}{['date','amount','type'].includes(k)?' *':''}<select value={csvImport.mapping[k]||''} onChange={e=>updateCsvMapping(k,e.target.value)}><option value="">— Not mapped —</option>{csvImport.headers.map(h=><option key={h}>{h}</option>)}</select></label>)}</div>
            <div style={{display:'flex',flexDirection:'column',gap:10}}>
              <div className="sw-subhead"><h3>Payee categories</h3><span className="muted" style={{fontSize:13}}>Remembered for next time</span></div>
              <div className="sw-payee-list">{csvImport.payees.map(p=><div className="sw-payee-row" key={p}><span title={p}>{p}</span><select className="sw-input" aria-label={'Category for '+p} value={csvImport.payeeCategories[p]||'Other'} onChange={e=>updatePayeeCategory(p,e.target.value)}>{categoryOptions.map(c=><option key={c}>{c}</option>)}</select>{csvImport.payeeCategories[p]&&csvImport.payeeCategories[p]!=='Other'&&subcategoryOptions(csvImport.payeeCategories[p]).length>0&&<select className="sw-input" aria-label={'Subcategory for '+p} value={csvImport.payeeSubcategories?.[p]||''} onChange={e=>updatePayeeSubcategory(p,e.target.value)}><option value="">No subcategory</option>{subcategoryOptions(csvImport.payeeCategories[p]).map(s=><option key={s}>{s}</option>)}</select>}</div>)}</div>
            </div>
            {csvImport.preview&&<div style={{display:'flex',flexDirection:'column',gap:10}}>
              <div className="sw-subhead" style={{flexWrap:'wrap'}}><div><h3>Review</h3><p className="muted" style={{fontSize:13,marginTop:2}}>{csvImport.preview.length.toLocaleString('en-IN')} transactions · {csvImport.preview.filter(t=>!t.duplicate).length} new · {csvImport.preview.filter(t=>t.duplicate).length} duplicates · {csvImport.preview.filter(t=>t.included).length} selected</p></div><div className="sw-actions"><button type="button" className="sw-btn-2 sw-btn-sm" onClick={()=>setCsvImport(c=>({...c,preview:c.preview.map(t=>({...t,included:!t.duplicate}))}))}>New only</button><button type="button" className="sw-btn-2 sw-btn-sm" onClick={()=>setCsvImport(c=>({...c,preview:c.preview.map(t=>({...t,included:true}))}))}>Include all</button><button type="button" className="sw-btn-2 sw-btn-sm" onClick={()=>setCsvImport(c=>({...c,preview:c.preview.map(t=>({...t,included:false}))}))}>Exclude all</button><button type="button" className="sw-btn-2 sw-btn-sm" onClick={()=>setCsvImport(c=>({...c,preview:null}))}>Recheck</button></div></div>
              <div className="sw-table-wrap"><table><thead><tr><th>Include</th>{csvImport.headers.map(h=><th key={h}>{h}</th>)}<th>Category</th><th>Status</th></tr></thead><tbody>{csvImport.preview.map(t=><tr key={t.id} className={t.duplicate?'is-dup':''}><td><input aria-label={'Include transaction '+(t.rowIndex+1)} type="checkbox" checked={t.included} onChange={e=>setCsvImport(c=>({...c,preview:c.preview.map(x=>x.id===t.id?{...x,included:e.target.checked}:x)}))}/></td>{csvImport.headers.map(h=><td key={h}>{String(t.rawRow?.[h]??'')}</td>)}<td><select aria-label={'Category for '+t.description} value={t.category||'Other'} onChange={e=>setCsvImport(c=>({...c,preview:c.preview.map(x=>x.id===t.id?{...x,category:e.target.value,subcategory:''}:x)}))}>{categoryOptions.map(c=><option key={c} value={c}>{c}</option>)}</select></td><td><span className={t.duplicate?'sw-tag-dup':'sw-tag-new'}>{t.duplicate?'Duplicate':'New'}</span></td></tr>)}</tbody></table></div>
            </div>}
            <div className="sw-dialog-actions"><button type="button" className="sw-btn-2" onClick={()=>setCsvImport(null)}>Cancel</button><button type="button" className="sw-btn" onClick={confirmCsvImport}>{csvImport.preview?`Import ${csvImport.preview.filter(t=>t.included).length} selected`:'Check duplicates'}</button></div>
          </section>}
        </>}

        {/* ── Ask AI ─────────────────────────────────────────── */}
        {screen==='agent'&&!aiEnabled&&<><PageHeader title="Ask AI"/><section className="sw-card"><div className="sw-empty"><span className="sw-empty-icon"><Sparkles size={24}/></span><h3>Not available yet</h3><p>Ask AI isn’t turned on for your account.</p></div></section></>}
        {screen==='agent'&&aiEnabled&&<>
          <PageHeader title="Ask AI" subtitle="Ask about your transactions, months and groups. Read-only — it can’t change your data."><button type="button" className="sw-btn-2" onClick={()=>{setAgentMessages([]);setAgentError('');setAgentTools([]);}}><Plus size={16}/>New chat</button></PageHeader>
          <div className="sw-grid-2">
            <section className="sw-card sw-chat is-main" aria-label="Chat">
              <div className="sw-chat-body" aria-live="polite">
                {!agentMessages.length&&!agentLoading&&<div className="sw-chat-intro"><span className="sw-ai-mark" style={{width:40,height:40,borderRadius:12}}><Sparkles size={19}/></span><h2>How can I help with your money?</h2><p>I can search transactions, total up categories, compare months and look at your groups.</p></div>}
                {agentMessages.map((m,i)=>m.role==='user'?<div className="sw-msg-user" key={i}>{m.content}</div>:<div className="sw-msg-ai" key={i}><span className="sw-ai-mark"><Sparkles size={15}/></span><div>{m.content}</div></div>)}
                {agentLoading&&<div className="sw-msg-ai"><span className="sw-ai-mark"><Sparkles size={15}/></span><div className="sw-thinking"><RefreshCw size={14} className="spin"/>Checking your data…</div></div>}
                {!!agentTools.length&&<div className="sw-tools"><ShieldCheck size={13}/>Used:{agentTools.map(tool=><span key={tool}>{tool.replaceAll('_',' ')}</span>)}</div>}
                {agentError&&<div className="sw-error" role="alert">{agentError}</div>}
              </div>
              <div className="sw-composer">
                <div className="sw-chips">{[['Summarise my spending','Summarise my spending and cash flow.'],['Where does my money go?','Which categories cost me the most?'],['Monthly trend','Show my latest monthly spending trend.'],['Review my groups','List my expense groups and explain reimbursements.']].map(([label,q])=><button type="button" className="sw-chip" key={label} disabled={!user||agentLoading} onClick={()=>sendAgentMessage(q)}>{label}</button>)}</div>
                <form onSubmit={e=>{e.preventDefault();sendAgentMessage();}}>
                  <textarea className="sw-input" aria-label="Message to Spendwise AI" value={agentInput} onChange={e=>setAgentInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendAgentMessage();}}} placeholder={user?'Ask about your spending…':'Sign in to ask questions'} rows={1} maxLength={1500} disabled={!user||agentLoading}/>
                  <button className="sw-btn" type="submit" disabled={!user||agentLoading||!agentInput.trim()} style={{height:46}}><Send size={16}/>Send</button>
                </form>
              </div>
            </section>
            <div className="is-side">
              <section className="sw-card sw-card-pad" style={{display:'flex',flexDirection:'column',gap:12}}>
                <h2 style={{fontSize:15,fontWeight:600}}>Spending report</h2>
                <p className="muted" style={{fontSize:13,lineHeight:1.5}}>A short written review of the transactions that match your current filters, built from totals only.</p>
                <label className="sw-field"><span>Focus <em>optional</em></span><textarea rows={2} maxLength={500} value={insightQuestion} onChange={e=>setInsightQuestion(e.target.value)} placeholder="e.g. How can I save ₹5,000 next month?"/></label>
                <div className="sw-chips">{[['Where can I save?','Which categories should I focus on to reduce my expenses?'],['Trends','What changed in my spending month over month?'],['Unusual spends','What unusual patterns or potential overspending do you see?']].map(([l,q])=><button type="button" className={'sw-chip'+(insightQuestion===q?' is-on':'')} key={l} onClick={()=>setInsightQuestion(q)}>{l}</button>)}</div>
                <button type="button" className="sw-btn-2" onClick={()=>generateInsights()} disabled={insightLoading||!filtered.length}><Sparkles size={15}/>{insightLoading?'Writing report…':'Generate report'}</button>
                {insightError&&<div className="sw-error" role="alert">{insightError}</div>}
                {insightResult&&<div className="sw-report">{insightResult}</div>}
              </section>
              <div className="sw-safe"><ShieldCheck size={16}/><span>Reports send only totals. Chat answers may send the transactions needed to answer you to OpenAI.</span></div>
            </div>
          </div>
        </>}

        {/* ── Needs review ───────────────────────────────────── */}
        {screen==='mapping'&&(()=>{const groups=Object.values(otherTransactions.reduce((acc,t)=>{const key=String(t.description||'').trim()||'Unspecified description';if(!acc[key])acc[key]={description:key,count:0,total:0};acc[key].count++;acc[key].total+=Number(t.amount)||0;return acc;},{})).sort((a,b)=>b.total-a.total);const visible=groups.filter(g=>g.description.toLowerCase().includes(otherMappingSearch.trim().toLowerCase()));const pending=Object.values(otherCategoryChoices).filter(v=>v&&v!=='Other').length;const pick=(d,c)=>{setOtherCategoryChoices(x=>({...x,[d]:x[d]===c?'Other':c}));setOtherSubcategoryChoices(x=>({...x,[d]:''}));};return <>
          <PageHeader title="Needs review" subtitle={`${otherTransactions.length.toLocaleString('en-IN')} transactions are in Other. Pick a category once — it becomes a rule for every match.`}><button type="button" className="sw-btn" onClick={updateOtherMappings} disabled={!pending}><Check size={16}/>{pending?`Save ${pending} ${pending===1?'rule':'rules'}`:'Save rules'}</button></PageHeader>
          {groups.length>0&&<label className="sw-search" style={{flex:'none'}}><Search size={16}/><input className="sw-input" type="search" aria-label="Filter descriptions" placeholder="Filter descriptions or payees" value={otherMappingSearch} onChange={e=>setOtherMappingSearch(e.target.value)}/></label>}
          <section className="sw-card">
            {groups.length?(visible.length?visible.map(g=>{const chosen=otherCategoryChoices[g.description];const chosenReal=chosen&&chosen!=='Other'?chosen:'';return <div className="sw-review-row" key={g.description}>
              <div className="sw-review-copy"><b title={g.description}>{g.description}</b><span>{g.count} transaction{g.count===1?'':'s'}</span></div>
              <span className="sw-review-amt">{money(g.total)}</span>
              <div className="sw-review-picks" role="group" aria-label={'Category for '+g.description}>
                {quickCategories.map(c=><button type="button" key={c} className={'sw-chip'+(chosenReal===c?' is-on':'')} aria-pressed={chosenReal===c} onClick={()=>pick(g.description,c)}>{chosenReal===c&&<Check size={12}/>}{c}</button>)}
                <ChipSelect label={'More categories for '+g.description} on={!!chosenReal&&!quickCategories.includes(chosenReal)} value={chosenReal&&!quickCategories.includes(chosenReal)?chosenReal:''} onChange={v=>{setOtherCategoryChoices(x=>({...x,[g.description]:v||'Other'}));setOtherSubcategoryChoices(x=>({...x,[g.description]:''}));}} options={[['','More…'],...categoryOptions.filter(c=>c!=='Other'&&!quickCategories.includes(c)).map(c=>[c,c])]}/>
                {chosenReal&&subcategoryOptions(chosenReal).length>0&&<ChipSelect label={'Subcategory for '+g.description} on={!!otherSubcategoryChoices[g.description]} value={otherSubcategoryChoices[g.description]||''} onChange={v=>setOtherSubcategoryChoices(x=>({...x,[g.description]:v}))} options={[['','No subcategory'],...subcategoryOptions(chosenReal).map(s=>[s,s])]}/>}
              </div>
            </div>;}):<p className="muted" style={{padding:20}}>No descriptions match your filter.</p>):<div className="sw-empty"><span className="sw-empty-icon"><Check size={24}/></span><h3>All sorted</h3><p>Every transaction has a category. Nothing needs review.</p></div>}
            {groups.length>0&&<div className="sw-list-foot"><span>{visible.length} of {groups.length} descriptions</span>{pending>0&&<span>{pending} chosen</span>}</div>}
          </section>
        </>;})()}

        {/* ── Categories & rules ─────────────────────────────── */}
        {screen==='categories'&&<>
          <PageHeader title="Categories & rules" subtitle="Organise your spending and let Spendwise sort new transactions for you."/>
          <div className="sw-tabs" role="tablist"><button type="button" role="tab" aria-selected={categoriesTab==='categories'} className={categoriesTab==='categories'?'is-on':''} onClick={()=>setCategoriesTab('categories')}>Categories <span className="sw-count">{categoryOptions.length}</span></button><button type="button" role="tab" aria-selected={categoriesTab==='rules'} className={categoriesTab==='rules'?'is-on':''} onClick={()=>setCategoriesTab('rules')}>Rules <span className="sw-count">{(data.categoryMappings||[]).length}</span></button></div>
          {categoriesTab==='categories'&&<>
            <section className="sw-card sw-card-pad" style={{display:'flex',flexDirection:'column',gap:14}}>
              <form className="sw-inline-form" onSubmit={addCategory}><input className="sw-input" aria-label="New category name" value={newCategory} onChange={e=>setNewCategory(e.target.value)} placeholder="New category name" maxLength={40} required/><button className="sw-btn" type="submit"><Plus size={15}/>Add category</button></form>
              <form className="sw-inline-form" onSubmit={addSubcategory}><select className="sw-input" aria-label="Parent category" value={subcategoryCategory} onChange={e=>setSubcategoryCategory(e.target.value)}>{categoryOptions.filter(c=>c!=='Other').map(c=><option key={c}>{c}</option>)}</select><input className="sw-input" aria-label="New subcategory name" value={newSubcategory} onChange={e=>setNewSubcategory(e.target.value)} placeholder="New subcategory name" maxLength={40} required/><button className="sw-btn-2" type="submit"><Plus size={15}/>Add subcategory</button></form>
            </section>
            <section className="sw-card sw-list">
              <div className="sw-list-cols"><span className="sw-col-icon"/><span style={{flex:1}}>Category</span><span className="sw-col-amt is-desktop">Transactions</span><span className="sw-col-amt">Spent</span><span style={{width:72}}/></div>
              {categoryOptions.map(c=><div className="sw-row category-row" key={c}><CategoryIcon category={c} size={34}/><div className="sw-row-copy"><b>{c}</b>{subcategoryOptions(c).length?<div className="sw-sub-chips">{subcategoryOptions(c).map(s=><span className="sw-sub-chip" key={s}>{s}<button type="button" aria-label={'Delete subcategory '+s} onClick={()=>deleteSubcategory(c,s)}><X size={12}/></button></span>)}</div>:<span><i className="only-mobile">{(categoryStats[c]?.count||0)} transactions</i></span>}</div><span className="sw-col-amt muted is-desktop">{(categoryStats[c]?.count||0).toLocaleString('en-IN')}</span><span className="sw-col-amt sw-amount">{money(categoryStats[c]?.spent||0)}</span><button type="button" className="sw-btn-ghost sw-btn-sm" style={{color:'var(--neg)',width:72}} aria-label={'Delete category '+c} onClick={()=>{setCategoryToDelete(c);setReplacementCategory(categoryOptions.find(x=>x!==c)||'');}}>Delete</button></div>)}
            </section>
          </>}
          {categoriesTab==='rules'&&(()=>{const mappings=data.categoryMappings||[];const counts=new Map(mappings.map(m=>[m.id,0]));let covered=0;for(const t of data.transactions){const r=ruleFor(t,mappings);if(r){covered++;counts.set(r.id,(counts.get(r.id)||0)+1);}}const visible=mappings.filter(m=>(m.matchText||'').toLowerCase().includes(savedMappingSearch.trim().toLowerCase())&&(savedMappingCategory==='All'||m.category===savedMappingCategory)&&(savedMappingSubcategory==='All'||(m.subcategory||'')===savedMappingSubcategory));return <>
            <section className="sw-stats"><Stat label="Saved rules" value={mappings.length}/><Stat label="Transactions matched" value={covered.toLocaleString('en-IN')}/><Stat label="Categories used" value={new Set(mappings.map(m=>m.category)).size}/></section>
            <section className="sw-card sw-card-pad" style={{display:'flex',flexDirection:'column',gap:16,...(editingMappingId?{borderColor:'var(--accent-line)'}:{})}}>
              <div><h2 style={{fontSize:16,fontWeight:600}}>{editingMappingId?'Edit rule':'Add a rule'}</h2><p className="muted" style={{fontSize:13,marginTop:4}}>When a payee or description contains this text, use this category and subcategory. Matching history is updated too.</p></div>
              <form className="sw-form-grid rule-form" onSubmit={addMapping}>
                <label className="sw-field">Text to match<input placeholder="e.g. Zomato, Amazon, Rahul" value={mapping.payee} onChange={e=>setMapping({...mapping,payee:e.target.value})} required/></label>
                <label className="sw-field">Category<select value={mapping.category} onChange={e=>setMapping({...mapping,category:e.target.value,subcategory:''})}>{categoryOptions.map(c=><option key={c}>{c}</option>)}</select></label>
                <label className="sw-field"><span>Subcategory <em>optional</em></span><select value={mapping.subcategory} onChange={e=>setMapping({...mapping,subcategory:e.target.value})}><option value="">None</option>{subcategoryOptions(mapping.category).map(c=><option key={c}>{c}</option>)}</select></label>
                <label className="sw-field"><span>From <em>optional</em></span><input type="date" value={mapping.effectiveFrom} onChange={e=>setMapping({...mapping,effectiveFrom:e.target.value})}/></label>
                <label className="sw-field"><span>Until <em>optional</em></span><input type="date" value={mapping.effectiveTo} onChange={e=>setMapping({...mapping,effectiveTo:e.target.value})}/></label>
                <label className="sw-field"><span>Amount from (₹) <em>optional</em></span><input type="number" min="0" step="0.01" inputMode="decimal" placeholder="Any" value={mapping.minAmount} onChange={e=>setMapping({...mapping,minAmount:e.target.value})}/></label>
                <label className="sw-field"><span>Amount up to (₹) <em>optional</em></span><input type="number" min="0" step="0.01" inputMode="decimal" placeholder="Any" value={mapping.maxAmount} onChange={e=>setMapping({...mapping,maxAmount:e.target.value})}/></label>
                <div className="is-wide sw-dialog-actions" style={{justifyContent:'flex-start'}}><button className="sw-btn" type="submit"><Check size={16}/>{editingMappingId?'Update rule':'Save rule'}</button>{editingMappingId&&<button type="button" className="sw-btn-2" onClick={()=>{setEditingMappingId(null);setMapping(EMPTY_RULE);}}>Cancel</button>}<span className="muted" style={{fontSize:12}}>Leave dates and amounts empty to apply always. Amounts include both ends. If rules overlap, one with an amount range wins, then the latest start date.</span></div>
              </form>
            </section>
            <section className="sw-card sw-list">
              <div className="sw-list-head" style={{flexWrap:'wrap'}}><label className="sw-search"><Search size={16}/><input className="sw-input" type="search" aria-label="Search rules" placeholder="Search rules" value={savedMappingSearch} onChange={e=>setSavedMappingSearch(e.target.value)}/></label><ChipSelect label="Filter rules by category" value={savedMappingCategory} on={savedMappingCategory!=='All'} onChange={value=>{setSavedMappingCategory(value);setSavedMappingSubcategory('All');}} options={[['All','All categories'],...categoryOptions.map(c=>[c,c])]}/><ChipSelect label="Filter rules by subcategory" value={savedMappingSubcategory} on={savedMappingSubcategory!=='All'} onChange={setSavedMappingSubcategory} options={ [['All','All subcategories'],...subcategoryFilterOptions(savedMappingCategory==='All'?'all':savedMappingCategory).map(c=>[c,c])] }/></div>
              {visible.map(m=><div className={'sw-rule saved-rule'+(editingMappingId===m.id?' is-editing':'')} key={m.id}>
                <div className="sw-rule-copy"><div><span className="muted">If text has</span> <b>“{m.matchText}”</b></div><p><CategoryPill category={m.category}/>{m.subcategory&&<span>{m.subcategory}</span>}<span>{m.effectiveFrom||m.effectiveTo?`${m.effectiveFrom?shortDate(m.effectiveFrom):'Any time'} → ${m.effectiveTo?shortDate(m.effectiveTo):'ongoing'}`:'Any date'}</span>{describeAmountRange(m,money)&&<span className="sw-amount-chip">{describeAmountRange(m,money)}</span>}</p></div>
                <span className="sw-rule-count">Applies to {counts.get(m.id)}</span>
                <div className="sw-actions"><button type="button" className="sw-btn-2 sw-btn-sm" onClick={()=>editCategoryMapping(m)}><Pencil size={14}/>Edit</button><button type="button" className="sw-btn-2 sw-btn-sm" style={{color:'var(--neg)'}} onClick={()=>removeCategoryMapping(m.id)}>Remove</button></div>
              </div>)}
              {!visible.length&&<p className="muted" style={{padding:20}}>{mappings.length?'No rules match your search.':'No rules yet. Add one above, or sort items in Needs review.'}</p>}
              {!mappings.length&&Object.keys(data.rules||{}).length>0&&<p className="muted" style={{padding:'0 20px 20px',fontSize:13}}>You also have {Object.keys(data.rules).length} older payee rules. They still apply as a fallback.</p>}
            </section>
          </>;})()}
        </>}

        {screen==='family'&&<>
          <PageHeader title="Family members" subtitle="Manage the people you can tag on transactions."/>
          <section className="sw-card sw-card-pad">
            <form className="sw-inline-form" onSubmit={async e=>{e.preventDefault();const name=familyMemberDraft.trim();if(!name)return;if(familyMembers.some(m=>m.name.toLowerCase()===name.toLowerCase())){setError('A family member with that name already exists.');return;}const saved=await save({...data,familyMembers:[...familyMembers,{id:crypto.randomUUID(),name,createdAt:new Date().toISOString()}]});if(saved)setFamilyMemberDraft('');}}><input className="sw-input" aria-label="Family member name" placeholder="Enter a name, e.g. Mother" value={familyMemberDraft} onChange={e=>setFamilyMemberDraft(e.target.value)} maxLength={60} required/><button className="sw-btn" type="submit"><Plus size={15}/>Add member</button></form>
            {familyMembers.length?<div className="sw-bar-list" style={{marginTop:16}}>{familyMembers.map(member=><div className="sw-rule saved-rule" key={member.id}><div className="sw-rule-copy"><b>{member.name}</b><p className="muted">Tagged on {data.transactions.filter(t=>(t.familyMemberIds||[]).includes(member.id)).length} transactions</p></div><button type="button" className="sw-btn-2 sw-btn-sm" onClick={async()=>{if(!window.confirm(`Remove ${member.name} from family members? Existing transaction tags will be cleared.`))return;const transactions=data.transactions.map(t=>({...t,familyMemberIds:(t.familyMemberIds||[]).filter(id=>id!==member.id)}));await save({...data,familyMembers:familyMembers.filter(m=>m.id!==member.id),transactions});}}>Remove</button></div>)}</div>:<p className="muted" style={{marginTop:16}}>Add family members here, then tag them when recording an expense.</p>}
          </section>
        </>}

        {screen==='events'&&user&&<EventsPage PageHeader={PageHeader}/>}
        {screen==='account'&&user&&<AccountPage user={user} onUserChange={u=>setUser(u)} onLogout={logout} onImportGithub={importFromGithub} PageHeader={PageHeader}/>}

        <footer className="sw-footer">Spendwise · Your data is private to your account</footer>
      </div>
    </main>

    {/* ── Mobile navigation ─────────────────────────────────── */}
    {navOpen&&<><button type="button" className="sw-more-scrim" aria-label="Close menu" onClick={()=>setNavOpen(false)}/><nav className="sw-more-sheet" aria-label="More">
      {[['events','Events',Trophy,null],['advances','Advances',Landmark,assetAdvances.length||null],['mapping','Needs review',Inbox,otherTransactions.length||null],...(aiEnabled?[['agent','Ask AI',Sparkles,null]]:[]),['import','Import CSV',Upload,null],['categories','Categories & rules',Tags,null],['family','Family members',Users,null],['account','Account',CircleUser,null]].map(navButton)}
    </nav></>}
    <nav className="sw-bottom-nav" aria-label="Mobile navigation">
      <button type="button" className={screen==='dashboard'&&!navOpen?'is-active':''} aria-current={screen==='dashboard'?'page':undefined} onClick={()=>navigate('dashboard')}><LayoutGrid size={21}/>Home</button>
      <button type="button" className={screen==='transactions'&&!navOpen?'is-active':''} aria-current={screen==='transactions'?'page':undefined} onClick={()=>navigate('transactions')}><ReceiptText size={21}/>Activity</button>
      <button type="button" className="sw-fab" aria-label="Add transaction" onClick={openAddTransaction}><Plus size={24}/></button>
      <button type="button" className={screen==='groups'&&!navOpen?'is-active':''} aria-current={screen==='groups'?'page':undefined} onClick={()=>navigate('groups')}><Users size={21}/>Splits</button>
      <button type="button" className={navOpen||isMoreScreen?'is-active':''} aria-expanded={navOpen} onClick={()=>setNavOpen(v=>!v)}><MoreHorizontal size={21}/>More</button>
    </nav>

    {/* ── Dialogs ───────────────────────────────────────────── */}
    {dashboardFilterOpen&&<Dialog small title="Filter overview" subtitle="Applies to the Overview only" onClose={()=>setDashboardFilterOpen(false)}>
      <label className="sw-field">Search transactions<input type="search" placeholder="Description, payee or category" value={dashboardTextFilter} onChange={e=>setDashboardTextFilter(e.target.value)}/></label>
      <label className="sw-field">Month<select value={dashboardMonthFilter} onChange={e=>{setDashboardMonthFilter(e.target.value);setDashboardSelectedMonth(null);}}><option value="all">All months</option>{dashboardMonthOptions.map(key=><option key={key} value={key}>{new Date(`${key}-01T00:00:00`).toLocaleDateString('en-IN',{month:'long',year:'numeric'})}</option>)}</select></label>
      <label className="sw-field">Category<select value={dashboardCategory} onChange={e=>{setDashboardCategory(e.target.value);setDashboardSubcategory('all');setDashboardSelectedMonth(null);}}><option value="all">All categories</option>{categoryOptions.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
      <label className="sw-field">Subcategory<select value={dashboardSubcategory} onChange={e=>{setDashboardSubcategory(e.target.value);setDashboardSelectedMonth(null);}}><option value="all">All subcategories</option>{subcategoryFilterOptions(dashboardCategory).map(c=><option key={c} value={c}>{c}</option>)}</select></label>
      {familyMembers.length>0&&<label className="sw-field">Family member<select value={dashboardFamilyMemberFilter} onChange={e=>{setDashboardFamilyMemberFilter(e.target.value);setDashboardSelectedMonth(null);}}><option value="all">All family members</option>{familyMembers.map(member=><option key={member.id} value={member.id}>{member.name}</option>)}</select></label>}
      {expenseGroups.length>0&&<label className="sw-field">Group<select value={dashboardGroupFilter} onChange={e=>{setDashboardGroupFilter(e.target.value);setDashboardSelectedMonth(null);}}><option value="all">All transactions</option>{expenseGroups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
      <div className="sw-dialog-actions"><button type="button" className="sw-btn-2" disabled={!dashboardFilterCount} onClick={()=>{setDashboardTextFilter('');setDashboardMonthFilter('all');setDashboardCategory('all');setDashboardSubcategory('all');setDashboardFamilyMemberFilter('all');setDashboardGroupFilter('all');setDashboardSelectedMonth(null);}}>Clear</button><button type="button" className="sw-btn" onClick={()=>setDashboardFilterOpen(false)}>Show results</button></div>
    </Dialog>}
    {splitDraft&&<SplitDialog draft={splitDraft} data={data} save={save} money={money} categoryOptions={categoryOptions} subcategoryOptions={subcategoryOptions} Dialog={Dialog} onClose={()=>setSplitDraft(null)}/>}
    {settleDraft&&<SettleDialog person={settleDraft.person} balance={settleDraft.balance} suggestion={settleDraft.suggestion} data={data} save={save} money={money} Dialog={Dialog} onClose={()=>setSettleDraft(null)}/>}
    {showForm&&<Dialog title="Add transaction" onClose={()=>setShowForm(false)}>
      <form className="sw-form-grid" onSubmit={addTransaction}>
        <div className="sw-type-toggle is-wide" role="group" aria-label="Transaction type"><button type="button" className={form.type==='expense'?'is-on':''} aria-pressed={form.type==='expense'} onClick={()=>setForm({...form,type:'expense'})}>Spent</button><button type="button" className={form.type==='income'?'is-on':''} aria-pressed={form.type==='income'} onClick={()=>setForm({...form,type:'income'})}>Received</button></div>
        <label className="sw-field">Amount (₹)<input aria-label="Transaction amount in rupees" type="number" min="0.01" step="0.01" inputMode="decimal" required value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})}/></label>
        <label className="sw-field">Date<input type="date" aria-label="Transaction date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></label>
        <label className="sw-field is-wide">Description<input aria-label="Transaction description" placeholder="What was it for?" required value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
        <label className="sw-field is-wide"><span>Payee <em>optional</em></span><input aria-label="Payee or merchant" placeholder="Shop, person or service" value={form.payee} onChange={e=>setForm({...form,payee:e.target.value})}/></label>
        <label className="sw-field">Category<select value={form.category} onChange={e=>setForm({...form,category:e.target.value,subcategory:''})}>{categoryOptions.map(c=><option key={c}>{c}</option>)}</select></label>
        <label className="sw-field">Subcategory<select value={form.subcategory} onChange={e=>setForm({...form,subcategory:e.target.value})}><option value="">None</option>{subcategoryOptions(form.category).map(c=><option key={c}>{c}</option>)}</select></label>
        {form.type!=='income'&&<div className="sw-field is-wide"><span>Paid for <em>optional · split equally across selected members</em></span><div className="sw-family-picker">{familyMembers.length?familyMembers.map(member=><label className="sw-family-option" key={member.id}><input type="checkbox" checked={(form.familyMemberIds||[]).includes(member.id)} onChange={e=>setForm({...form,familyMemberIds:e.target.checked?[...new Set([...(form.familyMemberIds||[]),member.id])] : (form.familyMemberIds||[]).filter(id=>id!==member.id)})}/><span>${member.name}</span></label>):<span className="muted">No family members yet. Add them in Family members.</span>}</div></div>}
        <div className="is-wide sw-dialog-actions"><button type="button" className="sw-btn-2" onClick={()=>setShowForm(false)}>Cancel</button><button className="sw-btn" type="submit">Save transaction</button></div>
      </form>
    </Dialog>}
    {editTarget&&editForm&&<Dialog title="Edit transaction" onClose={()=>{setEditTarget(null);setEditForm(null);}}>
      <form className="sw-form-grid" onSubmit={saveEditedTransaction}>
        <div className="sw-type-toggle is-wide" role="group" aria-label="Transaction type"><button type="button" className={editForm.type!=='income'?'is-on':''} onClick={()=>setEditForm({...editForm,type:'expense'})}>Spent</button><button type="button" className={editForm.type==='income'?'is-on':''} onClick={()=>setEditForm({...editForm,type:'income'})}>Received</button></div>
        <label className="sw-field">Amount (₹)<input type="number" min="0.01" step="0.01" inputMode="decimal" required value={editForm.amount} onChange={e=>setEditForm({...editForm,amount:e.target.value})}/></label>
        <label className="sw-field">Date<input type="date" required value={editForm.date} onChange={e=>setEditForm({...editForm,date:e.target.value})}/></label>
        <label className="sw-field is-wide">Description<input required value={editForm.description} onChange={e=>setEditForm({...editForm,description:e.target.value})}/></label>
        <label className="sw-field is-wide">Payee<input value={editForm.payee} onChange={e=>setEditForm({...editForm,payee:e.target.value})}/></label>
        <label className="sw-field">Category<select value={editForm.category} onChange={e=>setEditForm({...editForm,category:e.target.value,subcategory:''})}>{categoryOptions.map(c=><option key={c}>{c}</option>)}</select></label>
        <label className="sw-field">Subcategory<select value={editForm.subcategory} onChange={e=>setEditForm({...editForm,subcategory:e.target.value})}><option value="">None</option>{subcategoryOptions(editForm.category).map(c=><option key={c}>{c}</option>)}</select></label>
        {editForm.type!=='income'&&<div className="sw-field is-wide"><span>Paid for <em>optional · split equally across selected members</em></span><div className="sw-family-picker">{familyMembers.length?familyMembers.map(member=><label className="sw-family-option" key={member.id}><input type="checkbox" checked={(editForm.familyMemberIds||[]).includes(member.id)} onChange={e=>setEditForm({...editForm,familyMemberIds:e.target.checked?[...new Set([...(editForm.familyMemberIds||[]),member.id])] : (editForm.familyMemberIds||[]).filter(id=>id!==member.id)})}/><span>${member.name}</span></label>):<span className="muted">No family members yet. Add them in Family members.</span>}</div></div>}
        <label className="sw-field">Reference / UTR<input value={editForm.reference} onChange={e=>setEditForm({...editForm,reference:e.target.value})}/></label>
        <label className="sw-field">Source<input value={editForm.source} onChange={e=>setEditForm({...editForm,source:e.target.value})}/></label>
        <div className="is-wide sw-dialog-actions"><button type="button" className="sw-btn-2" style={{marginRight:'auto',color:'var(--neg)'}} onClick={()=>{const t=editTarget;setEditTarget(null);setEditForm(null);setDeleteTarget(t);}}><Trash2 size={15}/>Delete</button><button type="button" className="sw-btn-2" onClick={()=>{setEditTarget(null);setEditForm(null);}}>Cancel</button><button type="submit" className="sw-btn" disabled={editSaving}>{editSaving?<><RefreshCw size={15} className="spin"/>Saving…</>:'Save changes'}</button></div>
      </form>
    </Dialog>}
    {deleteTarget&&<Dialog small title="Delete transaction?" onClose={()=>setDeleteTarget(null)}>
      <p className="body">This permanently removes <b>{deleteTarget.description||'this transaction'}</b> ({money(deleteTarget.amount)}) from your Spendwise data.</p>
      <div className="sw-dialog-actions"><button type="button" className="sw-btn-2" onClick={()=>setDeleteTarget(null)}>Cancel</button><button type="button" className="sw-btn is-danger" onClick={()=>deleteTransaction(deleteTarget)}><Trash2 size={15}/>Delete transaction</button></div>
    </Dialog>}
    {groupDialogOpen&&<Dialog title="Group transactions" subtitle={`${selectedTransactions.length} selected · ${money(selectedTotal)}`} onClose={()=>setGroupDialogOpen(false)}>
      <form className="sw-form-grid" onSubmit={saveTransactionGroup}>
        <label className="sw-field is-wide">Add to<select value={groupTargetId} onChange={e=>setGroupTargetId(e.target.value)}><option value="new">A new group</option>{expenseGroups.map(g=><option value={g.id} key={g.id}>{g.name}</option>)}</select></label>
        {groupTargetId==='new'&&<><label className="sw-field is-wide">Group name<input required maxLength="80" placeholder="e.g. Goa weekend" value={groupName} onChange={e=>setGroupName(e.target.value)}/></label><label className="sw-field">Category<select value={groupCategory} onChange={e=>setGroupCategory(e.target.value)}>{categoryOptions.map(c=><option key={c}>{c}</option>)}</select></label><label className="sw-field">Description (optional)<input maxLength="200" placeholder="What was it for?" value={groupDescription} onChange={e=>setGroupDescription(e.target.value)}/></label></>}
        <div className="is-wide sw-dialog-actions"><button type="button" className="sw-btn-2" onClick={()=>setGroupDialogOpen(false)}>Cancel</button><button type="submit" className="sw-btn">Save group</button></div>
      </form>
    </Dialog>}
    {categoryToDelete&&<Dialog small title={`Delete “${categoryToDelete}”?`} labelId="dlg-delete-category" onClose={()=>{setCategoryToDelete('');setReplacementCategory('');}}>
      <p className="body">{data.transactions.some(t=>t.category===categoryToDelete)?'This category has transactions. Pick where they should go — transactions and rules will be moved there.':'This category isn’t used, so it can be removed safely.'}</p>
      {(data.transactions.some(t=>t.category===categoryToDelete)||(data.categoryMappings||[]).some(m=>m.category===categoryToDelete)||Object.values(data.rules||{}).includes(categoryToDelete))&&<label className="sw-field">Move everything to<select value={replacementCategory} onChange={e=>setReplacementCategory(e.target.value)}><option value="">Choose a category</option>{categoryOptions.filter(c=>c!==categoryToDelete).map(c=><option key={c}>{c}</option>)}</select></label>}
      <div className="sw-dialog-actions"><button type="button" className="sw-btn-2" onClick={()=>{setCategoryToDelete('');setReplacementCategory('');}}>Cancel</button><button type="button" className="sw-btn is-danger" onClick={deleteCategory}>Delete and move</button></div>
    </Dialog>}
  </div>;
}
