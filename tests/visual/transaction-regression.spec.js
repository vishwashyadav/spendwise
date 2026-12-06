import { test, expect } from '@playwright/test';

const categories = ['Food & Dining', 'Groceries', 'Transport', 'Shopping', 'Other'];
const transactions = Array.from({ length: 45 }, (_, index) => ({
  id: `tx-${index + 1}`,
  date: `2026-11-${String((index % 27) + 1).padStart(2, '0')}`,
  description: `Demo transaction ${index + 1}`,
  payee: `Merchant ${index + 1}`,
  category: categories[index % categories.length],
  subcategory: '',
  amount: (index + 1) * 100,
  type: index % 5 === 0 ? 'income' : 'expense',
  source: 'Visual QA sample'
}));

const seed = {
  schemaVersion: 1,
  transactions,
  rules: {},
  categories,
  subcategories: { Transport: ['Cabs'] },
  categoryMappings: [],
  expenseGroups: []
};

test.beforeEach(async ({ page }) => {
  let currentData = structuredClone(seed);

  await page.route('**/api/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ user: { id: 'u1', email: 'demo@example.com', login: 'Demo User', name: 'Demo User', aiEnabled: true, isAdmin: false } })
  }));

  await page.route('**/api/data', async route => {
    if (route.request().method() === 'PATCH') {
      const changes = await route.request().postDataJSON();
      if (changes.meta) currentData = { ...currentData, ...changes.meta };
      for (const [key, rows] of Object.entries(changes.upsert || {})) {
        const map = new Map((currentData[key] || []).map(r => [String(r.id), r]));
        rows.forEach(r => map.set(String(r.id), r));
        currentData[key] = [...map.values()];
      }
      for (const [key, ids] of Object.entries(changes.delete || {})) currentData[key] = (currentData[key] || []).filter(r => !ids.includes(String(r.id)));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    }
    if (route.request().method() === 'PUT') {
      currentData = await route.request().postDataJSON();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, data: currentData })
      });
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: { id: 'u1', email: 'demo@example.com', login: 'Demo User', name: 'Demo User', aiEnabled: true, isAdmin: false },
        data: currentData
      })
    });
  });

  await page.route('**/api/agent', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ reply: 'Your largest demo spending category is Groceries.', toolsUsed: ['search_transactions', 'calculate_category_totals'] })
  }));

  await page.route('**/api/insights', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ insight: 'Synthetic test insight.' })
  }));

  // Keep regression fixtures deterministic: they intentionally contain November
  // history, while the product now defaults to the current month.
  await page.addInitScript(() => {
    localStorage.removeItem('spendwise.transactionFilters.v1');
    localStorage.removeItem('spendwise.transactionGrid.columns.v1');
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
  await go(page, 'Transactions');
  await expect(page.locator('.sw-list')).toBeVisible();
  await page.getByRole('combobox', { name: 'Filter by month' }).selectOption('all');
});

const go = (page, name) => page.locator('.sw-sidebar').getByRole('button', { name: new RegExp('^' + name.replace('&', '\\&')) }).click();
const rows = page => page.locator('.sw-list .sw-row');
const footer = page => page.locator('.sw-list-foot');

test('create, edit and delete a transaction', async ({ page }) => {
  await page.getByRole('button', { name: 'Add transaction' }).first().click();
  await page.getByRole('textbox', { name: 'Transaction description' }).fill('QA coffee purchase');
  await page.getByRole('textbox', { name: 'Payee or merchant' }).fill('QA Coffee Shop');
  await page.getByRole('spinbutton', { name: 'Transaction amount in rupees' }).fill('275');
  await page.getByRole('button', { name: 'Save transaction' }).click();

  await expect(rows(page).filter({ hasText: 'QA coffee purchase' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Actions for QA coffee purchase' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Edit transaction' })).toBeVisible();
  await expect(page.getByLabel('Amount (₹)', { exact: true })).toHaveValue('275');
  await page.getByLabel('Description', { exact: true }).fill('QA coffee purchase edited');
  await page.getByLabel('Amount (₹)', { exact: true }).fill('325');
  await page.getByRole('button', { name: 'Save changes' }).click();

  await expect(rows(page).filter({ hasText: 'QA coffee purchase edited' }).first()).toContainText('₹325');
  await page.getByRole('button', { name: 'Actions for QA coffee purchase edited' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'Delete transaction?' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete transaction' }).click();
  await expect(page.getByText('QA coffee purchase edited')).toHaveCount(0);
});

test('search and filter transactions without losing the seeded data', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search transactions' });
  await search.fill('Demo transaction 1');
  await expect(rows(page).filter({ hasText: 'Demo transaction 1' }).first()).toBeVisible();
  await expect(rows(page).filter({ hasText: 'Demo transaction 2' })).toHaveCount(0);

  await search.fill('');
  await page.getByRole('button', { name: 'Received' }).click();
  await expect(footer(page)).toContainText('of 9 transactions');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByRole('button', { name: 'More filters' }).click();
  await page.getByLabel('Minimum amount (₹)').fill('4000');
  await expect(footer(page)).toContainText('of 6 transactions');
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(footer(page)).toContainText('45 transactions');
});

test('pagination keeps the list and footer on the same page', async ({ page }) => {
  await expect(footer(page)).toContainText('45 transactions');
  await expect(footer(page)).toContainText('1 / 3');
  await expect(rows(page)).toHaveCount(20);
  const firstPageFirstRow = await rows(page).first().innerText();

  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(footer(page)).toContainText('2 / 3');
  await expect(footer(page)).toContainText('Showing 21–40 of 45 transactions');
  await expect(rows(page).first()).not.toContainText(firstPageFirstRow);

  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(footer(page)).toContainText('Showing 41–45 of 45 transactions');
  await expect(rows(page)).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();

  await page.getByRole('button', { name: 'Previous page' }).click();
  await expect(footer(page)).toContainText('2 / 3');
  await page.getByRole('searchbox', { name: 'Search transactions' }).fill('Demo transaction 1');
  await expect(footer(page)).toContainText('1 / 1');
  await expect(page.getByRole('button', { name: 'Previous page' })).toBeDisabled();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).first().click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.csv$/i);
});

