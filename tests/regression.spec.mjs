import {expect,test} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {invoicePdf} from '../dist/pdf.mjs';
import {blank,makeInvoice,parseBackup,preservePublished,addPayment,report} from '../dist/model.mjs';

const storageKey = 'minhas-invoices.v1';
const period = '2026-11';

function previousRecords() {
  const state = blank();
  Object.assign(state.settings, {name: 'Example Services', address: 'London', contact:'office@example.test', next: 17});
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

async function issueDraft(page, date) {
  await page.getByRole('button', {name: 'Mark as issued'}).click();
  if(date) await page.getByLabel('Supply date or start date').fill(date);
  await page.getByRole('button', {name:'Confirm issue'}).click();
}
async function downloadedPdf(page) {
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download PDF',exact:true}).click()]);
  return readFile(await download.path());
}

test('the published legacy PDF retains its original bytes', () => {
  const fixture={issued:true,number:'LEG-000007',date:'2025-11-30',due:'2025-12-10',period:'2025-11',
    sender:{name:'Café Services',address:'Original address',contact:'',payment:'',utr:''},
    client:{name:'Original Client',address:'Original client address'},
    lines:[{site:'Ground floor',qty:1,rate:3333,amount:3332,dates:[],notes:[]}],total:3332};
  expect(createHash('sha256').update(invoicePdf(fixture)).digest('hex')).toBe('f65cb7ebf71703aa32eec7272cf5a83f97b2fe06c0180c1d07e3e82671364e48');
});

test('a replacement is issued independently and the original record and PDF stay intact', async ({page}) => {
  const original=previousRecords();
  original.invoices[0].payments=[];
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
  await openExisting(page,original,'invoices');
  const originalRow=page.locator('#invoice-results').getByRole('button',{name:/INV-000016/});
  await originalRow.click();
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),storageKey)).toEqual(original);
  const legacyBytes=await downloadedPdf(page);
  await expect(page.getByRole('button',{name:'Edit PDF'})).toHaveCount(0);
  await page.getByRole('button',{name:'Create replacement'}).click();
  await page.getByRole('textbox',{name:/Reason for replacement/}).fill('Updated scope');
  await page.getByRole('textbox',{name:/^Description/}).fill('Corrected service');
  await page.getByLabel('Quantity').fill('3');
  await page.getByRole('button',{name:'Save replacement draft'}).click();
  await expect(page.getByRole('heading',{name:'INV-000017'})).toBeVisible();
  await issueDraft(page);
  await expect(page.getByRole('dialog').locator('.pill')).toHaveText('Outstanding');
  expect((await downloadedPdf(page)).toString()).toContain('Replaces invoice: INV-000016');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await expect(originalRow).toContainText('Replaced');
  await originalRow.click();
  expect(await downloadedPdf(page)).toEqual(legacyBytes);
  const final=parseBackup(await page.evaluate(key=>localStorage.getItem(key),storageKey));
  expect(final.invoices[0]).toEqual(original.invoices[0]);
  expect(final.jobs).toEqual(original.jobs);
  expect(final.invoices[1]).toMatchObject({replaces:original.invoices[0].id,documentVersion:2,total:36000});
  expect(report(final,period)).toEqual([24000,36000,0,36000]);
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
  await issueDraft(page,'2026-11-12');
  await page.getByRole('button', {name: 'Record payment'}).click();
  await page.getByRole('button', {name: 'Save payment'}).click();
  const final = parseBackup(await page.evaluate(key => localStorage.getItem(key), storageKey));
  expect(final.invoices[0]).toEqual(stored.invoices[0]);
  expect(final.invoices[1]).toMatchObject({issued: true, jobs: [stored.jobs[1].id], payments: []});
  expect(final.paymentEvents[0]).toMatchObject({invoice:final.invoices[1].id,amount:12000});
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

