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
export function paymentHistory(state, invoice) {
  const events = (state.paymentEvents ?? []).filter(entry=>entry.invoice===invoice.id);
  const reversals = new Map(events.filter(entry=>entry.reverses).map(entry=>[entry.reverses,entry]));
  return [...invoice.payments,...events.filter(entry=>!entry.reverses)]
    .map(payment=>({...payment,reversal:reversals.get(payment.id)}));
}
export const paid = (state,invoice,date=today()) => paymentHistory(state,invoice)
  .reduce((total,payment)=>total+((!payment.reversal || payment.reversal.date>date) && payment.date<=date ? payment.amount : 0),0);
const credited=(state,invoice,date=today())=>(state.books?.credits ?? [])
  .reduce((sum,credit)=>sum+(credit.invoice===invoice.id && credit.date<=date ? credit.amount : 0),0);
export const outstanding = (state,invoice,date=today()) => Math.max(0,invoice.total-credited(state,invoice,date)-paid(state,invoice,date));
export const superseded = (state,invoice) => state.invoices.some(other=>other.issued && other.replaces===invoice.id);
export const daysForMonth = (year,month) => `${year}-${String(month).padStart(2,"0")}`;
export function daysOverdue(due, date = today()) {
  return Math.max(0, Math.round((Date.parse(date) - Date.parse(due)) / 86_400_000));
}
export function receivables(state, invoices, date = today()) {
  const groups = [0, 0, 0, 0, 0];
  for (const invoice of invoices) {
    if (!invoice.issued || superseded(state,invoice)) continue;
    const days = daysOverdue(invoice.due, date);
    const index = days === 0 ? 0 : days <= 15 ? 1 : days <= 30 ? 2 : days <= 45 ? 3 : 4;
    groups[index] += outstanding(state,invoice,date);
  }
  return groups;
}
export function status(state, invoice, date = today()) {
  if (!invoice.issued) return ["Draft","draft"];
  if (superseded(state,invoice)) return ["Replaced","invoiced"];
  if (!outstanding(state,invoice,date)) return [credited(state,invoice,date) ? "Settled" : "Paid","paid"];
  if (invoice.due < date) return ["Overdue","overdue"];
  if (paid(state,invoice,date)) return ["Part-paid","partial"];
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
  if (!number.trim() || [...state.invoices,...(state.books?.credits ?? [])].some(item => item.number.toLowerCase() === number.trim().toLowerCase())) throw Error("Enter a unique invoice number.");
  if (!source.length || new Set(ids).size !== ids.length || source.some(job => !job || used.has(job.id) || job.client !== clientId || jobPeriod(job) !== period)) throw Error("Select available jobs for this client and service month.");
  const lines = [...source].sort((a,b)=>a.date.localeCompare(b.date)).map(job=>({
    site:job.site, qty:job.qty, rate:job.rate, amount:jobTotal(job),
    dates:job.date ? [job.date] : [], notes:job.note ? [job.note] : [], jobs:[job.id]
  }));
  const total=lines.reduce((sum,line)=>sum+line.amount,0);
  if (!Number.isSafeInteger(total)) throw Error("The invoice total is too large.");
  return {
    id:id(), number:number.trim(), date, due, period, order:order.trim(), subject:subject.trim(), client:{...client}, sender:{...state.settings},
    jobs:[...ids], lines, total, issued:false, payments:[]
  };
}

function reviseLine(original, edit) {
  const {site,dates:dateList,notes:noteText}=edit;
  const qty=Number(edit.qty);
  const rate=moneyInput(edit.rate);
  const dates=dateList ? dateList.split(",").map(value=>value.trim().split("/").reverse().join("-")) : [];
  if (!site || !quantity(qty) || Math.round(qty*100)/100!==qty) throw Error("Enter a description and a positive quantity with up to two decimal places for each line.");
  if (!dates.every(isDay)) throw Error("Enter service dates as DD/MM/YYYY, separated by commas.");
  const notes=original && noteText===original.notes.join("\n") ? original.notes : noteText.split("\n").filter(Boolean);
  const sameAmounts=original && qty===original.qty && rate===original.rate;
  return {site,qty,rate,amount:sameAmounts ? original.amount : jobTotal({qty,rate}),dates,notes,jobs:original?.jobs ?? []};
}

