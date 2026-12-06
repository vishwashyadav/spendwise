import { json, configError, requireUser } from './_session.js';

const MODEL = 'gpt-4.1-mini';
const MAX_BODY = 24000;

export async function onRequestPost({ request, env }) {
  const problem = configError(env); if (problem) return problem;
  const user = await requireUser(request, env);
  if (!user) return json({ error: 'Please sign in to use AI insights.' }, 401);
  if (!user.ai_enabled) return json({ error: 'Ask AI isn’t available on your account yet.' }, 403);
  if (!env.OPENAI_API_KEY) return json({ error: 'AI insights are not configured yet. Add OPENAI_API_KEY to your Cloudflare Pages environment variables.' }, 503);

  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ error: 'The report is too large. Narrow your filters and try again.' }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'Invalid report request.' }, 400);
  }

  const report = body?.report;
  const question = typeof body?.question === 'string' ? body.question.trim().slice(0, 500) : '';
  if (!report || typeof report !== 'object' || !report.totals || !Array.isArray(report.categories) || !Array.isArray(report.monthly)) {
    return json({ error: 'The spending report is incomplete.' }, 400);
  }

  // Accept only aggregate numeric data. Never forward transaction descriptions,
  // payee names, references, account identifiers or raw transaction rows.
  const safeNumber = value => Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
  const safeReport = {
    currency: 'INR',
    period: {
      from: typeof report.period?.from === 'string' ? report.period.from.slice(0, 10) : null,
      to: typeof report.period?.to === 'string' ? report.period.to.slice(0, 10) : null,
      month: typeof report.period?.month === 'string' ? report.period.month.slice(0, 40) : 'Selected period'
    },
    totals: {
      expenses: safeNumber(report.totals.expenses),
      income: safeNumber(report.totals.income),
      expenseCount: safeNumber(report.totals.expenseCount),
      incomeCount: safeNumber(report.totals.incomeCount),
      transactionCount: safeNumber(report.totals.transactionCount)
    },
    monthly: report.monthly.slice(-18).map(item => ({
      period: String(item.period || '').slice(0, 20),
      income: safeNumber(item.income),
      expenses: safeNumber(item.expenses),
      transactions: safeNumber(item.transactions)
    })),
    categories: report.categories.slice(0, 15).map(item => ({
      category: String(item.category || 'Other').slice(0, 50),
      amount: safeNumber(item.amount),
      count: safeNumber(item.count)
    })),
    familyMemberExpenses: Array.isArray(report.familyMemberExpenses) ? report.familyMemberExpenses.slice(0, 50).map(item => ({ name: String(item.name || 'Family member').slice(0, 60), allocatedAmount: safeNumber(item.allocatedAmount), transactionCount: safeNumber(item.transactionCount) })) : []
,    expenseGroups: Array.isArray(report.expenseGroups) ? report.expenseGroups.slice(0, 30).map(item => ({ name: String(item.name || 'Expense group').slice(0, 80), category: String(item.category || 'Other').slice(0, 50), paid: safeNumber(item.paid), received: safeNumber(item.received), net: Number.isFinite(Number(item.net)) ? Number(item.net) : 0, transactionCount: safeNumber(item.transactionCount) })) : []
  };

  const instructions = [
    'You are Spendwise, a careful personal-finance analysis assistant for an Indian user. Currency is INR.',
    'Analyse only the supplied aggregate report. Do not invent transactions, dates, reasons, merchant names, trends or financial facts.',
    'If there is not enough history to support a comparison, say so explicitly. Distinguish observations from suggestions.',
    'Prioritise 3 to 5 useful, specific insights: largest spending drivers, meaningful month-to-month changes when comparable months exist, savings opportunities, cash-flow observations, and anomalies that can genuinely be inferred from aggregates. Expense groups include payments and reimbursements: treat their net value as the user’s personal cost, while preserving paid and received as gross cash-flow figures. Do not count grouped reimbursements as additional earned income or count the full grouped payment as personal spending.',
    'Family-member expense figures are allocated shares: when a transaction is tagged to multiple members, its amount is divided equally among those members (to the paise), so the member totals add back to the original transaction total. Untagged transactions are not assigned to a family member. Never count the full transaction amount for every tagged member.',
    'Use exact amounts and percentages only when they can be calculated from the supplied numbers. Do not assume recurring expenses or income stability.',
    'Give practical, achievable actions. Do not recommend investments, loans, tax positions or other regulated financial products. Do not shame the user.',
    'Use plain text only, not Markdown syntax. Use short headings exactly: KEY TAKEAWAYS, WHAT STANDS OUT, ACTIONS TO CONSIDER. Use a bullet character for each point and blank lines between sections. Address the user’s question if provided. If the report is empty or very small, explain the limitation and suggest what data would make the analysis more useful.'
  ].join(' ');

  const prompt = 'User question: ' + (question || 'Please analyse this report and surface the most important insights.') +
    '\n\nAggregated spending report (INR):\n' + JSON.stringify(safeReport);

  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.OPENAI_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        instructions,
        input: prompt,
        max_output_tokens: 900
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = result.error?.message || 'The AI provider could not complete the analysis.';
      return json({ error: detail }, response.status === 429 ? 429 : 502);
    }
    const insight = (result.output || [])
      .flatMap(item => item.content || [])
      .filter(item => item.type === 'output_text')
      .map(item => item.text || '')
      .join('\n\n').trim();
    if (!insight) return json({ error: 'The AI returned an empty analysis. Please try again.' }, 502);
    return json({ insight });
  } catch {
    return json({ error: 'Could not reach the AI service. Please try again shortly.' }, 502);
  }
}
