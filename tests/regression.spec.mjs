import {expect,test} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {blank,editIssuedInvoice,issuedLineSources,makeInvoice,parseBackup} from '../dist/model.mjs';

const storageKey = 'minhas-invoices.v1';
const period = '2026-11';

function previousRecords() {
  const state = blank();
  Object.assign(state.settings, {name: 'Example Services', address: 'London', next: 17});
  state.clients.push({id: 'client', name: 'Example Client', address: 'London', email: ''});
  state.jobs.push({id: 'job', client: 'client', date: '2026-11-06',
    site: 'Large Commercial Building Entrance', note: '06/11–07/11', qty: 2, rate: 12000});
  const invoice = makeInvoice(state, {jobs: ['job'], client: 'client', period,
    number: 'INV-000016', date: '2026-11-30', due: '2026-12-15'});
  for (const line of invoice.lines) delete line.jobs;
  invoice.issued = true;
  invoice.payments.push({id: 'payment', amount: 10000, date: '2026-12-02'});
  state.invoices.push(invoice);
  delete state.savedSites;
  return state;
}

async function openExisting(page, state, tab) {
  await page.goto('/');
  await page.evaluate(({storageKey, state}) => localStorage.setItem(storageKey, JSON.stringify(state)), {storageKey, state});
  await page.goto('/#' + tab);
  await page.reload();
}

test('old records open without rewriting storage and issued corrections reach the downloaded PDF', async ({page}) => {
  const original = previousRecords();
  await openExisting(page, original, 'invoices');
  await page.getByRole('button', {name: /INV-000016/}).click();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey)).toEqual(original);

  await page.getByRole('button', {name: 'Edit PDF'}).click();
  await page.getByLabel('Subject (optional)').fill('Updated services');
  await page.getByRole('textbox', {name: /^Description/}).fill('Building entrance');
  await page.getByLabel('Service dates (optional)').fill('06/11/2026, 07/11/2026');
  await page.getByLabel('Service notes (optional)').fill('Extra service dates recorded');
  await page.getByLabel('Quantity').fill('3');
  await page.getByRole('button', {name: 'Save changes'}).click();
  await expect(page.getByRole('heading', {name: 'INV-000016'})).toBeVisible();
  await expect(page.getByText('£260.00', {exact: true})).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', {name: 'Download PDF'}).click(),
  ]);
  expect(download.suggestedFilename()).toBe('INV-000016.pdf');
  const pdf = await readFile(await download.path(), 'utf8');
  expect(pdf).toMatch(/^%PDF-1.4/);
  expect(pdf).toContain('Building entrance');
  expect(pdf).toContain('Subject: Updated services');
  expect(pdf).toContain('06/11/2026, 07/11/2026');
  expect(pdf).toContain('360.00');

  await page.reload();
  const stored = parseBackup(await page.evaluate(key => localStorage.getItem(key), storageKey));
  expect(stored.jobs).toEqual(original.jobs);
  expect(stored.clients).toEqual(original.clients);
  expect(stored.settings).toEqual(original.settings);
  const [before] = original.invoices;
  const [after] = stored.invoices;
  expect(after).toMatchObject({id: before.id, number: before.number, issued: true,
    jobs: before.jobs, payments: before.payments, total: 36000});
});