export function canReplace(state, invoice) {
  return Boolean(invoice?.issued) && !superseded(state,invoice) && !credited(state,invoice) && !paymentHistory(state,invoice).some(p=>!p.reversal);
}
export function makeReplacementDraft(state, original, previous, fields, edits) {
  if (!canReplace(state,original)) throw Error("Only an unpaid invoice can be replaced.");
  const {number,date,due,period,order,subject,sender,client,reason}=fields;
  if (!reason) throw Error("Enter the reason for the replacement.");
  if (!isDay(date) || !isDay(due) || due<date || !isMonth(period)) throw Error("Check the work period, invoice date and due date.");
  if (!number || [...state.invoices,...(state.books?.credits ?? [])].some(item=>item.id!==previous?.id && item.number.toLowerCase()===number.toLowerCase())) throw Error("Enter a unique invoice number.");
  if (!sender.name || !sender.address || !client.name || !client.address) throw Error("Enter both names and billing addresses.");
  if (!edits.length) throw Error("Keep at least one line on the replacement.");
  const lines=edits.map(({original:line,values})=>{
    const revised=reviseLine(line,values);
    if (revised.amount!==jobTotal(revised)) throw Error("Split the historical grouped line into individual charges or correct its rate and quantity.");
    return {...revised,jobs:[]};
  });
  const total=lines.reduce((sum,line)=>sum+line.amount,0);
  if (!Number.isSafeInteger(total)) throw Error("The invoice total is too large.");
  return {id:previous?.id ?? id(),number,date,due,period,order,subject,client:{...original.client,...client},
    sender:{...original.sender,...sender},jobs:[],lines,total,issued:false,payments:[],replaces:original.id,
    replacesNumber:original.number,revisionReason:reason};
}
export function issueInvoice(state, invoice, {contact,supplyFrom,supplyTo}) {
  if (invoice.issued) throw Error("This invoice has already been issued.");
  if (!contact.trim()) throw Error("Enter the sender's email or phone number.");
  const last=supplyTo || supplyFrom;
  if (!isDay(supplyFrom) || !isDay(last) || last<supplyFrom || !supplyFrom.startsWith(invoice.period) || !last.startsWith(invoice.period) ||
      invoice.lines.some(line=>line.dates.some(date=>date<supplyFrom || date>last))) {
    throw Error("Enter a supply date or range within the work month that covers all dated lines.");
  }
  if (invoice.lines.some(line=>line.amount!==jobTotal(line))) throw Error("Edit and re-save the draft to check the amounts before issuing.");
  if (invoice.replaces && !canReplace(state,state.invoices.find(item=>item.id===invoice.replaces))) throw Error("The original invoice is no longer eligible for replacement.");
  Object.assign(invoice,{issued:true,issuedAt:Date.now(),documentVersion:2,supplyFrom,supplyTo:last,sender:{...invoice.sender,contact:contact.trim()}});
}
export function addPayment(state, invoice, amount, date, reference="", cis=0) {
  const reserved=paymentHistory(state,invoice).reduce((sum,p)=>sum+(p.reversal ? 0 : p.amount),0);
  if (!isDay(date) || date>today()) throw Error("Enter a valid payment date no later than today.");
  if (!invoice.issued || superseded(state,invoice) || !Number.isSafeInteger(amount) || amount<=0 || amount>invoice.total-credited(state,invoice)-reserved || !Number.isSafeInteger(cis) || cis<0 || cis>=amount) {
    throw Error("Enter a positive amount no greater than the available balance.");
  }
  (state.paymentEvents ??= []).push({id:id(),invoice:invoice.id,amount,date,reference,...(cis ? {cis} : {})});
}
export function reversePayment(state, invoice, paymentId, reason) {
  if (!invoice.issued || superseded(state,invoice)) throw Error("This invoice no longer accepts payment changes.");
  const payment=paymentHistory(state,invoice).find(entry=>entry.id===paymentId);
  if (!payment || payment.reversal || !reason.trim() || state.books?.entries.some(e=>e.kind==="refund" && e.invoice===invoice.id)) throw Error("Select a recorded payment and enter a reason.");
  (state.paymentEvents ??= []).push({id:id(),invoice:invoice.id,reverses:paymentId,date:today(),reason:reason.trim()});
}
export function report(state, period) {
  let worked=0, billed=0, received=0, open=0;
  const date=today();
  for (const job of state.jobs) if (jobPeriod(job).startsWith(period)) worked += jobTotal(job);
  for (const inv of state.invoices) {
    if (!inv.issued || superseded(state,inv)) continue;
    if (inv.period.startsWith(period)) {
      billed += inv.total-credited(state,inv,date);
      open += outstanding(state,inv,date);
    }
    for (const payment of paymentHistory(state,inv)) {
      if ((!payment.reversal || payment.reversal.date>date) && payment.date<=date && payment.date.startsWith(period)) received+=payment.amount;
    }
  }
  return [worked,billed,received,open];
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (record(value)) return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
  return value;
}
export function preservePublished(previous, next) {
  const assertPreserved=(existing,updated)=>{
    const byId=new Map(updated.map(entry=>[entry.id,entry]));
    for (const entry of existing) {
      if (JSON.stringify(canonical(entry))!==JSON.stringify(canonical(byId.get(entry.id)))) {
        throw Error("This change would overwrite issued invoices or their payment history. Import the backup into an empty browser profile instead.");
      }
    }
  };
  assertPreserved(previous.invoices.filter(invoice=>invoice.issued),next.invoices);
  const linked=new Set(previous.invoices.filter(invoice=>invoice.issued).flatMap(invoice=>invoice.jobs));
  assertPreserved(previous.jobs.filter(job=>linked.has(job.id)),next.jobs);
  assertPreserved(previous.paymentEvents ?? [],next.paymentEvents ?? []);
}