test('jobs start in all periods and the total follows the selected month or year', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  const state=previousRecords();
  state.jobs.push({...state.jobs[0], id: 'previous-year', date: '2025-12-16', qty: 1});
  await openExisting(page, state, 'trabalhos');
  const total = page.getByRole('region', {name: 'Jobs total'});
  const year = page.getByLabel('Year', {exact: true});
  const month = page.getByLabel('Month', {exact: true});
  await expect(total).toContainText('All periods');
  await expect(total).toContainText('£360.00');
  await expect(year).toHaveValue('');
  await expect(month).toBeDisabled();
  await year.selectOption('2026');
  await month.selectOption('11');
  await expect(total).toContainText('November 2026');
  await expect(total).toContainText('£240.00');
  await month.selectOption({label: 'All months'});
  await year.selectOption('2025');
  await expect(total).toContainText('Full year 2025');
  await expect(total).toContainText('£120.00');
  await year.selectOption('2026');
  await expect(total).toContainText('Full year 2026');
  await expect(total).toContainText('£240.00');

  await page.getByRole('button', {name: '+ Job'}).click();
  await expect(page.getByLabel('Service month')).toHaveValue('2026-12');
  await page.getByLabel('Site or service', {exact: true}).fill('December job');
  await page.getByLabel('Rate (£)').fill('73.50');
  await page.getByRole('button', {name: 'Save job'}).click();
  await expect(total).toContainText('£313.50');
  await expect(month).toHaveValue('');
  await page.getByRole('link', {name: 'Overview'}).click();
  await page.getByLabel('Year', {exact: true}).selectOption('2026');
  await page.getByLabel('Month', {exact: true}).selectOption('02');
  await page.getByRole('link', {name: 'Jobs', exact: true}).click();
  await expect(total).toContainText('£313.50');
  await month.selectOption('12');
  await expect(total).toContainText('£73.50');

  await page.getByRole('button', {name: 'Edit', exact: true}).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect(total).toContainText('£0.00');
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
      due: '2027-01-10', jobs: [], lines: [{...legacy.lines[0],dates:['2024-01-10']}], payments: []},
  );
  await openExisting(page, state, 'invoices');
  const rows = page.locator('#invoice-results .record');
  await expect(rows).toHaveText([/INV-000016.*5 days overdue/s, /INV-2025.*Paid/s]);
  await expect(page.getByLabel('Year')).toHaveValue('');

  const search = page.getByRole('searchbox', {name: 'Search invoices'});
  await search.fill('inv-2025');
  await expect(rows).toHaveText([/INV-2025/]);
  await search.clear();
  await page.getByRole('button', {name: 'Drafts', exact: true}).click();
  await page.getByLabel('Year').selectOption('2024');
  await page.getByLabel('Month', {exact: false}).selectOption('01');
  await rows.first().click();
  await issueDraft(page);
  await page.getByRole('button', {name: 'Close', exact: true}).click();
  await page.getByRole('button', {name: 'All', exact: true}).click();
  await page.getByLabel('Year').selectOption('');
  await expect(rows).toHaveText([/INV-DRAFT.*Outstanding/s, /INV-000016/s, /INV-2025/s]);

  await page.reload();
  await expect(rows).toHaveText([/INV-DRAFT/, /INV-000016/, /INV-2025/]);
});

test('marking an invoice paid records only its remaining balance and refreshes the list', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
  const state = previousRecords();
  await openExisting(page, state, 'invoices');
  const row = page.getByRole('button', {name: /INV-000016/});
  await expect(row).toContainText('Part-paid');
  await row.click();
  await page.getByRole('button', {name: 'Mark as paid'}).click();
  await expect(page.getByText(/Record the remaining £140.00/)).toBeVisible();
  await expect(page.getByLabel('Payment date')).toHaveValue('2026-12-11');
  await page.getByRole('button', {name: 'Back', exact: true}).click();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey)).toEqual(state);

  await page.getByRole('button', {name: 'Mark as paid'}).click();
  await page.getByLabel('Payment date').fill('2026-12-10');
  await page.getByRole('button', {name: 'Confirm payment'}).click();
  await expect(page.getByRole('dialog').locator('.pill')).toHaveText('Paid');
  await expect(page.getByRole('button', {name: 'Mark as paid'})).toBeHidden();
  await page.getByRole('button', {name: 'Close', exact: true}).click();
  await expect(row.locator('.pill')).toHaveText('Paid');
  const stored=parseBackup(await page.evaluate(key => localStorage.getItem(key), storageKey));
  expect(stored.invoices[0]).toEqual(state.invoices[0]);
  expect(stored.paymentEvents).toMatchObject([{invoice:state.invoices[0].id,amount:14000,date:'2026-12-10'}]);
});