test('mobile job actions fit narrow screens and a job can reuse a site without a service date', async ({page}) => {
  await page.setViewportSize({width: 320, height: 740});
  await openExisting(page, previousRecords(), 'trabalhos');
  await page.getByLabel("Year").selectOption("2026");
  await page.getByLabel('Month', {exact: false}).selectOption('11');
  const invoiceAction = page.getByRole('button', {name: 'View invoice'});
  await expect(invoiceAction).toBeVisible();
  const edge = await invoiceAction.evaluate(button => ({
    action: button.getBoundingClientRect().right,
    container: button.closest('.table-scroll').getBoundingClientRect().right,
  }));
  expect(edge.action).toBeLessThanOrEqual(edge.container);
  await invoiceAction.click();
  await page.getByRole('button', {name: 'Close', exact: true}).click();

  await page.getByRole('button', {name: '+ Job'}).click();
  const site = page.getByLabel('Site or service', {exact: true});
  await expect(site).toHaveCSS('font-size', '16px');
  await site.focus();
  await page.getByLabel('Saved sites and services').selectOption('Large Commercial Building Entrance');
  await expect(site).toHaveValue('Large Commercial Building Entrance');
  await page.getByLabel('Notes (optional)').fill('12/11 and 14/11');
  await page.getByRole('button', {name: 'Save job'}).click();
  await expect(page.getByRole('heading', {name: '2 jobs'})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect(await page.evaluate(() => visualViewport.scale)).toBe(1);
  const stored = parseBackup(await page.evaluate(key => localStorage.getItem(key), storageKey));
  expect(stored.jobs[1]).toMatchObject({date: '', period, note: '12/11 and 14/11'});

  await page.getByRole('button', {name: 'Create invoice'}).click();
  await page.getByRole('button', {name: 'Create draft'}).click();
  await expect(page.getByRole('heading', {name: 'INV-000017'})).toBeVisible();
  await page.getByRole('button', {name: 'Mark as issued'}).click();
  await page.getByRole('button', {name: 'Record payment'}).click();
  await page.getByRole('button', {name: 'Save payment'}).click();
  const final = parseBackup(await page.evaluate(key => localStorage.getItem(key), storageKey));
  expect(final.invoices[0]).toEqual(stored.invoices[0]);
  expect(final.invoices[1]).toMatchObject({issued: true, jobs: [stored.jobs[1].id], payments: [{amount: 12000}]});
});

test('original rounding and payments are protected when editing issued invoices', () => {
  const state = previousRecords();
  const [invoice] = state.invoices;
  invoice.lines[0].amount = 23999;
  invoice.total = 23999;
  const fields = {...invoice, subject: 'Correction'};
  const edit = {site: 'New description', qty: '2', rate: '120.00', dates: '06/11/2026', notes: ''};
  const [original] = issuedLineSources(state, invoice);
  const revise = values => editIssuedInvoice(state, invoice, fields, [{original, values}], []);
  const revised = revise(edit);
  expect(revised.total).toBe(23999);
  expect(revised.payments).toEqual(invoice.payments);
  expect(invoice.subject).toBe('');
  expect(() => revise({...edit, rate: '10.00'})).toThrow(/payments already recorded/);
  expect(() => revise({...edit, dates: '31/11/2026'})).toThrow(/DD\/MM\/YYYY/);
});

test('saving from an older tab cannot overwrite newer records', async ({page}) => {
  const original = previousRecords();
  await openExisting(page, original, 'trabalhos');
  await page.getByRole('button', {name: '+ Job'}).click();
  await page.getByLabel('Site or service', {exact: true}).fill('Stale update');
  const updated = {...original, savedSites: ['Newer site']};
  await page.evaluate(({storageKey, updated}) => localStorage.setItem(storageKey, JSON.stringify(updated)), {storageKey, updated});
  await page.getByRole('button', {name: 'Save job'}).click();
  await expect(page.getByRole('alert')).toContainText('changed in another window');
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey)).toEqual(updated);
});

test('an issued invoice can replace jobs and edit its printed billing details', async ({page}) => {
  const original = previousRecords();
  const [previous] = original.invoices;
  original.jobs.push({id: 'available', client: 'client', period, date: '', site: 'Unbilled service',
    note: '', qty: 1, rate: 15000});
  await openExisting(page, original, 'invoices');
  await page.getByRole('button', {name: /INV-000016/}).click();
  await page.getByRole('button', {name: 'Edit PDF'}).click();
  await page.getByRole('button', {name: 'Remove line'}).click();
  await page.getByRole('button', {name: 'Save changes'}).click();
  await expect(page.getByRole('alert')).toContainText('Keep at least one line');
  await page.getByLabel('Existing jobs').selectOption('available');
  await page.getByRole('button', {name: 'Add existing job'}).click();
  await page.getByRole('button', {name: '+ New job'}).click();
  const newLine = page.locator('[data-issued-line]').last();
  await newLine.getByRole('textbox', {name: /^Description/}).fill('New service');
  await newLine.getByLabel('Service dates (optional)').fill('12/11/2026, 14/11/2026');
  await page.getByText('Billing and payment details', {exact: true}).click();
  await page.getByLabel('Sender name').fill('Corrected sender');
  await page.getByLabel('Billing address').fill('Corrected customer address');
  await page.getByLabel('Payment instructions (optional)').fill('Corrected payment instructions');
  await page.getByLabel('Invoice number').fill('INV-000016-R');
  await page.getByRole('button', {name: 'Save changes'}).click();
  await expect(page.getByRole('heading', {name: 'INV-000016-R'})).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', {name: 'Download PDF'}).click(),
  ]);
  const pdf = (await readFile(await download.path())).toString();
  expect(pdf).toContain('Corrected sender');
  expect(pdf).toContain('Corrected customer address');
  expect(pdf).toContain('Corrected payment instructions');
  expect(pdf).toContain('New service');
  expect(pdf).toContain('Unbilled service');
  expect(pdf).not.toContain('Large Commercial Building Entrance');

  const stored = parseBackup(await page.evaluate(key => localStorage.getItem(key), storageKey));
  const [revised] = stored.invoices;
  expect(revised).toMatchObject({id: previous.id, issued: true, payments: previous.payments, total: 27000});
  expect(stored.jobs.slice(0,2)).toEqual(original.jobs);
  expect(stored.jobs[2]).toMatchObject({site: 'New service', period, date: '', note: '12/11/2026, 14/11/2026'});
  expect(revised.jobs).toEqual(['available', stored.jobs[2].id]);
  expect(stored.settings).toEqual(original.settings);
  expect(stored.clients).toEqual(original.clients);
  await page.getByRole('button', {name: 'Close', exact: true}).click();
  await page.getByRole('link', {name: 'Jobs', exact: true}).click();
  await page.getByLabel('Year').selectOption('2026');
  await page.getByLabel('Month', {exact: false}).selectOption('11');
  const releasedJob = page.getByRole('row').filter({hasText: 'Large Commercial Building Entrance'});
  await expect(releasedJob.getByText('To invoice')).toBeVisible();
});