export function nextReference(state) {
  let sequence = state.settings.next;
  let number;
  const taken = new Set([...state.invoices,...(state.books?.credits ?? [])].map(item=>item.number.toLowerCase()));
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
  const {settings, clients, jobs, invoices, savedSites, paymentEvents} = value || {};
  const list = (items, validator) => Array.isArray(items) && items.every(validator);
  const valid = value?.version===1 && (savedSites===undefined || list(savedSites,validSiteName)) && profile(settings) && list(clients,customer) &&
    distinct(clients.map(c=>c.id)) &&
    list(jobs,j=>record(j) && ["id","client","site","note"].every(k=>string(j[k])) && clients.some(c=>c.id===j.client) && string(j.date) && validJobPeriod(jobPeriod(j),j.date) && quantity(j.qty) && cents(j.rate)) &&
    distinct(jobs.map(j=>j.id)) &&
    list(invoices,i=>record(i) && ["id","number"].every(k=>string(i[k])) && isDay(i.date) && isDay(i.due) && i.due>=i.date &&
      isMonth(i.period) && (i.order===undefined || string(i.order)) && (i.subject===undefined || string(i.subject)) && customer(i.client) && profile(i.sender) && typeof i.issued==="boolean" &&
      (i.issuedAt===undefined || (i.issued && Number.isSafeInteger(i.issuedAt) && i.issuedAt>0)) &&
      (i.documentVersion===undefined || (i.documentVersion===2 && i.issued && isDay(i.supplyFrom) && isDay(i.supplyTo) && i.supplyTo>=i.supplyFrom)) &&
      (i.replaces===undefined || (string(i.replaces) && i.replaces!==i.id && string(i.replacesNumber) && string(i.revisionReason))) &&
      cents(i.total) && list(i.jobs,j=>string(j) && jobs.some(item=>item.id===j)) &&
      list(i.lines,l=>record(l) && string(l.site) && cents(l.rate) && quantity(l.qty) && cents(l.amount) && list(l.dates,isDay) && list(l.notes,string) &&
        (l.jobs===undefined || list(l.jobs,key=>i.jobs.includes(key)))) &&
      distinct(i.lines.flatMap(line=>line.jobs ?? [])) &&
      list(i.payments,p=>record(p) && string(p.id) && cents(p.amount) && p.amount>0 && isDay(p.date)) &&
      (i.issued || !i.payments.length) && i.lines.length>0 && i.total===i.lines.reduce((sum,l)=>sum+l.amount,0) && i.payments.reduce((amount,payment)=>amount+payment.amount,0)<=i.total) &&
    distinct(invoices.map(i=>i.id)) && distinct(invoices.map(i=>i.number.toLowerCase())) && distinct(invoices.flatMap(i=>i.jobs));
  if (!valid || !validLedger(invoices,paymentEvents ?? [])) throw Error("This file is not a valid MyInvoices backup.");
  return {...value,savedSites:savedSites ?? []};
}

function validLedger(invoices, events) {
  if (!Array.isArray(events)) return false;
  const byId=new Map(invoices.map(invoice=>[invoice.id,invoice]));
  const replaced=new Set();
  for (const invoice of invoices) {
    if (!invoice.replaces) continue;
    const original=byId.get(invoice.replaces);
    if (!original?.issued || original.number!==invoice.replacesNumber || (invoice.issued && replaced.has(original.id))) return false;
    if (invoice.issued) replaced.add(original.id);
    const seen=new Set([invoice.id]);
    let source=original;
    while (source) {
      if (seen.has(source.id)) return false;
      seen.add(source.id);
      source=byId.get(source.replaces);
    }
  }
  const ids=new Set();
  const payments=new Map();
  const reversed=new Set();
  const balances=new Map(invoices.map(invoice=>[invoice.id,invoice.total]));
  for (const invoice of invoices) {
    for (const payment of invoice.payments) {
      const key=JSON.stringify([invoice.id,payment.id]);
      if (payments.has(key)) return false;
      payments.set(key,payment.amount);
      balances.set(invoice.id,balances.get(invoice.id)-payment.amount);
    }
  }
  for (const entry of events) {
    if (!record(entry) || !string(entry.id) || ids.has(entry.id) || !byId.get(entry.invoice)?.issued || !isDay(entry.date)) return false;
    const key=JSON.stringify([entry.invoice,entry.reverses ?? entry.id]);
    if (entry.reverses!==undefined) {
      if (!string(entry.reverses) || !string(entry.reason) || !entry.reason.trim() || !payments.has(key) || reversed.has(key)) return false;
      reversed.add(key);
      balances.set(entry.invoice,balances.get(entry.invoice)+payments.get(key));
    } else {
      if (!cents(entry.amount) || entry.amount===0 || !string(entry.reference) || (entry.cis!==undefined && (!cents(entry.cis) || entry.cis>=entry.amount)) || payments.has(key) || entry.amount>balances.get(entry.invoice)) return false;
      payments.set(key,entry.amount);
      balances.set(entry.invoice,balances.get(entry.invoice)-entry.amount);
    }
    ids.add(entry.id);
  }
  return [...replaced].every(id=>balances.get(id)===byId.get(id).total);
}
