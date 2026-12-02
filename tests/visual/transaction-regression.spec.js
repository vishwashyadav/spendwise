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
  subcategories: {},
  categoryMappings: [],
  expenseGroups: []
};

test.beforeEach(async ({ page }) => {
  let currentData = structuredClone(seed);

  await page.route('**/api/me', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ user: { login: 'demo-user', name: 'Demo User' } })
  }));

  await page.route('**/api/data', async route => {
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
        user: { login: 'demo-user', name: 'Demo User' },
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
  await expect(page.getByRole('heading', { name: 'Spending at a glance' })).toBeVisible();
  await page.getByRole('button', { name: 'Transactions' }).first().click();
  await expect(page.locator('.minimal-transactions-grid')).toBeVisible();
  await page.getByRole('combobox', { name: 'Filter by month' }).selectOption('all');
});

test('create, edit and delete a transaction', async ({ page }) => {
  await page.getByRole('button', { name: 'Add transaction' }).click();

  await page.getByRole('textbox', { name: 'Transaction description' }).fill('QA coffee purchase');
  await page.getByRole('textbox', { name: 'Payee or merchant' }).fill('QA Coffee Shop');
  await page.getByRole('spinbutton', { name: 'Transaction amount in rupees' }).fill('275');
  await page.getByRole('button', { name: 'Save transaction' }).click();

  const createdRow = page.locator('.ag-row').filter({ hasText: 'QA coffee purchase' }).first();
  await expect(createdRow).toBeVisible();
  await page.getByRole('button', { name: 'Edit QA coffee purchase' }).click();
  await expect(page.getByRole('heading', { name: 'Edit transaction' })).toBeVisible();
  await expect(page.getByLabel('Amount (₹)', { exact: true })).toHaveValue('275');
  await page.getByLabel('Description', { exact: true }).fill('QA coffee purchase edited');
  await page.getByLabel('Amount (₹)', { exact: true }).fill('325');
  await page.getByRole('button', { name: 'Save changes' }).click();

  const editedRow = page.locator('.ag-row').filter({ hasText: 'QA coffee purchase edited' }).first();
  await expect(editedRow).toBeVisible();
  await page.getByRole('button', { name: 'Edit QA coffee purchase edited' }).click();
  await expect(page.getByLabel('Amount (₹)', { exact: true })).toHaveValue('325');
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Delete QA coffee purchase edited' }).click();
  await expect(page.getByRole('heading', { name: 'Delete transaction?' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete transaction' }).last().click();
  await expect(page.getByText('QA coffee purchase edited')).toHaveCount(0);
});

test('search and filter transactions without losing the seeded data', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search transactions' });
  await search.fill('Demo transaction 1');
  await expect(page.locator('.ag-row').filter({ hasText: 'Demo transaction 1' }).first()).toBeVisible();
  await expect(page.locator('.ag-row').filter({ hasText: 'Demo transaction 2' })).toHaveCount(0);

  await search.fill('');
  await page.getByRole('button', { name: 'Advanced filters' }).click();
  await expect(page.getByText('Advanced filters')).toBeVisible();
  await expect(page.locator('.minimal-transactions-footer')).toContainText('45 transactions');
});

test('pagination keeps the grid, mobile list and footer on the same page', async ({ page }) => {
  const footer = page.locator('.minimal-transactions-footer');
  const gridRows = page.locator('.minimal-transactions-grid .ag-row');
  await expect(footer).toContainText('45 transactions');
  await expect(footer).toContainText('1 / 3');
  await expect(gridRows).toHaveCount(20);
  const firstPageFirstRow = await gridRows.first().innerText();

  await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(footer).toContainText('2 / 3');
  await expect(footer).toContainText('Showing 21–40 of 45 transactions');
  await expect(gridRows).toHaveCount(20);
  await expect(gridRows.first()).not.toContainText(firstPageFirstRow);

  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(footer).toContainText('3 / 3');
  await expect(footer).toContainText('Showing 41–45 of 45 transactions');
  await expect(gridRows).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();

  await page.getByRole('button', { name: 'Previous page' }).click();
  await expect(footer).toContainText('2 / 3');
  await page.getByRole('searchbox', { name: 'Search transactions' }).fill('Demo transaction 1');
  await expect(footer).toContainText('1 / 1');
  await expect(page.getByRole('button', { name: 'Previous page' })).toBeDisabled();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).first().click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.csv$/i);
});


