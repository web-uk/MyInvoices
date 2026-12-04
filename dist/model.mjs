export const KEY = "minhas-invoices.v1";
export const currency = new Intl.NumberFormat("en-GB", {style:"currency",currency:"GBP"});
export const gbp = cents => currency.format(cents / 100);
export const dateLabel = value => value ? value.split("-").reverse().join("/") : "";
export const today = () => new Intl.DateTimeFormat("en-CA", {timeZone:"Europe/London",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export const nextDay = (iso, days) => {
  const date = new Date(iso + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + Number(days));
  return date.toISOString().slice(0,10);
};
export const isDay = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && nextDay(value,0) === value;
export const isMonth = value => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
export const jobPeriod = job => job.period ?? job.date.slice(0,7);
export const validJobPeriod = (period, date) =>
  isMonth(period) && (date === "" || (isDay(date) && date.slice(0,7) === period));
export const blank = () => ({
  version:1, settings:{name:"",address:"",contact:"",utr:"",payment:"",rate:12000,terms:10,prefix:"INV-",next:1},
  clients:[], jobs:[], invoices:[], savedSites:[]
});
export const id = () => globalThis.crypto.randomUUID();
const siteKey = name => name.trim().toLocaleLowerCase("en-GB");
const validSiteName = value => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 100;
export function siteChoices(state) {
  const names = new Map();
  for (const name of [...(state.savedSites ?? []), ...state.jobs.map(job=>job.site)]) {
    if (validSiteName(name) && !names.has(siteKey(name))) names.set(siteKey(name),name.trim());
  }
  return [...names.values()].sort((a,b)=>a.localeCompare(b,"en-GB"));
}
export function saveSite(state, value) {
  if (!validSiteName(value)) throw Error("Enter a site or service name of up to 100 characters.");
  const name=value.trim();
  const list=state.savedSites ??= [];
  const existing=list.find(item=>siteKey(item)===siteKey(name));
  if (existing) return {name:existing,added:false};
  list.push(name);
  return {name,added:true};
}
export const jobTotal = job => Math.round(job.qty * job.rate);
export const paid = invoice => invoice.payments.reduce((total, payment) => total + payment.amount, 0);
export const outstanding = invoice => invoice.total - paid(invoice);
export const daysForMonth = (year,month) => `${year}-${String(month).padStart(2,"0")}`;
export function daysOverdue(due, date = today()) {
  return Math.max(0, Math.round((Date.parse(date) - Date.parse(due)) / 86_400_000));
}
export function receivables(invoices, date = today()) {
  const groups = [0, 0, 0, 0, 0];
  for (const invoice of invoices) {
    if (!invoice.issued) continue;
    const days = daysOverdue(invoice.due, date);
    const index = days === 0 ? 0 : days <= 15 ? 1 : days <= 30 ? 2 : days <= 45 ? 3 : 4;
    groups[index] += outstanding(invoice);
  }
  return groups;
}
export function status(invoice, date = today()) {
  if (!invoice.issued) return ["Draft","draft"];
  if (!outstanding(invoice)) return ["Paid","paid"];
  if (invoice.due < date) return ["Overdue","overdue"];
  if (paid(invoice)) return ["Part-paid","partial"];
  return ["Outstanding","open"];
}
export function moneyInput(value) {
  const raw = String(value).trim().replace(",",".");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(raw)) throw Error("Enter an amount in pounds with up to two decimal places.");
  return Math.round(Number(raw) * 100);
}
export function makeInvoice(state, form) {
  const {jobs:ids, client:clientId, period, number, date, due, order="", subject=""} = form;
  const client = state.clients.find(item => item.id === clientId);
  const source = ids.map(key => state.jobs.find(job => job.id === key));
  const used = new Set(state.invoices.flatMap(inv => inv.jobs));
  if (!state.settings.name.trim() || !state.settings.address.trim()) throw Error("Enter your name and address in Settings before creating an invoice.");
  if (!client?.address.trim()) throw Error("Enter the client's address before creating an invoice.");
  if (!isDay(date) || !isDay(due) || due < date) throw Error("Enter an invoice date and a due date on or after it.");
  if (!number.trim() || state.invoices.some(item => item.number.toLowerCase() === number.trim().toLowerCase())) throw Error("Enter a unique invoice number.");
  if (!source.length || new Set(ids).size !== ids.length || source.some(job => !job || used.has(job.id) || job.client !== clientId || jobPeriod(job) !== period)) throw Error("Select available jobs for this client and service month.");
  const groups = new Map();
  for (const job of source.sort((a,b) => a.date.localeCompare(b.date))) {
    const key = JSON.stringify([job.site.toLocaleLowerCase("en-GB"), job.rate]);
    if (!groups.has(key)) groups.set(key,{site:job.site,rate:job.rate,qty:0,amount:0,dates:[],notes:[]});
    const line = groups.get(key);
    line.qty = Math.round((line.qty + job.qty) * 100) / 100;
    line.amount += jobTotal(job);
    if (job.date && !line.dates.includes(job.date)) line.dates.push(job.date);
    if (job.note) line.notes.push(job.date ? `${dateLabel(job.date)}: ${job.note}` : job.note);
  }
  const lines = [...groups.values()];
  return {
    id:id(), number:number.trim(), date, due, period, order:order.trim(), subject:subject.trim(), client:{...client}, sender:{...state.settings},
    jobs:[...ids], lines, total:lines.reduce((a,b)=>a+b.amount,0), issued:false, payments:[]
  };
}
export function editIssuedInvoice(invoice, fields, edits) {
  if (!invoice?.issued) throw Error("Open an issued invoice to edit its PDF.");
  const {date,due,order,subject}=fields;
  if (!isDay(date) || !isDay(due) || due<date) throw Error("Enter an invoice date and a due date on or after it.");
  if (edits.length!==invoice.lines.length) throw Error("The invoice lines have changed. Reopen the editor.");
  const lines=invoice.lines.map((original,index)=>{
    const {site,dates:dateList,notes:noteText}=edits[index];
    const qty=Number(edits[index].qty);
    const rate=moneyInput(edits[index].rate);
    const dates=dateList ? dateList.split(",").map(value=>value.trim().split("/").reverse().join("-")) : [];
    if (!site || !quantity(qty) || Math.round(qty*100)/100!==qty) throw Error("Enter a description and a positive quantity with up to two decimal places for each line.");
    if (!dates.every(isDay)) throw Error("Enter service dates as DD/MM/YYYY, separated by commas.");
    const notes=noteText===original.notes.join("\n") ? original.notes : noteText.split("\n").filter(Boolean);
    // Keep amounts from grouped jobs when their displayed quantity and rate are unchanged.
    const amount=qty===original.qty && rate===original.rate ? original.amount : jobTotal({qty,rate});
    return {...original,site,qty,rate,amount,dates,notes};
  });
  const total=lines.reduce((sum,line)=>sum+line.amount,0);
  if (!Number.isSafeInteger(total)) throw Error("The invoice total is too large.");
  if (total<paid(invoice)) throw Error("The revised total cannot be lower than the payments already recorded.");
  return {...invoice,date,due,order,subject,lines,total};
}
export function addPayment(invoice, amount, date) {
  if (!invoice.issued || !Number.isSafeInteger(amount) || amount <= 0 || amount > outstanding(invoice) || !isDay(date)) throw Error("Enter a payment date and a positive amount no greater than the outstanding balance.");
  invoice.payments.push({id:id(),amount,date});
}
export function report(state, period) {
  let worked=0, billed=0, received=0, open=0;
  for (const job of state.jobs) if (jobPeriod(job).startsWith(period)) worked += jobTotal(job);
  for (const inv of state.invoices) {
    if (!inv.issued || !inv.period.startsWith(period)) continue;
    billed += inv.total;
    received += paid(inv);
    open += outstanding(inv);
  }
  return [worked,billed,received,open];
}
export function nextReference(state) {
  let sequence = state.settings.next;
  let number;
  const taken = new Set(state.invoices.map(item=>item.number.toLowerCase()));
  do { number = state.settings.prefix + String(sequence++).padStart(6,"0"); } while (taken.has(number.toLowerCase()));
  return {number,sequence};
}

const string = value => typeof value === "string";
const cents = value => Number.isSafeInteger(value) && value >= 0;
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
function profile(s) {
  return record(s) && ["name","address","contact","utr","payment","prefix"].every(key=>string(s[key])) &&
    cents(s.rate) && cents(s.terms) && s.terms <= 365 && cents(s.next) && s.next > 0 && s.next <= 100000000;
}
const customer = c => record(c) && ["id","name","address","email"].every(key=>string(c[key]));
const quantity = n => Number.isFinite(n) && n > 0 && n <= 1000000;
const distinct = list => new Set(list).size === list.length;
export function parseBackup(text) {
  const value = JSON.parse(text);
  const {settings, clients, jobs, invoices, savedSites} = value || {};
  const list = (items, validator) => Array.isArray(items) && items.every(validator);
  const valid = value?.version===1 && (savedSites===undefined || list(savedSites,validSiteName)) && profile(settings) && list(clients,customer) &&
    distinct(clients.map(c=>c.id)) &&
    list(jobs,j=>record(j) && ["id","client","site","note"].every(k=>string(j[k])) && clients.some(c=>c.id===j.client) && string(j.date) && validJobPeriod(jobPeriod(j),j.date) && quantity(j.qty) && cents(j.rate)) &&
    distinct(jobs.map(j=>j.id)) &&
    list(invoices,i=>record(i) && ["id","number"].every(k=>string(i[k])) && isDay(i.date) && isDay(i.due) && i.due>=i.date &&
      isMonth(i.period) && (i.order===undefined || string(i.order)) && (i.subject===undefined || string(i.subject)) && customer(i.client) && profile(i.sender) && typeof i.issued==="boolean" &&
      cents(i.total) && list(i.jobs,j=>string(j) && jobs.some(item=>item.id===j)) &&
      list(i.lines,l=>record(l) && string(l.site) && cents(l.rate) && quantity(l.qty) && cents(l.amount) && list(l.dates,isDay) && list(l.notes,string)) &&
      list(i.payments,p=>record(p) && string(p.id) && cents(p.amount) && p.amount>0 && isDay(p.date)) &&
      (i.issued || !i.payments.length) && i.lines.length>0 && i.total===i.lines.reduce((sum,l)=>sum+l.amount,0) && paid(i)<=i.total) &&
    distinct(invoices.map(i=>i.id)) && distinct(invoices.map(i=>i.number.toLowerCase())) && distinct(invoices.flatMap(i=>i.jobs));
  if (!valid) throw Error("This file is not a valid MyInvoices backup.");
  return {...value,savedSites:savedSites ?? []};
}