test('the app entrance plays once and respects reduced motion', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.addInitScript(() => {
    window.entrances=0;
    document.addEventListener('animationstart', event => {
      if(event.target.id==='app' && event.animationName==='app-enter') window.entrances++;
    });
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.entrances)).toBe(1);
  await page.getByRole('link', {name: 'Jobs', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Jobs', exact: true})).toBeVisible();
  await expect.poll(() => page.locator('#app').evaluate(el => el.getAnimations().length)).toBe(0);
  expect(await page.evaluate(() => window.entrances)).toBe(1);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.reload();
  await expect(page.locator('#app')).toHaveCSS('animation-name', 'none');
});


test('status filters start across service periods and receipts use payment dates', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  await openExisting(page,previousRecords(),'invoices');
  const rows=page.locator('#invoice-results .record');
  await page.getByRole('button',{name:'Overdue',exact:true}).click();
  await expect(rows).toHaveCount(1);
  await page.getByLabel('Year').selectOption('2026');
  await page.getByLabel('Month',{exact:true}).selectOption('12');
  await expect(rows).toHaveCount(0);
  await page.getByLabel('Year').selectOption('');
  await expect(rows).toHaveCount(1);
  await page.getByRole('link',{name:'Overview',exact:true}).click();
  const metrics=page.getByRole('region',{name:'Period totals'});
  await expect(metrics.locator('.metric').filter({hasText:'Net recorded cash'})).toContainText('£100.00');
  await expect(metrics.locator('.metric').filter({hasText:'Outstanding'})).toContainText('£140.00');
  await page.getByLabel('Year',{exact:true}).selectOption('2026');
  await page.getByLabel('Month',{exact:true}).selectOption('11');
  await expect(metrics.locator('.metric').filter({hasText:'Net recorded cash'})).toContainText('£0.00');
});

test('changing payment status preserves issued data, and reversal keeps a reason and history', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
  const original=previousRecords();
  await openExisting(page,original,'invoices');
  await page.locator('#invoice-results .record').click();
  await page.getByRole('button',{name:'Mark as paid'}).click();
  const date=page.getByLabel('Payment date',{exact:true});
  await date.fill('2026-12-20');
  expect(await date.evaluate(el=>el.validity.rangeOverflow)).toBe(true);
  await page.getByRole('button',{name:'Confirm payment'}).click();
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),storageKey)).toEqual(original);
  await date.fill('2026-12-11');
  await page.getByRole('button',{name:'Confirm payment'}).click();
  await page.getByText('Payment history',{exact:true}).click();
  await page.getByRole('row').filter({hasText:'11/12/2026'}).getByRole('button',{name:'Reverse'}).click();
  await page.getByRole('textbox',{name:'Reason'}).fill('Duplicate bank entry');
  await page.getByRole('button',{name:'Confirm reversal'}).click();
  await page.getByText('Payment history',{exact:true}).click();
  await expect(page.getByText(/Duplicate bank entry/)).toBeVisible();
  const stored=parseBackup(await page.evaluate(key=>localStorage.getItem(key),storageKey));
  expect(stored.invoices).toEqual(original.invoices);
  expect(stored.paymentEvents[1]).toMatchObject({reverses:stored.paymentEvents[0].id,reason:'Duplicate bank entry'});
});

test('backup restore blocks an older snapshot and previews a clean restore', async ({page}) => {
  const original=previousRecords();
  await openExisting(page,original,'dados');
  const input=page.locator('#backup-file');
  const backup=data=>({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  await input.setInputFiles(backup({...original,invoices:[]}));
  await expect(page.locator('#toast')).toContainText('would overwrite issued invoices');
  await input.setInputFiles(backup(original));
  await expect(page.getByRole('heading',{name:'Preview backup'})).toBeVisible();
  await expect(page.getByText(/1 issued invoices/)).toBeVisible();
  await page.getByRole('button',{name:'Close',exact:true}).click();
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),storageKey)).toEqual(original);

  await page.evaluate(key=>localStorage.removeItem(key),storageKey);
  await page.reload();
  await input.setInputFiles(backup(original));
  await page.getByRole('button',{name:'Restore backup'}).click();
  await expect(page.locator('#toast')).toContainText('Backup imported');
  const stored=parseBackup(await page.evaluate(key=>localStorage.getItem(key),storageKey));
  expect(stored.invoices).toEqual(original.invoices);
  expect(()=>preservePublished(stored,{...stored,invoices:[{...stored.invoices[0],number:'changed'}]})).toThrow(/overwrite/);
});

