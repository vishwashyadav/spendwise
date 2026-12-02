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

  await page.route('**/api/insights', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ insight: 'Synthetic test insight.' })
  }));

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Spending at a glance' })).toBeVisible();
  await page.getByRole('button', { name: 'Transactions' }).first().click();
  await expect(page.locator('.minimal-transactions-grid')).toBeVisible();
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

test('pagination and CSV export work with multiple pages of data', async ({ page }) => {
  await expect(page.locator('.minimal-transactions-footer')).toContainText('45 transactions');
  await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.locator('.minimal-transactions-footer')).toContainText('2 / 3');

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
