// Category rules: "if the payee or description contains <text>, use <category> /
// <subcategory>", optionally limited to a date window and an amount range.
//
// When several rules match one transaction, the most specific wins:
//   1. a rule with an amount range beats one without,
//   2. then the latest start date,
//   3. then the longer match text.

const blank = v => v === undefined || v === null || v === '';
export const hasAmountRange = rule => !blank(rule?.minAmount) || !blank(rule?.maxAmount);
const transactionDate = t => t.date || t.transactionDate || '';

export function ruleMatches(rule, t) {
  if (!rule || rule.active === false || !rule.matchText) return false;
  const haystack = `${t.payee || ''} ${t.description || ''}`.toLowerCase();
  if (!haystack.includes(String(rule.matchText).toLowerCase())) return false;
  const date = transactionDate(t);
  if (rule.effectiveFrom && date < rule.effectiveFrom) return false;
  if (rule.effectiveTo && date > rule.effectiveTo) return false;
  const amount = Math.abs(Number(t.amount) || 0);
  if (!blank(rule.minAmount) && amount < Number(rule.minAmount)) return false;
  if (!blank(rule.maxAmount) && amount > Number(rule.maxAmount)) return false;
  return true;
}

export function ruleFor(t, rules) {
  let best = null;
  for (const rule of rules || []) {
    if (!ruleMatches(rule, t)) continue;
    if (!best) { best = rule; continue; }
    const byRange = Number(hasAmountRange(rule)) - Number(hasAmountRange(best));
    const byStart = String(rule.effectiveFrom || '').localeCompare(String(best.effectiveFrom || ''));
    const byLength = String(rule.matchText).length - String(best.matchText).length;
    if (byRange > 0 || (byRange === 0 && (byStart > 0 || (byStart === 0 && byLength > 0)))) best = rule;
  }
  return best;
}

/** Category and subcategory for a transaction: winning rule, else a legacy payee rule, else unchanged. */
export function classify(t, rules, legacyRules = {}) {
  const rule = ruleFor(t, rules);
  if (rule) return { category: rule.category, subcategory: rule.subcategory || '', rule };
  const haystack = `${t.payee || ''} ${t.description || ''}`.toLowerCase();
  const legacyKey = Object.keys(legacyRules || {}).find(k => k && haystack.includes(k.toLowerCase()));
  if (legacyKey) return { category: legacyRules[legacyKey], subcategory: '', rule: null };
  return { category: t.category || 'Other', subcategory: t.subcategory || '', rule: null };
}

export function describeAmountRange(rule, format) {
  const min = blank(rule.minAmount) ? null : Number(rule.minAmount);
  const max = blank(rule.maxAmount) ? null : Number(rule.maxAmount);
  if (min !== null && max !== null) return `${format(min)} – ${format(max)}`;
  if (min !== null) return `${format(min)} or more`;
  if (max !== null) return `Up to ${format(max)}`;
  return '';
}

/** Returns an error message, or '' when the rule is valid. */
export function validateRule(rule) {
  if (!String(rule.matchText || '').trim()) return 'Enter the text to match.';
  if (rule.effectiveFrom && rule.effectiveTo && rule.effectiveFrom > rule.effectiveTo) return 'Start date must be on or before end date.';
  for (const key of ['minAmount', 'maxAmount']) {
    if (!blank(rule[key]) && (!Number.isFinite(Number(rule[key])) || Number(rule[key]) < 0)) return 'Amounts must be zero or more.';
  }
  if (!blank(rule.minAmount) && !blank(rule.maxAmount) && Number(rule.minAmount) > Number(rule.maxAmount)) return 'The minimum amount must be less than or equal to the maximum.';
  return '';
}