test('new drafts preserve per-job rounding and the model rejects future payments', () => {
  const state=previousRecords();
  const jobs=Array.from({length:4},(_,i)=>({...state.jobs[0],id:'new-'+i,qty:.25,rate:3333}));
  state.jobs.push(...jobs);
  const draft=makeInvoice(state,{jobs:jobs.map(job=>job.id),client:'client',period,number:'R-1',date:'2026-11-30',due:'2026-12-10'});
  expect(draft.lines).toHaveLength(4);
  expect(draft.lines.every(line=>line.qty===.25 && line.rate===3333 && line.amount===833)).toBe(true);
  expect(draft.total).toBe(3332);
  expect(()=>addPayment(state,state.invoices[0],100,'2999-01-01')).toThrow(/no later than today/);
});

test('new invoices download a Unicode PDF with confirmed supply dates', async ({page}) => {
  const state=previousRecords();
  state.invoices=[];
  state.clients[0].name='Łódź Café';
  state.jobs[0].site='Święta';
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
  await openExisting(page,state,'trabalhos');
  await page.getByLabel('Year',{exact:true}).selectOption('2026');
  await page.getByLabel('Month',{exact:true}).selectOption('11');
  await page.getByRole('searchbox',{name:'Search jobs'}).fill('swieta');
  await page.getByLabel('Billing status').selectOption('unbilled');
  await expect(page.getByRole('region',{name:'Jobs total'})).toContainText('£240.00');
  await page.getByRole('button',{name:'Create invoice'}).click();
  await page.getByRole('button',{name:'Create draft'}).click();
  await issueDraft(page);
  const pdf=await downloadedPdf(page);
  expect(pdf.toString()).toContain('/ToUnicode');
  expect(pdf.toString()).toContain('Supply  06/11/2026');
  expect(pdf.toString()).toContain('office@example.test');
  const stored=parseBackup(await page.evaluate(key=>localStorage.getItem(key),storageKey));
  expect(stored.invoices[0]).toMatchObject({documentVersion:2,supplyFrom:'2026-11-06',supplyTo:'2026-11-06'});
  await page.reload();
  await page.locator('#invoice-results .record').click();
  expect(await downloadedPdf(page)).toEqual(pdf);
});

test('receipts CSV protects spreadsheet cells and preserves the payment date', async ({page}) => {
  const state=previousRecords();
  state.invoices[0].client.name='=Example Client';
  await openExisting(page,state,'dados');
  const [download]=await Promise.all([
    page.waitForEvent('download'),page.getByRole('button',{name:'Download receipts CSV'}).click(),
  ]);
  const csv=await readFile(await download.path(),'utf8');
  expect(csv).toContain('"INV-000016","\'=Example Client","2026-12-02","100.00"');
});

test('accounting splits the UK tax-year boundary and keeps the saved closing version', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
  const state=previousRecords();
  state.invoices[0].payments=[
    {id:'april-5',amount:4000,date:'2026-04-05'},
    {id:'april-6',amount:6000,date:'2026-04-06'}
  ];
  await openExisting(page,state,'accounting');
  const totals=page.getByRole('region',{name:'Tax year totals'});
  await expect(totals.locator('.metric').filter({hasText:'Income after refunds'})).toContainText('£60.00');
  await page.getByLabel('Tax year',{exact:true}).selectOption('2025');
  await expect(totals.locator('.metric').filter({hasText:'Income after refunds'})).toContainText('£40.00');
  await page.getByRole('button',{name:'+ Transaction',exact:true}).click();
  await page.getByLabel('Payment date').fill('2026-04-05');
  await page.getByLabel('Amount (£)',{exact:true}).fill('12.50');
  await page.getByLabel('Category',{exact:true}).selectOption('Stock and materials');
  await page.getByLabel('Description',{exact:true}).fill('Test supplies');
  await page.locator('input[name=evidence]').setInputFiles({name:'proof.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 fixture')});
  await page.getByRole('button',{name:'Save transaction'}).click();
  await expect(totals.locator('.metric').filter({hasText:'Recorded cash result'})).toContainText('£27.50');
  await page.getByRole('button',{name:'Year-end',exact:true}).click();
  await page.getByRole('button',{name:'Save closing version'}).click();
  await expect(page.getByText('Version 1',{exact:true})).toBeVisible();
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download accountant pack'}).click()]);
  const buffer=await readFile(await download.path());
  expect(buffer.readUInt32LE(0)).toBe(0x04034b50);
  expect(buffer.toString()).toContain('cash-book.csv');
  expect(buffer.toString()).toContain('proof.pdf');
  expect(buffer.toString()).toContain('invoices/');
});