test('one job can be released from a grouped line on an older invoice', async ({page}) => {
  const original = previousRecords();
  original.jobs.push({...original.jobs[0], id: 'second', date: '2026-11-11', note: '', qty: 1});
  const legacy = makeInvoice({...original, invoices: []}, {jobs: ['job', 'second'],
    client: 'client', period, number: 'INV-000016', date: '2026-11-30', due: '2026-12-15'});
  legacy.issued = true;
  legacy.lines[0].site = 'Description previously edited in the PDF';
  delete legacy.lines[0].jobs;
  original.invoices = [legacy];
  await openExisting(page, original, 'invoices');
  await page.getByRole('button', {name: /INV-000016/}).click();
  await page.getByRole('button', {name: 'Edit PDF'}).click();
  await page.getByText('Linked jobs (2)', {exact: true}).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('listitem').filter({hasText: '11/11/2026'}).getByRole('button', {name: 'Remove job'}).click();
  await page.getByRole('button', {name: 'Save changes'}).click();
  await expect(page.getByRole('heading', {name: 'INV-000016'})).toBeVisible();
  const stored = parseBackup(await page.evaluate(key => localStorage.getItem(key), storageKey));
  expect(stored.jobs).toEqual(original.jobs);
  expect(stored.invoices[0]).toMatchObject({jobs: ['job'], total: 24000, lines: [{jobs: ['job'], qty: 2}]});
});

test('the jobs total includes earlier periods and updates after saving and deleting a job', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  await openExisting(page, previousRecords(), 'trabalhos');
  const total = page.getByRole('region', {name: 'All-time jobs total'});
  await expect(total).toContainText('£240.00');
  await expect(page.getByRole('heading', {name: '0 jobs'})).toBeVisible();

  await page.getByRole('button', {name: '+ Job'}).click();
  await page.getByLabel('Site or service', {exact: true}).fill('December job');
  await page.getByLabel('Rate (£)').fill('73.50');
  await page.getByRole('button', {name: 'Save job'}).click();
  await expect(total).toContainText('£313.50');

  await page.getByRole('button', {name: 'Edit', exact: true}).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect(total).toContainText('£240.00');
  await expect(page.getByRole('heading', {name: '0 jobs'})).toBeVisible();
});

test('All shows issued invoices across periods in issue order with their statuses', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  const state = previousRecords();
  state.invoices[0].id = 'latest-legacy';
  const [legacy] = state.invoices;
  state.invoices.push(
    {...legacy, id: 'paid', number: 'INV-2025', period: '2025-05', date: '2025-05-31',
      due: '2025-06-10', jobs: [], payments: [{id: 'paid-full', amount: legacy.total, date: '2025-06-01'}]},
    {...legacy, id: 'draft', issued: false, number: 'INV-DRAFT', period: '2024-01', date: '2024-01-31',
      due: '2027-01-10', jobs: [], payments: []},
  );
  await openExisting(page, state, 'invoices');
  const rows = page.locator('#invoice-results .record');
  await expect(rows).toHaveText([/INV-000016.*5 days overdue/s, /INV-2025.*Paid/s]);
  await expect(page.getByLabel('Year')).toBeHidden();

  const search = page.getByRole('searchbox', {name: 'Search invoices'});
  await search.fill('inv-2025');
  await expect(rows).toHaveText([/INV-2025/]);
  await search.clear();
  await page.getByRole('button', {name: 'Drafts', exact: true}).click();
  await page.getByLabel('Year').selectOption('2024');
  await page.getByLabel('Month', {exact: false}).selectOption('01');
  await rows.first().click();
  await page.getByRole('button', {name: 'Mark as issued'}).click();
  await page.getByRole('button', {name: 'Close', exact: true}).click();
  await page.getByRole('button', {name: 'All', exact: true}).click();
  await expect(rows).toHaveText([/INV-DRAFT.*Outstanding/s, /INV-000016/s, /INV-2025/s]);

  await page.reload();
  await expect(rows).toHaveText([/INV-DRAFT/, /INV-000016/, /INV-2025/]);
});