test('group selected transactions without merging their original records', async ({ page }) => {
  const first = rows(page).nth(0), second = rows(page).nth(1);
  const firstDescription = (await first.locator('.sw-row-copy b').innerText()).trim();
  const secondDescription = (await second.locator('.sw-row-copy b').innerText()).trim();
  await first.getByRole('checkbox').check();
  await second.getByRole('checkbox').check();
  await expect(page.getByRole('region', { name: 'Selection' })).toContainText('2 selected');
  await page.getByRole('button', { name: 'Add to group' }).click();

  await expect(page.getByRole('heading', { name: 'Group transactions' })).toBeVisible();
  await page.getByLabel('Group name').fill('QA shared tickets');
  await page.getByLabel('Description (optional)').fill('Tickets purchased for friends');
  await page.getByRole('button', { name: 'Save group' }).click();

  await expect(page.getByRole('heading', { name: 'QA shared tickets' })).toBeVisible();
  await expect(page.getByText('2 records')).toBeVisible();
  await expect(page.getByText(firstDescription, { exact: true })).toBeVisible();
  await expect(page.getByText(secondDescription, { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'All groups' }).click();
  await expect(page.getByText('QA shared tickets')).toBeVisible();
  await go(page, 'Transactions');
  await expect(footer(page)).toContainText('45 transactions');
});

test('PhonePe CSV import detects duplicates before saving and excludes them by default', async ({ page }) => {
  await go(page, 'Import CSV');
  const csv = [
    'PhonePe Transaction History',
    'Account: Demo account',
    'Date,Amount,Transaction Type,Transaction Details,UTR',
    '02/12/2026,850,DEBIT,Paid to Rahul,UTR-QA-001',
    '02/12/2026,850,DEBIT,Paid to Rahul,UTR-QA-001'
  ].join('\n');
  const upload = () => page.locator('input[type="file"]').setInputFiles({ name: 'phonepe-qa.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });

  await upload();
  await expect(page.getByRole('heading', { name: 'Map CSV columns and payee categories' })).toBeVisible();
  await expect(page.getByText('phonepe-qa.csv · 2 rows · 1 payees')).toBeVisible();
  await page.getByRole('button', { name: 'Check duplicates' }).click();
  await expect(page.getByText(/2 transactions · 1 new · 1 duplicates · 1 selected/)).toBeVisible();
  await expect(page.getByText('New', { exact: true })).toBeVisible();
  await expect(page.getByText('Duplicate', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Import 1 selected' }).click();

  await expect(page.getByText(/Imported 1 transactions; 1 excluded \(1 detected duplicates\)\./)).toBeVisible();
  await go(page, 'Transactions');
  await expect(footer(page)).toContainText('46 transactions');

  await go(page, 'Import CSV');
  await upload();
  await page.getByRole('button', { name: 'Check duplicates' }).click();
  await expect(page.getByText(/2 transactions · 0 new · 2 duplicates · 0 selected/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import 0 selected' })).toBeVisible();
  await go(page, 'Transactions');
  await expect(footer(page)).toContainText('46 transactions');
});

test('create and remove categories and subcategories safely', async ({ page }) => {
  await go(page, 'Categories & rules');
  await expect(page.getByRole('heading', { name: 'Categories & rules', level: 1 })).toBeVisible();

  await page.getByPlaceholder('New category name').fill('QA Custom Category');
  await page.getByRole('button', { name: 'Add category' }).click();
  await expect(page.locator('.category-row').filter({ hasText: 'QA Custom Category' })).toBeVisible();

  await page.getByPlaceholder('New subcategory name').fill('QA Milk Variant');
  await page.getByRole('button', { name: 'Add subcategory' }).click();
  await expect(page.locator('.sw-sub-chip').filter({ hasText: 'QA Milk Variant' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete subcategory QA Milk Variant' }).click();
  await expect(page.locator('.sw-sub-chip').filter({ hasText: 'QA Milk Variant' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Delete category Groceries' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/has transactions/)).toBeVisible();
  await dialog.getByLabel('Move everything to').selectOption({ label: 'Food & Dining' });
  await dialog.getByRole('button', { name: 'Delete and move' }).click();
  await expect(page.locator('.category-row').filter({ hasText: 'Groceries' })).toHaveCount(0);

  const persisted = await page.evaluate(async () => (await fetch('/api/data')).json());
  expect(persisted.data.categories).not.toContain('Groceries');
  expect(persisted.data.transactions.some(t => t.category === 'Groceries')).toBeFalsy();
  expect(persisted.data.transactions.some(t => t.category === 'Food & Dining')).toBeTruthy();
});

test('create, edit, search and remove category rules', async ({ page }) => {
  await go(page, 'Categories & rules');
  await page.getByRole('tab', { name: /Rules/ }).click();
  await expect(page.getByRole('heading', { name: 'Add a rule' })).toBeVisible();

  await page.getByPlaceholder('e.g. Zomato, Amazon, Rahul').fill('Merchant 1');
  await page.locator('.rule-form select').nth(0).selectOption({ label: 'Food & Dining' });
  await page.getByRole('button', { name: 'Save rule' }).click();
  const saved = page.locator('.saved-rule').filter({ hasText: 'Merchant 1' });
  await expect(saved).toContainText('Food & Dining');

  const afterCreate = await page.evaluate(async () => (await fetch('/api/data')).json());
  expect(afterCreate.data.transactions.find(t => t.payee === 'Merchant 1').category).toBe('Food & Dining');

  await saved.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Edit rule' })).toBeVisible();
  await page.locator('.rule-form select').nth(0).selectOption({ label: 'Transport' });
  await page.getByRole('button', { name: 'Update rule' }).click();
  await expect(page.locator('.saved-rule').filter({ hasText: 'Merchant 1' })).toContainText('Transport');

  await page.getByRole('searchbox', { name: 'Search rules' }).fill('Merchant 1');
  await expect(page.locator('.saved-rule')).toHaveCount(1);
  await page.locator('.saved-rule').getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('.saved-rule')).toHaveCount(0);

  const afterRemove = await page.evaluate(async () => (await fetch('/api/data')).json());
  expect(afterRemove.data.categoryMappings.some(m => m.matchText === 'Merchant 1')).toBeFalsy();
  expect(afterRemove.data.transactions.find(t => t.payee === 'Merchant 1').category).toBe('Other');
});

test('needs review saves a category choice as a rule', async ({ page }) => {
  await go(page, 'Needs review');
  await expect(page.getByRole('heading', { name: 'Needs review', level: 1 })).toBeVisible();
  const firstRow = page.locator('.sw-review-row').first();
  const description = (await firstRow.locator('.sw-review-copy b').innerText()).trim();
  await firstRow.getByRole('button', { name: 'Groceries' }).click();
  await page.getByRole('button', { name: 'Save 1 rule' }).click();
  await expect(page.locator('.sw-review-row').filter({ hasText: description })).toHaveCount(0);
  const persisted = await page.evaluate(async () => (await fetch('/api/data')).json());
  expect(persisted.data.categoryMappings.some(m => m.matchText === description && m.category === 'Groceries')).toBeTruthy();
});

test('Ask AI sends a starter question and renders its answer and tool trace', async ({ page }) => {
  await go(page, 'Ask AI');
  await expect(page.getByRole('heading', { name: 'Ask AI', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Where does my money go?' }).click();
  await expect(page.getByText('Which categories cost me the most?')).toBeVisible();
  await expect(page.getByText('Your largest demo spending category is Groceries.')).toBeVisible();
  await expect(page.getByText('search transactions', { exact: true })).toBeVisible();
  await expect(page.getByText('calculate category totals', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Generate report' }).click();
  await expect(page.getByText('Synthetic test insight.')).toBeVisible();
});

test('table view column picker toggles columns and remembers the selection', async ({ page }) => {
  await page.getByRole('button', { name: 'Table' }).click();
  const grid = page.locator('.sw-grid');
  await expect(grid.locator('.ag-header-cell[col-id="payee"]')).toBeVisible();
  await page.getByRole('button', { name: 'Columns' }).click();
  const payeeOption = page.locator('.column-picker-option').filter({ hasText: 'Payee' }).locator('input[type="checkbox"]');
  await payeeOption.uncheck();
  await expect(grid.locator('.ag-header-cell[col-id="payee"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Close column options' }).click();
  // Remount the grid (the shared setup clears saved preferences on reload).
  await page.getByRole('button', { name: 'List' }).click();
  await page.getByRole('button', { name: 'Table' }).click();
  await expect(grid.locator('.ag-header-cell[col-id="date"]')).toBeVisible();
  await expect(grid.locator('.ag-header-cell[col-id="payee"]')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('spendwise.transactionGrid.columns.v1')).payee)).toBe(false);
});

test('a rule with an amount range and subcategory applies only inside the range', async ({ page }) => {
  await go(page, 'Categories & rules');
  await page.getByRole('tab', { name: /Rules/ }).click();
  await page.getByPlaceholder('e.g. Zomato, Amazon, Rahul').fill('Merchant 1');
  await page.locator('.rule-form select').nth(0).selectOption({ label: 'Transport' });
  await page.locator('.rule-form select').nth(1).selectOption({ label: 'Cabs' });
  await page.getByLabel('Amount from (₹)').fill('1500');
  await page.getByLabel('Amount up to (₹)').fill('1800');
  await page.getByRole('button', { name: 'Save rule' }).click();

  const saved = page.locator('.saved-rule').filter({ hasText: 'Merchant 1' });
  await expect(saved).toContainText('₹1,500 – ₹1,800');
  await expect(saved).toContainText('Cabs');
  await expect(saved).toContainText('Applies to 4');

  const persisted = await page.evaluate(async () => (await fetch('/api/data')).json());
  const byPayee = Object.fromEntries(persisted.data.transactions.map(t => [t.payee, t]));
  for (const n of [15, 16, 17, 18]) {
    expect(byPayee['Merchant ' + n].category).toBe('Transport');
    expect(byPayee['Merchant ' + n].subcategory).toBe('Cabs');
  }
  expect(byPayee['Merchant 14'].subcategory).toBe('');
  expect(byPayee['Merchant 19'].subcategory).toBe('');
  expect(byPayee['Merchant 1'].subcategory).toBe('');
  const rule = persisted.data.categoryMappings.find(m => m.matchText === 'Merchant 1');
  expect([rule.minAmount, rule.maxAmount]).toEqual([1500, 1800]);

  await page.getByLabel('Amount from (₹)').fill('900');
  await page.getByLabel('Amount up to (₹)').fill('100');
  await page.getByPlaceholder('e.g. Zomato, Amazon, Rahul').fill('Merchant 2');
  await page.getByRole('button', { name: 'Save rule' }).click();
  await expect(page.getByText('The minimum amount must be less than or equal to the maximum.')).toBeVisible();
});

test('split a payment with a person, then settle up from a matched transaction', async ({ page }) => {
  // Merchant 10 is an expense of ₹1,000; add a matching income from "Brother".
  await page.evaluate(() => {});
  const row = page.locator('.sw-list .sw-row').filter({ hasText: 'Demo transaction 10' }).first();
  await page.getByRole('searchbox', { name: 'Search transactions' }).fill('Demo transaction 10');
  await row.getByRole('button', { name: /^Actions for/ }).click();
  await page.getByRole('menuitem', { name: 'Split…' }).click();
  await page.getByLabel('New person’s name').fill('Brother');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.sw-split-summary')).toContainText('Brother owes you ₹500');
  await page.getByRole('button', { name: 'Save split' }).click();
  await expect(row.locator('.sw-col-amt')).toContainText('₹500');
  await expect(row.locator('.sw-col-amt')).toContainText('of ₹1,000');
  await expect(row).toContainText('Split with Brother');

  await go(page, 'Splits');
  await expect(page.locator('.sw-ledger-bal')).toContainText('₹500');
  await page.getByRole('button', { name: 'Settle up' }).first().click();
  await page.getByRole('button', { name: 'Record settlement' }).click();
  await expect(page.locator('.sw-ledger-bal')).toContainText('All settled');

  const persisted = await page.evaluate(async () => (await fetch('/api/data')).json());
  expect(persisted.data.people.map(p => p.name)).toEqual(['Brother']);
  expect(persisted.data.splits[0].shares.map(s => s.amount)).toEqual([500, 500]);
  expect(persisted.data.settlements[0]).toMatchObject({ amount: 500, direction: 'in' });
});
