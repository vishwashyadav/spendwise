import { test, expect } from '@playwright/test';
import { eventSummary } from '../../src/lib/events.js';

const user = { id: 'u1', email: 'demo@example.com', login: 'Demo User', name: 'Demo User', aiEnabled: false, isAdmin: false };
const personal = { schemaVersion: 1, rules: {}, categories: ['Other'], transactions: [], categoryMappings: [], expenseGroups: [], assetAdvances: [] };
const entries = [
  { id: 'e1', type: 'collection', amount: 24000, date: '2027-01-03', category: '', party: '12 teams × ₹2,000', holder: '', note: 'Entry fees' },
  { id: 'e2', type: 'collection', amount: 10000, date: '2027-01-04', category: '', party: 'Sharma Sports (sponsor)', holder: '', note: '' },
  { id: 'e3', type: 'expense', amount: 12000, date: '2027-01-05', category: 'Ground / venue', party: 'City Sports Ground', holder: '', note: '2 days' },
  { id: 'e4', type: 'expense', amount: 6500, date: '2027-01-05', category: 'Trophies & prizes', party: 'Trophy House', holder: '', note: '' },
  { id: 'e5', type: 'advance', amount: 5000, date: '2027-01-05', category: '', party: 'Snacks and water', holder: 'Ravi', note: '' },
  { id: 'e6', type: 'expense', amount: 3800, date: '2027-01-06', category: 'Food & drinks', party: 'Local shop', holder: 'Ravi', note: '' },
  { id: 'e7', type: 'advance_return', amount: 700, date: '2027-01-07', category: '', party: '', holder: 'Ravi', note: '' }
];
const budgetLines = [{ id: 'b1', category: 'Ground / venue', amount: 12000 }, { id: 'b2', category: 'Trophies & prizes', amount: 6000 }, { id: 'b3', category: 'Food & drinks', amount: 5000 }, { id: 'b4', category: 'Umpires / officials', amount: 4000 }];
const event = { id: 'ev1', name: 'Sunday Premier League 2027', kind: 'Tournament', description: '', startDate: '2027-01-05', endDate: '2027-01-07', budget: null, status: 'active' };
const activity = [{ at: '2027-01-07T10:00:00Z', by: 'Demo User', action: 'Added entry', detail: 'Advance returned · ₹700 · holder: Ravi' }, { at: '2027-01-03T10:00:00Z', by: 'Demo User', action: 'Created event', detail: event.name }];
const detail = role => ({ event, entries, budgetLines, summary: eventSummary(entries, budgetLines), activity, myRole: role, isOwner: role === 'admin', me: 'u1',
  members: [{ userId: 'u1', name: 'Demo User', role: 'admin', isOwner: role === 'admin', email: role === 'admin' ? 'demo@example.com' : undefined }, { userId: 'u2', name: 'Vera', role: 'viewer', isOwner: false, email: role === 'admin' ? 'vera@example.com' : undefined }],
  shareToken: role === 'admin' ? 'ABCDEFGHJKLMNPQRSTUV' : undefined });
const s = eventSummary(entries, budgetLines);

async function setup(page, role) {
  await page.route('**/api/data', r => r.fulfill({ json: { user, data: personal } }));
  await page.route('**/api/events', r => r.fulfill({ json: { events: [{ id: 'ev1', name: event.name, kind: 'Tournament', startDate: event.startDate, endDate: event.endDate, status: 'active', role, isOwner: role === 'admin', members: 2, budget: s.budget, collected: s.collected, spent: s.spent, cashInHand: s.cashInHand }] } }));
  await page.route('**/api/events/ev1', r => r.fulfill({ json: detail(role) }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
}

test('admin sees event list, totals and edit controls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await setup(page, 'admin');
  await page.locator('.sw-sidebar').getByRole('button', { name: /^Events/ }).click();
  await expect(page.getByRole('heading', { name: 'Events', level: 1 })).toBeVisible();
  await page.screenshot({ path: 'artifacts/screenshots/events-list-desktop.png', fullPage: true });
  await page.getByRole('button', { name: /Sunday Premier League/ }).click();
  await expect(page.getByRole('heading', { name: event.name })).toBeVisible();
  await expect(page.getByText('₹34,000.00').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add entry' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit entry' }).first()).toBeVisible();
  await page.screenshot({ path: 'artifacts/screenshots/event-admin-desktop.png', fullPage: true });
  let posted = null;
  await page.route('**/api/events/ev1/entries', r => { posted = r.request().postDataJSON(); r.fulfill({ status: 201, json: { ok: true, added: 1 } }); });
  await page.getByRole('button', { name: 'Add entry' }).click();
  await page.getByLabel('Amount (₹)').fill('1500');
  await page.getByLabel('Category').fill('Umpires / officials');
  await page.screenshot({ path: 'artifacts/screenshots/event-add-entry.png' });
  await page.getByRole('dialog').getByRole('button', { name: 'Add entry' }).click();
  await expect.poll(() => posted?.entry?.amount).toBe('1500');
  expect(posted.entry.type).toBe('expense');
  await page.getByRole('tab', { name: 'Budget' }).click();
  await expect(page.getByText('over budget')).toBeVisible();
  await page.screenshot({ path: 'artifacts/screenshots/event-budget-desktop.png', fullPage: true });
});

test('viewer sees everything read-only on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, 'viewer');
  await page.locator('.sw-bottom-nav').getByRole('button', { name: 'More' }).click();
  await page.locator('.sw-more-sheet').getByRole('button', { name: /^Events/ }).click();
  await page.getByRole('button', { name: /Sunday Premier League/ }).click();
  await expect(page.getByText('Only its admins can change it')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add entry' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit entry' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Manage' })).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: 'artifacts/screenshots/event-viewer-mobile.png', fullPage: true });
  await page.getByRole('tab', { name: 'Advances' }).click();
  await expect(page.getByText('still with them')).toBeVisible();
  await page.screenshot({ path: 'artifacts/screenshots/event-advances-mobile.png', fullPage: true });
});

test('public link opens without sign-in and has no controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { members, myRole, shareToken, me, isOwner, ...rest } = detail('viewer');
  await page.route('**/api/public/event?token=*', r => r.fulfill({ json: { ...rest, organiser: 'Demo User', readOnly: true } }));
  await page.goto('/?event=ABCDEFGHJKLMNPQRSTUV');
  await expect(page.getByRole('heading', { name: event.name })).toBeVisible();
  await expect(page.getByText('Organised by Demo User')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Members' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit entry' })).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/screenshots/event-public-mobile.png', fullPage: true });
});