test('bank import skips duplicates and requires a balanced match', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
  await openExisting(page,previousRecords(),'accounting');
  await page.getByRole('button',{name:'Bank review',exact:true}).click();
  const fixture={name:'bank.csv',mimeType:'text/csv',buffer:Buffer.from('Date,Description,Amount,ID\n2026-12-02,Invoice deposit,100.00,bank-1')};
  async function preview() {
    await page.getByRole('button',{name:'Import statement',exact:true}).click();
    await page.getByLabel('Account label').fill('Business');
    await page.locator('input[name=statement]').setInputFiles(fixture);
    await page.getByRole('button',{name:'Preview statement'}).click();
  }
  await preview();
  await expect(page.getByText('1 new lines · 0 duplicates skipped')).toBeVisible();
  await page.getByRole('button',{name:'Import new lines'}).click();
  await page.getByRole('button',{name:'Review',exact:true}).click();
  await page.getByRole('checkbox').check();
  await page.getByRole('textbox',{name:'Explanation'}).fill('Matches the invoice receipt.');
  await page.getByRole('button',{name:'Save bank review'}).click();
  await expect(page.getByText('Matched',{exact:true})).toBeVisible();
  await preview();
  await expect(page.getByText('0 new lines · 1 duplicates skipped')).toBeVisible();
});

test('a credit and refund preserve the original invoice and affect separate records', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
  const state=previousRecords();
  await openExisting(page,state,'invoices');
  await page.locator('#invoice-results .record').click();
  const before=await downloadedPdf(page);
  await page.getByRole('button',{name:'Issue credit note'}).click();
  await page.getByLabel('Credit amount (£)',{exact:true}).fill('180.00');
  await page.getByRole('textbox',{name:'Reason'}).fill('Agreed price adjustment');
  await page.getByRole('button',{name:'Issue credit note'}).click();
  await page.getByRole('button',{name:'Record refund'}).click();
  await expect(page.getByLabel('Refund amount (£)',{exact:true})).toHaveValue('40.00');
  await page.getByRole('button',{name:'Save refund'}).click();
  await expect(page.getByRole('dialog').locator('.pill')).toHaveText('Settled');
  expect(await downloadedPdf(page)).toEqual(before);
  const stored=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),storageKey);
  expect(stored.invoices).toEqual(state.invoices);
  expect(stored.books.entries[0]).toMatchObject({kind:'refund',amount:4000});
  expect(stored.books.credits[0]).toMatchObject({amount:18000});
});

test('CIS settles the gross balance and matches the net bank amount', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
  const state=previousRecords();
  state.invoices[0].payments=[];
  await openExisting(page,state,'invoices');
  await page.locator('#invoice-results .record').click();
  await page.getByRole('button',{name:'Record payment'}).click();
  await page.getByLabel('Amount received (£)',{exact:true}).fill('192.00');
  await page.getByLabel('CIS withheld (£, if applicable)',{exact:true}).fill('48.00');
  await page.getByRole('button',{name:'Save payment'}).click();
  await expect(page.getByRole('dialog').locator('.pill')).toHaveText('Paid');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('link',{name:'Accounting',exact:true}).click();
  const totals=page.getByRole('region',{name:'Tax year totals'});
  await expect(totals.locator('.metric').filter({hasText:'Income after refunds'})).toContainText('£240.00');
  await expect(totals.locator('.metric').filter({hasText:'CIS withheld'})).toContainText('£48.00');
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Export CSV'}).click()]);
  expect((await readFile(await download.path(),'utf8'))).toContain('"240","192","48"');
});

test('Overview and Jobs share the invoice period controls and text-only navigation fits on mobile', async ({page}) => {
  await page.setViewportSize({width:320,height:740});
  await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
  await openExisting(page,previousRecords(),'resumo');
  const nav=page.getByRole('navigation',{name:'Sections'});
  await expect(nav.locator('a span, a svg, a img')).toHaveCount(0);
  await expect(page.getByRole('button',{name:/^\+ (Job|Invoice|Client)$/})).toHaveCount(0);
  for(const view of ['Overview','Jobs','Invoices']) {
    await nav.getByRole('link',{name:view,exact:true}).click();
    const year=page.getByLabel('Year',{exact:true});
    const month=page.getByLabel('Month',{exact:true});
    await year.selectOption({label:'All periods'});
    await expect(month).toBeDisabled();
    if(view==='Overview') await expect(page.getByRole('region',{name:'Period totals'})).toContainText('£240.00');
    if(view==='Jobs') await expect(page.getByRole('region',{name:'Jobs total'})).toContainText('£240.00');
    await year.selectOption('2026');
    await expect(month).toBeEnabled();
    await expect(month).toHaveValue('');
    await month.selectOption('11');
    await expect(month).toHaveValue('11');
  }
  expect(await nav.evaluate(node=>node.scrollWidth)).toBeLessThanOrEqual(320);
});