test('group selected transactions without merging their original records', async ({ page }) => {
  // Use the first two currently visible rows; the grid is sorted by date and
  // the first seeded IDs are not necessarily on the first pagination page.
  const rows = page.locator('.minimal-transactions-grid .ag-row');
  await expect(rows.first()).toBeVisible();
  await expect(rows.nth(1)).toBeVisible();
  // Select the first two visible records. AG Grid virtualizes cell text in the test DOM,
  // so use its real selection controls and verify the descriptions on the group detail view.
  const firstDescription = 'Demo transaction 27';
  const secondDescription = 'Demo transaction 26';
  const selection = page.locator('input.transaction-select-checkbox');
  await expect(selection.nth(0)).toBeVisible();
  await expect(selection.nth(1)).toBeVisible();
  await selection.nth(0).check();
  await selection.nth(1).check();
  await page.getByRole('button', { name: 'Group', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Group transactions' })).toBeVisible();
  await page.getByLabel('Group name').fill('QA shared tickets');
  await page.getByLabel('Description (optional)').fill('Tickets purchased for friends');
  await page.getByRole('button', { name: 'Save group' }).click();

  await expect(page.getByRole('heading', { name: 'QA shared tickets' })).toBeVisible();
  await expect(page.getByText('2 records')).toBeVisible();
  await expect(page.getByText(firstDescription, { exact: true })).toBeVisible();
  await expect(page.getByText(secondDescription, { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '← All groups' }).click();
  await expect(page.getByRole('heading', { name: 'QA shared tickets' })).toBeVisible();

  await page.getByRole('button', { name: 'Transactions' }).first().click();
  await expect(page.locator('.minimal-transactions-footer')).toContainText('45 transactions');
});


test('PhonePe CSV import detects duplicates before saving and excludes them by default', async ({ page }) => {
  await page.getByRole('button', { name: 'Import CSV' }).first().click();
  const csv = [
    'PhonePe Transaction History',
    'Account: Demo account',
    'Date,Amount,Transaction Type,Transaction Details,UTR',
    '02/12/2026,850,DEBIT,Paid to Rahul,UTR-QA-001',
    '02/12/2026,850,DEBIT,Paid to Rahul,UTR-QA-001'
  ].join('\n');

  await page.locator('input[type="file"]').setInputFiles({
    name: 'phonepe-qa.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv)
  });
  await expect(page.getByRole('heading', { name: 'Map CSV columns and payee categories' })).toBeVisible();
  await expect(page.getByText('phonepe-qa.csv · 2 rows · 1 payees')).toBeVisible();

  await page.getByRole('button', { name: 'Check duplicates' }).click();
  await expect(page.getByText(/2 transactions · 1 new · 1 duplicates · 1 selected/)).toBeVisible();
  await expect(page.getByText('New', { exact: true })).toBeVisible();
  await expect(page.getByText('Duplicate', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import 1 selected' })).toBeVisible();
  await page.getByRole('button', { name: 'Import 1 selected' }).click();

  await expect(page.getByText(/Imported 1 transactions; 1 excluded \(1 detected duplicates\)\./)).toBeVisible();
  await page.getByRole('button', { name: 'Transactions' }).first().click();
  await expect(page.locator('.minimal-transactions-footer')).toContainText('46 transactions');

  await page.getByRole('button', { name: 'Import CSV' }).first().click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'phonepe-qa.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv)
  });
  await expect(page.getByRole('heading', { name: 'Map CSV columns and payee categories' })).toBeVisible();
  await page.getByRole('button', { name: 'Check duplicates' }).click();
  await expect(page.getByText(/2 transactions · 0 new · 2 duplicates · 0 selected/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import 0 selected' })).toBeVisible();
  await page.getByRole('button', { name: 'Transactions' }).first().click();
  await expect(page.locator('.minimal-transactions-footer')).toContainText('46 transactions');
});


test('create and remove categories and subcategories safely', async ({ page }) => {
  await page.getByRole('button', { name: 'Manage Categories' }).first().click();
  await expect(page.getByRole('heading', { name: 'Manage categories' })).toBeVisible();

  await page.getByPlaceholder('New category name').fill('QA Custom Category');
  await page.getByRole('button', { name: 'Add category' }).click();
  await expect(page.locator('.category-admin-row').filter({ hasText: 'QA Custom Category' })).toBeVisible();

  await page.getByPlaceholder('New subcategory name').fill('QA Milk Variant');
  await page.getByRole('button', { name: 'Add subcategory' }).click();
  await expect(page.locator('.subcategory-chip').filter({ hasText: 'QA Milk Variant' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete QA Milk Variant' }).click();
  await expect(page.locator('.subcategory-chip').filter({ hasText: 'QA Milk Variant' })).toHaveCount(0);

  // Groceries is in use by seeded transactions, so deletion must require
  // a replacement and reassign existing records rather than orphan them.
  const groceriesRow = page.locator('.category-admin-row').filter({ hasText: 'Groceries' });
  await groceriesRow.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/contains transactions/)).toBeVisible();
  await dialog.getByLabel('Move everything to').selectOption({ label: 'Food & Dining' });
  await dialog.getByRole('button', { name: 'Confirm delete & recalculate' }).click();
  await expect(page.locator('.category-admin-row').filter({ hasText: 'Groceries' })).toHaveCount(0);

  const persisted = await page.evaluate(async () => (await fetch('/api/data')).json());
  expect(persisted.data.categories).not.toContain('Groceries');
  expect(persisted.data.transactions.some(t => t.category === 'Groceries')).toBeFalsy();
  expect(persisted.data.transactions.some(t => t.category === 'Food & Dining')).toBeTruthy();
});

test('create, edit, search and unmap category mapping rules', async ({ page }) => {
  await page.getByRole('button', { name: 'Manage Categories' }).first().click();
  await expect(page.getByRole('heading', { name: 'Category mapping rules' })).toBeVisible();

  await page.getByPlaceholder('e.g. Zomato, Amazon, Rahul…').fill('Merchant 1');
  await page.locator('.mapping-editor-form select').nth(0).selectOption({ label: 'Food & Dining' });
  await page.getByRole('button', { name: 'Save mapping' }).click();
  const saved = page.locator('.saved-mapping-row').filter({ hasText: 'Merchant 1' });
  await expect(saved).toBeVisible();
  await expect(saved).toContainText('Food & Dining');

  const persistedAfterCreate = await page.evaluate(async () => (await fetch('/api/data')).json());
  expect(persistedAfterCreate.data.transactions.find(t => t.payee === 'Merchant 1').category).toBe('Food & Dining');

  await saved.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Update category mapping' })).toBeVisible();
  await page.locator('.mapping-editor-form select').nth(0).selectOption({ label: 'Transport' });
  await page.getByRole('button', { name: 'Update rule' }).click();
  await expect(page.locator('.saved-mapping-row').filter({ hasText: 'Merchant 1' })).toContainText('Transport');

  await page.getByPlaceholder('Search payee or description…').fill('Merchant 1');
  await expect(page.locator('.saved-mapping-row')).toHaveCount(1);
  const updated = page.locator('.saved-mapping-row').filter({ hasText: 'Merchant 1' });
  await updated.getByRole('button', { name: 'Unmap' }).click();
  await expect(page.locator('.saved-mapping-row').filter({ hasText: 'Merchant 1' })).toHaveCount(0);

  const persistedAfterRemove = await page.evaluate(async () => (await fetch('/api/data')).json());
  expect(persistedAfterRemove.data.categoryMappings.some(m => m.matchText === 'Merchant 1')).toBeFalsy();
  expect(persistedAfterRemove.data.transactions.find(t => t.payee === 'Merchant 1').category).toBe('Other');
});

test('AI assistant sends a starter question and renders its answer and tool trace', async ({ page }) => {
  await page.getByRole('button', { name: 'AI Assistant' }).first().click();
  await expect(page.getByRole('heading', { name: 'Your AI finance assistant' })).toBeVisible();
  await page.getByRole('button', { name: 'Where does my money go?' }).click();
  await expect(page.getByText('Which categories cost me the most?')).toBeVisible();
  await expect(page.getByText('Your largest demo spending category is Groceries.')).toBeVisible();
  await expect(page.getByText('search transactions', { exact: true })).toBeVisible();
  await expect(page.getByText('calculate category totals', { exact: true })).toBeVisible();
});


test('column picker toggles grid columns and remembers the selection', async ({ page }) => {
  const grid = page.locator('.minimal-transactions-grid');
  await expect(grid.locator('.ag-header-cell[col-id="payee"]')).toBeVisible();
  await page.getByRole('button', { name: /Columns/ }).click();
  const payeeOption = page.locator('.column-picker-option').filter({ hasText: 'Payee' }).locator('input[type="checkbox"]');
  await expect(payeeOption).toBeChecked();
  await payeeOption.uncheck();
  await expect(payeeOption).not.toBeChecked();
  await expect(grid.locator('.ag-header-cell[col-id="payee"]')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Transactions' }).first().click();
  await expect(grid.locator('.ag-header-cell[col-id="payee"]')).toHaveCount(0);
  await page.getByRole('button', { name: /Columns/ }).click();
  await expect(page.locator('.column-picker-option').filter({ hasText: 'Payee' }).locator('input[type="checkbox"]')).not.toBeChecked();
});