test('transaction categories switch with type and transfer direction', async ({page}) => {
  await openExisting(page,previousRecords(),'accounting');
  await page.getByRole('button',{name:'+ Transaction',exact:true}).click();
  const category=page.getByLabel('Category',{exact:true});
  await expect(category.locator('option')).toHaveCount(14);
  await category.selectOption('Stock and materials');
  await page.getByRole('combobox',{name:/^Type/}).selectOption('income');
  await expect(category).toHaveValue('');
  await expect(category.locator('option')).toHaveText(['Choose a category','Turnover (sales and services)','Other business income']);
  await page.getByRole('combobox',{name:/^Type/}).selectOption('transfer');
  await expect(category.getByRole('option',{name:'Owner contribution'})).toHaveCount(1);
  await page.getByRole('combobox',{name:/^Transfer direction/}).selectOption('out');
  await expect(category.getByRole('option',{name:'Owner withdrawal'})).toHaveCount(1);
  await expect(category.getByRole('option',{name:'Owner contribution'})).toHaveCount(0);
  await page.getByRole('combobox',{name:/^Type/}).selectOption('advance');
  await category.selectOption('Customer overpayment');
  await page.getByLabel('Amount (£)',{exact:true}).fill('80.00');
  await page.getByLabel('Description',{exact:true}).fill('Sample deposit');
  await page.getByRole('button',{name:'Save transaction'}).click();
  await expect(page.locator('#app').getByText('Customer overpayment',{exact:true})).toBeVisible();
});

test('overview separates all recorded cash, outstanding invoices and current-month jobs', async ({page}) => {
  await page.setViewportSize({width:320,height:740});
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  const state=previousRecords();
  state.jobs.push({...state.jobs[0],id:'new-job',date:'2026-12-12',site:'December visit',qty:1,rate:9000});
  state.books={entries:[
    {id:'other-income',kind:'income',date:'2026-10-07',category:'Turnover',description:'Cash sale',amount:5000,reference:'',activity:''},
    {id:'expense',kind:'expense',date:'2026-12-08',category:'Materials',description:'Materials',amount:2500,reference:'',activity:''},
    {id:'transfer',kind:'transfer',date:'2026-12-09',category:'Owner contribution',description:'Owner transfer',amount:8000,reference:'',activity:''}
  ],bank:[],matches:[],closes:[],credits:[],deliveries:[]};
  await openExisting(page,state,'resumo');
  const totals=page.getByRole('region',{name:'Period totals'});
  await expect(page.getByLabel('Year',{exact:true})).toHaveValue('');
  await expect(page.getByLabel('Month',{exact:true})).toHaveValue('');
  await expect(totals.locator('.metric').filter({hasText:'Jobs recorded'})).toContainText('£330.00');
  await expect(totals.locator('.metric').filter({hasText:'Net recorded cash'})).toContainText('£125.00');
  const monthly=page.getByRole('region',{name:'Jobs this month'});
  await expect(monthly).toContainText('£90.00');
  await monthly.getByText('View this month’s jobs').click();
  await expect(monthly.getByText('December visit')).toBeVisible();
  await page.getByRole('button',{name:/October 2026.*Money in £50.00/}).click();
  await expect(page.getByLabel('Month',{exact:true})).toHaveValue('10');
  await expect(totals.locator('.metric').filter({hasText:'Net recorded cash'})).toContainText('£50.00');
  await expect(monthly).toContainText('£90.00');
  await page.getByRole('button',{name:'Jobs & invoices',exact:true}).click();
  await expect(page.getByRole('button',{name:/December 2026.*Jobs recorded £90.00/})).toBeVisible();
  expect(await page.locator('body').evaluate(node=>node.scrollWidth)).toBeLessThanOrEqual(320);
});
