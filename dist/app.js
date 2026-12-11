import {books,appendBook,taxYear,inYear,yearLabel,ledger,balanceRows,bankAmount,addEntry,creditBalance,addCredit,refundable,bankPreview,bankReview,reviewStatus,validateBooks,preserveBooks,csv} from "./books.mjs?v=3";
import {zip} from "./archive.mjs?v=3";
import {KEY,blank,gbp,today,isDay,dateLabel,nextDay,id,jobTotal,paid,outstanding,status,report,moneyInput,makeInvoice,makeReplacementDraft,canReplace,issueInvoice,preservePublished,paymentHistory,reversePayment,superseded,addPayment,nextReference,parseBackup,daysForMonth,receivables,daysOverdue,isMonth,jobPeriod,validJobPeriod,siteChoices,saveSite} from "./model.mjs?v=3";
import {invoicePdf,usesUnicode} from "./pdf.mjs?v=3";

const root = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const modal = document.querySelector("#dialog-content");
const fileInput = document.querySelector("#backup-file");
const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const tabNames = ["resumo","trabalhos","invoices","accounting","clientes","dados"];
const entity = {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};
const h = text => String(text ?? "").replace(/[&<>"']/g, character=>entity[character]);
const button = (label,action,key="",variant="") => `<button type="button" class="${variant}" data-action="${action}" data-key="${h(key)}">${label}</button>`;
const pill = (label, variant="") => `<span class="pill ${variant}">${label}</span>`;
const monthLabel = period => `${months[Number(period.slice(5))-1]} ${period.slice(0,4)}`;
const range =  new Set(tabNames);
let error = "";
let state = blank();
let storedRecords;
try {
  storedRecords = localStorage.getItem(KEY);
  if (storedRecords !== null) {
    const restored=parseBackup(storedRecords);
    validateBooks(restored);
    state=restored;
  }
} catch {
  error = "Your records could not be loaded. Check your browser storage or import a backup before adding new records.";
}
const overviewPeriod = {year:"", month:""};
const jobPeriodFilter = {year:"", month:""};
let overviewSeries="cash";
let toastTimeout;
const invoiceFilters = {status:"all", search:"", year:"", month:""};
const jobFilters = {search:"",client:"",billing:""};
let pendingBackup,pendingBank;
let accountingYear=taxYear(today()), accountingActivity="", accountingTab="transactions";
const customerFilters = {open:false,search:""};
const fold = value => value.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase();
const searchField = (label,key,value,placeholder) =>
  `<label class="list-search"><span>${label}</span><input type="search" id="${key}" value="${h(value)}" placeholder="${placeholder}"></label>`;
const statusFilters = [
  ["all","All"],["open","Outstanding"],["overdue","Overdue"],["paid","Paid"],["draft","Drafts"]
];
const invoiceBadge = invoice => {
  const [name,category] = status(state,invoice);
  if(category!=="overdue") return pill(name,category);
  const days=daysOverdue(invoice.due);
  return pill(`${days} ${days===1?"day":"days"} overdue`,category);
};

function toast(message) {
  const box = document.querySelector("#toast");
  box.textContent=message;
  box.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout=setTimeout(()=>box.classList.remove("show"),4300);
}
function commit(change, restore=false) {
  if (localStorage.getItem(KEY)!==storedRecords) throw Error("Your records changed in another window. Reload MyInvoices before saving.");
  if (error) throw Error("Your existing records could not be read. Download them and restore your backup into an empty browser profile.");
  let draft=structuredClone(state);
  const result=change(draft);
  if(restore) draft=result;
  preservePublished(state,draft);
  preserveBooks(state,draft);
  validateBooks(draft);
  const updated=JSON.stringify(draft);
  if(new Blob([updated]).size>9_800_000) throw Error("Browser records are near the backup limit. Download a backup and reduce new attachment sizes.");
  localStorage.setItem(KEY,updated);
  storedRecords=updated;
  state=draft;
  error="";
  return result;
}
function save(change, message, rerender=true) {
  const result=commit(change);
  if(rerender) render();
  toast(message);
  return result;
}
function navigate(tab) {
  if(location.hash==="#"+tab) render();
  else location.hash=tab;
}
const currentTab = () => range.has(location.hash.slice(1)) ? location.hash.slice(1) : "resumo";
const periodKey = ({year,month}) => year && month ? year+"-"+month : year;
const period = () => periodKey(overviewPeriod);
const jobsPeriod = () => periodKey(jobPeriodFilter);
const belongs = value => value.startsWith(period());
const clientName = key => state.clients.find(client=>client.id===key)?.name || "Client";
const attachedJobs = () => new Map(state.invoices.flatMap(invoice=>invoice.jobs.map(job=>[job,invoice])));
function heading(title,description,actions="") {
  return `<header class="hero"><div><h1>${title}</h1><p class="muted">${description}</p></div><div class="actions">${actions}</div></header>`;
}
function periodFilters({year:selectedYear,month:selectedMonth}) {
  const currentYear=Number(today().slice(0,4));
  const years=new Set([String(currentYear),String(currentYear-1),String(currentYear+1)]);
  if(selectedYear) years.add(selectedYear);
  state.jobs.forEach(j=>years.add(jobPeriod(j).slice(0,4)));
  for(const invoice of state.invoices) {
    years.add(invoice.period.slice(0,4));
    for(const payment of invoice.payments) years.add(payment.date.slice(0,4));
  }
  for(const payment of state.paymentEvents ?? []) if(!payment.reverses) years.add(payment.date.slice(0,4));
  for(const entry of books(state).entries) if(entry.date) years.add(entry.date.slice(0,4));
  return `<div class="filters"><label><span id="year-label">Year</span> <select id="year" aria-labelledby="year-label"><option value="">All periods</option>${[...years].sort().reverse().map(value=>`<option ${value===selectedYear?"selected":""}>${value}</option>`).join("")}</select></label>
  <label><span id="month-label">Month</span> <select id="month" aria-labelledby="month-label" ${!selectedYear ? "disabled" : ""}><option value="" ${selectedMonth===""?"selected":""}>All months</option>${months.map((name,index)=>{
    const value=String(index+1).padStart(2,"0");
    return `<option value="${value}" ${value===selectedMonth?"selected":""}>${name}</option>`;
  }).join("")}</select></label></div>`;
}
function empty(title,description,actions="") {
  return `<div class="empty"><h3>${title}</h3><p class="muted">${description}</p>${actions ? `<div class="actions">${actions}</div>` : ""}</div>`;
}
function table(headers,rows,cls="") {
  return `<div class="table-scroll"><table class="${cls}"><thead><tr>${headers.map(([label,type])=>`<th scope="col" class="${type||""}">${label}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
function jobRows(jobs,editable) {
  const links=attachedJobs();
  return jobs.map(j=>{
    const invoice=links.get(j.id);
    return `<tr><td><strong>${h(j.site)}</strong><span class="cell-detail">${[dateLabel(j.date),h(j.note)].filter(Boolean).join(" · ") || monthLabel(jobPeriod(j))}</span></td>
    <td>${h(clientName(j.client))}</td><td class="num">${gbp(jobTotal(j))}</td>
    <td>${invoice ? pill(invoice.issued?"Invoiced":"In draft","invoiced") : pill("To invoice")}</td>
    ${editable ? `<td class="num">${invoice?button("View invoice","view-invoice",invoice.id,"quiet inline"):button("Edit","edit-job",j.id,"quiet inline")}</td>` : ""}</tr>`;
  }).join("");
}
function workTable(jobs,editable=false) {
  return table([["Job"],["Client"],["Amount","num"],["Status"],...(editable?[["Actions","num"]]:[])],jobRows(jobs,editable),"work-table");
}
function sortedJobs() {
  return [...state.jobs].sort((a,b)=>jobPeriod(b).localeCompare(jobPeriod(a)) || b.date.localeCompare(a.date));
}
function receivablesPanel(values) {
  const max=Math.max(1,...values);
  const labels=["Not yet overdue","1–15 days","16–30 days","31–45 days","Over 45 days"];
  return `<details class="panel overview-detail"><summary>Outstanding by due date</summary>
    <ul class="aging-list" aria-label="Balances by days overdue">${values.map((amount,i)=>`<li><span>${labels[i]}</span><span aria-hidden="true" class="aging-track"><span class="${i?"late":""}" style="width:${(amount*100/max).toFixed(3)}%"></span></span><strong>${gbp(amount)}</strong></li>`).join("")}</ul>
  </details>`;
}
function cashSummary(rows) {
  return rows.reduce((totals,row)=>{
    if(row.kind==="income") totals.in+=bankAmount(row);
    if(row.kind==="expense" || row.kind==="refund") totals.out-=bankAmount(row);
    if(row.kind==="advance") totals.unallocated+=bankAmount(row);
    if(row.kind==="transfer") totals.transfers+=bankAmount(row);
    return totals;
  },{in:0,out:0,unallocated:0,transfers:0});
}
function overviewChart(records,dates,current) {
  const year=overviewPeriod.year;
  const earliest=dates[0] ?? current;
  const dateAt=offset=>new Date(Date.UTC(Number(current.slice(0,4)),Number(current.slice(5))-1+offset,1)).toISOString().slice(0,7);
  const byYear=!year && (earliest<dateAt(-11) || (dates.at(-1) ?? current)>current);
  const periods=year ? months.map((_,i)=>daysForMonth(year,i+1)) :
    byYear ? [...new Set([current,...dates].map(value=>value.slice(0,4)))].sort() :
    Array.from({length:12},(_,i)=>dateAt(i-11)).filter(value=>value>=earliest || value>=dateAt(-5));
  const cash=overviewSeries==="cash";
  const labels=cash ? ["Money in","Money out"] : ["Jobs recorded","Invoiced"];
  const groups=periods.map(key=>{
    if(!cash) return report(state,key).slice(0,2);
    const totals=cashSummary(records.filter(row=>row.date.startsWith(key)));
    return [totals.in,totals.out];
  });
  const max=Math.max(1,...groups.flat().map(Math.abs));
  const hasNegative=groups.some(group=>group.some(value=>value<0));
  return `<section class="panel overview-chart" aria-labelledby="overview-chart-title">
    <div class="panel-head"><div><h2 id="overview-chart-title">${cash?"Cash flow":"Jobs and invoicing"}</h2>
    <p class="muted small">${year ? "Months in "+year : byYear ? "All periods by year" : "Monthly activity"} · GBP</p></div></div>
    <div class="form-body">
      <div class="filter-chips overview-chart-controls" role="group" aria-label="Chart">
        <button type="button" data-action="overview-series" data-key="cash" aria-pressed="${cash}">Cash flow</button>
        <button type="button" data-action="overview-series" data-key="work" aria-pressed="${!cash}">Jobs &amp; invoices</button>
      </div>
      <div class="overview-legend">${labels.map(label=>`<span>${label}</span>`).join("")}</div>
      ${groups.some(group=>group.some(Boolean)) ? `<div class="overview-plot-scroll"><div class="overview-plot ${hasNegative?"has-negative":""}" style="--points:${periods.length}">
      ${periods.map((key,i)=>{
        const label=key.length===4 ? key : monthLabel(key);
        const description=label+" · "+groups[i].map((value,j)=>labels[j]+" "+gbp(value)).join(" · ");
        return `<button type="button" class="overview-point" data-action="view-month" data-key="${key}" aria-pressed="${period()===key}"
          title="${h(description)}" aria-label="${h(description)}"><span class="overview-bars" aria-hidden="true">
          ${groups[i].map(value=>`<span class="overview-bar-track"><span class="overview-bar ${value<0?"negative":""}" style="--bar:${Math.abs(value)/max*100}%"></span></span>`).join("")}</span>
          <span>${key.length===4 ? key : months[Number(key.slice(5))-1].slice(0,3)+(year ? "" : " "+key.slice(2,4))}</span></button>`;
      }).join("")}</div></div>` : '<p class="muted small chart-empty">No values recorded for this chart yet.</p>'}
      <details class="overview-values"><summary>View chart values</summary>${table([[byYear?"Year":"Month"],...labels.map(label=>[label,"num"])],
        periods.map((key,i)=>`<tr><td>${key.length===4?key:monthLabel(key)}</td>${groups[i].map(value=>`<td class="num">${gbp(value)}</td>`).join("")}</tr>`).join(""))}</details>
    </div></section>`;
}
function overview() {
  const current=today().slice(0,7);
  const jobs=sortedJobs();
  const thisMonth=jobs.filter(job=>jobPeriod(job)===current);
  const selected=period();
  const records=ledger(state);
  const dates=[...jobs.map(jobPeriod),...state.invoices.filter(invoice=>invoice.issued).map(invoice=>invoice.period),
    ...records.map(row=>row.date.slice(0,7))].sort();
  const cash=cashSummary(records.filter(row=>row.date.startsWith(selected)));
  const [worked,billed,received]=report(state,selected);
  const balances=receivables(state,state.invoices.filter(invoice=>belongs(invoice.period)));
  const due=balances.reduce((sum,value)=>sum+value,0), late=due-balances[0];
  const metrics=[["Jobs recorded",worked],["Invoiced after credits",billed],["Outstanding",due],["Net recorded cash",cash.in-cash.out]];
  return heading("Overview","Jobs, invoices and recorded cash movement.")+
    periodFilters(overviewPeriod)+
    (!state.settings.name || !state.clients.length ? `<div class="notice"><strong>Set up your first invoice</strong><p class="small">Add your business details and a client to get started.</p><div class="actions">${button("My details","go","dados","quiet")}</div></div>` : "")+
    `<section class="metrics" aria-label="Period totals">${metrics.map(([label,amount])=>`<article class="metric"><span>${label}</span><strong>${gbp(amount)}</strong>${label==="Outstanding"?`<small>${gbp(late)} overdue</small>`:""}</article>`).join("")}</section>
    <section class="panel overview-current" aria-labelledby="month-jobs-title"><div class="panel-head"><div><h2 id="month-jobs-title">Jobs this month</h2>
    <p class="muted small">${monthLabel(current)} · ${thisMonth.length} ${thisMonth.length===1?"job":"jobs"}</p></div><strong>${gbp(thisMonth.reduce((total,job)=>total+jobTotal(job),0))}</strong></div>
    <div class="form-body"><details><summary>View this month’s jobs</summary>${thisMonth.length ? workTable(thisMonth) : '<p class="muted small">No jobs recorded this month.</p>'}</details></div></section>
    ${overviewChart(records,dates,current)}
    ${receivablesPanel(balances)}
    <details class="panel overview-detail"><summary>Period totals breakdown</summary><dl class="overview-breakdown">
      ${[["Invoice payments received (gross)",received],["Money in",cash.in],["Money out",cash.out],["Unallocated receipts",cash.unallocated],["Transfers (net)",cash.transfers]].map(([label,amount])=>`<div><dt>${label}</dt><dd>${gbp(amount)}</dd></div>`).join("")}</dl>
    <p class="muted small">Cash includes recorded business receipts, expenses and refunds. Transfers and unallocated receipts are shown separately.</p></details>`;
}
function jobResults() {
  const selectedPeriod=jobsPeriod();
  const search=fold(jobFilters.search.trim());
  const linked=attachedJobs();
  const jobs=sortedJobs().filter(job=>{
    if(!jobPeriod(job).startsWith(selectedPeriod) || (jobFilters.client && job.client!==jobFilters.client)) return false;
    const invoice=linked.get(job.id);
    const billing=invoice ? invoice.issued ? "invoiced" : "draft" : "unbilled";
    return (!jobFilters.billing || billing===jobFilters.billing) && fold(job.site+" "+job.note).includes(search);
  });
  const total=jobs.reduce((sum,job)=>sum+jobTotal(job),0);
  return {jobs,total};
}
function jobList(jobs) {
  return `<div class="panel-head"><h2>${jobs.length===1 ? "1 job" : jobs.length+" jobs"}</h2><div class="actions">${button("Create invoice","new-invoice")}</div></div>
    ${jobs.length ? workTable(jobs,true) : empty("No matching jobs","Add a job or change the filters.")}`;
}
function jobsPage() {
  const {jobs,total}=jobResults();
  const label=jobPeriodFilter.month ? monthLabel(jobsPeriod()) : jobPeriodFilter.year ? `Full year ${jobPeriodFilter.year}` : "All periods";
  return heading("Jobs","Track services, rates and dates.",button("+ Job","new-job","","primary"))+
    `<section class="metric jobs-total" aria-labelledby="jobs-total-title"><h2 id="jobs-total-title">Jobs total</h2><span>${label}</span><strong id="job-result-total" aria-live="polite">${gbp(total)}</strong></section>`+
    periodFilters(jobPeriodFilter)+`<section class="panel"><div class="list-controls">
    ${searchField("Search jobs","job-search",jobFilters.search,"Site or notes")}
    <div class="filters job-selects">
      <label><span id="job-client-label">Client</span><select id="job-client" aria-labelledby="job-client-label"><option value="">All clients</option>${options(jobFilters.client)}</select></label>
      <label><span id="job-billing-label">Billing status</span><select id="job-billing" aria-labelledby="job-billing-label">${[["","All statuses"],["unbilled","To invoice"],["draft","In draft"],["invoiced","Invoiced"]].map(([value,name])=>
        `<option value="${value}" ${value===jobFilters.billing?"selected":""}>${name}</option>`).join("")}</select></label>
    </div></div><div id="job-results">${jobList(jobs)}</div></section>`;
}
function refreshJobResults() {
  const {jobs,total}=jobResults();
  document.querySelector("#job-result-total").textContent=gbp(total);
  document.querySelector("#job-results").innerHTML=jobList(jobs);
}
function invoiceList(invoices,emptyDescription="Check the selected period or choose jobs to create an invoice.") {
  if (!invoices.length) return empty("No invoices found",emptyDescription);
  return `<div class="record-list">${invoices.map(inv=>`<button type="button" class="record" data-action="view-invoice" data-key="${h(inv.id)}">
    <span class="record-main"><strong>${h(inv.client.name)}</strong><span class="cell-detail">${h(inv.number)} · ${dateLabel(inv.date)}</span></span>
    <span class="record-end"><strong>${gbp(inv.total)}</strong>${invoiceBadge(inv)}</span></button>`).join("")}</div>`;
}
function invoiceResults() {
  const search=fold(invoiceFilters.search.trim());
  const type=invoiceFilters.status;
  const invoices=state.invoices.filter(inv=>{
    if (!fold(inv.number+" "+inv.client.name).includes(search)) return false;
    if(!inv.period.startsWith(periodKey(invoiceFilters))) return false;
    if(type==="all") return inv.issued;
    if(type==="open") return inv.issued && !superseded(state,inv) && outstanding(state,inv)>0;
    return status(state,inv)[1]===type;
  });
  if(type==="all") {
    const issuedTime=invoice=>invoice.issuedAt ?? Date.parse(invoice.date);
    invoices.reverse().sort((a,b)=>issuedTime(b)-issuedTime(a));
    return invoiceList(invoices,search ? "Try a different client or invoice number." : "Issued invoices will appear here.");
  }
  return invoiceList(invoices.sort((a,b)=>b.date.localeCompare(a.date)));
}
function invoicePage() {
  return heading("Invoices","Issue invoices, download PDFs and record payments.",button("+ Invoice","new-invoice","","primary"))+
    periodFilters(invoiceFilters)+`<section class="panel"><div class="list-controls">
    ${searchField("Search invoices","invoice-search",invoiceFilters.search,"Client or invoice number")}
    <div class="filter-chips" role="group" aria-label="Invoice status">${statusFilters.map(([key,label])=>`<button type="button" data-action="invoice-filter" data-key="${key}" aria-pressed="${invoiceFilters.status===key}">${label}</button>`).join("")}</div>
    </div><div id="invoice-results">${invoiceResults()}</div></section>`;
}
function clientInvoices(key) {
  return state.invoices.filter(inv=>inv.client.id===key);
}
function clientsResults() {
  const search=fold(customerFilters.search.trim());
  const entries=state.clients.map(client=>({client, open:receivables(state,clientInvoices(client.id)).reduce((a,b)=>a+b,0)}))
    .filter(({client,open})=>(!customerFilters.open || open>0) && fold(client.name+" "+client.email).includes(search))
    .sort((a,b)=>a.client.name.localeCompare(b.client.name));
  if(!entries.length) return empty("No clients found","Add a client or refine your search.");
  return `<div class="record-list">${entries.map(({client,open})=>`<button type="button" class="record" data-action="view-client" data-key="${h(client.id)}">
    <span class="record-main"><strong>${h(client.name)}</strong><span class="cell-detail">${h(client.email||client.address)}</span></span>
    <span class="record-end"><strong>${gbp(open)}</strong><span class="cell-detail">To collect</span></span></button>`).join("")}</div>`;
}
function clientsPage() {
  return heading("Clients","Reuse client details and view each outstanding balance.",button("+ Client","new-client","","primary"))+
    `<section class="panel"><div class="list-controls">${searchField("Search clients","client-search",customerFilters.search,"Name or email address")}
    <div class="filter-chips" role="group" aria-label="Filter clients">
      <button type="button" data-action="client-filter" data-key="all" aria-pressed="${!customerFilters.open}">All</button>
      <button type="button" data-action="client-filter" data-key="open" aria-pressed="${customerFilters.open}">With outstanding balances</button>
    </div></div><div id="client-results">${clientsResults()}</div></section>`;
}
function clientView(client) {
  const invoices=clientInvoices(client.id).sort((a,b)=>b.date.localeCompare(a.date));
  const [current,...late]=receivables(state,invoices);
  const overdue=late.reduce((total,amount)=>total+amount,0);
  show(h(client.name),`<p class="muted">${h(client.address).replaceAll("\n","<br>")}</p>
    ${client.email ? `<p class="muted">${h(client.email)}</p>`:""}
    <div class="collection-totals"><div><span>Not yet overdue</span><strong>${gbp(current)}</strong></div><div><span>Overdue</span><strong>${gbp(overdue)}</strong></div></div>
    <h3>Client invoices</h3>${invoiceList(invoices)}
    <div class="actions">${button("Edit client","edit-client",client.id)}</div>`);
}
const field = (label,name,value="",attributes="",type="text") => `<label><span>${label}</span><input type="${type}" name="${name}" value="${h(value)}" ${attributes}></label>`;
const area = (label,name,value="",attributes="") => `<label class="span"><span>${label}</span><textarea rows="3" name="${name}" ${attributes}>${h(value)}</textarea></label>`;
function accountingRows() {
  return ledger(state).filter(row=>inYear(row.date,accountingYear) && (!accountingActivity || row.activity===accountingActivity));
}
function accountantCSV(rows) {
  return csv([["Date","Activity","Type","Category","Description","Amount GBP","Bank GBP","CIS withheld GBP","Reference"],
    ...rows.map(row=>[row.date,row.activity,row.kind,row.category,row.description,row.amount/100,bankAmount(row)/100,(row.cis ?? 0)/100,row.reference])]);
}
function accountingPage() {
  const rows=accountingRows();
  const totals=balanceRows(rows);
  const from=accountingYear+"-04-06", to=Number(accountingYear)+1+"-04-05";
  const data=books(state);
  const years=[...new Set([taxYear(today()),accountingYear,...ledger(state).map(row=>taxYear(row.date)),
    ...data.bank.map(row=>taxYear(row.date)),...data.closes.map(row=>row.year)])].sort((a,b)=>b-a);
  const activities=[...new Set(ledger(state).map(row=>row.activity).filter(Boolean))].sort();
  const latest=new Map(data.matches.map(match=>[match.bank,match]));
  const byId=new Map(ledger(state).map(row=>[row.id,row]));
  const bank=data.bank.filter(row=>inYear(row.date,accountingYear)).sort((a,b)=>b.date.localeCompare(a.date));
  const pending=bank.filter(row=>["Unreviewed","Review again"].includes(reviewStatus(latest.get(row.id),row,byId))).length;
  const closes=data.closes.filter(item=>item.year===accountingYear && item.activity===accountingActivity);
  const expired=closes.length && closes.at(-1).csv!==accountantCSV(rows);
  const amount=row=>gbp((row.kind==="income" ? 1 : row.kind==="expense" || row.kind==="refund" ? -1 : 1)*row.amount);
  const tx=rows.map(row=>`<tr><td>${dateLabel(row.date)}</td><td>${h(row.description)}<span class="cell-detail">${h(row.category)}${row.activity ? " · "+h(row.activity) : ""}</span></td>
    <td>${h(({income:"Income",expense:"Expense",transfer:"Transfer",advance:"Unallocated",refund:"Refund"})[row.kind])}</td><td class="num">${amount(row)}</td>
    <td>${row.attachment ? button("Receipt","download-evidence",row.id,"quiet inline") : ""}${row.kind==="advance" ? button("Allocate","allocate-receipt",row.id,"quiet inline") : ""}${!row.invoice ? button("Correct","book-correction",row.id,"quiet inline") : ""}</td></tr>`).join("");
  const bankRows=bank.map(row=>`<tr><td>${dateLabel(row.date)}</td><td>${h(row.description)}<span class="cell-detail">${h(row.account)}</span></td>
    <td class="num">${gbp(row.amount)}</td><td>${pill(reviewStatus(latest.get(row.id),row,byId))}</td><td>${button("Review","review-bank",row.id,"quiet inline")}</td></tr>`).join("");
  const closeRows=closes.map((item,index)=>`<tr><td>Version ${index+1}</td><td>${dateLabel(item.date)}</td><td>${button("Download CSV","download-close",item.id)}</td></tr>`).join("");
  return heading("Accounting","Track money in and out by UK tax year.",button("+ Transaction","add-entry","","primary"))+
    `<section class="accounting-scope"><div><h2>${yearLabel(accountingYear)} tax year</h2><p class="muted">${dateLabel(from)} – ${dateLabel(to)} · GBP</p></div>
    <div class="filters"><label><span>Tax year</span><select id="accounting-year" aria-label="Tax year">${years.map(year=>`<option value="${year}" ${year===accountingYear?"selected":""}>${yearLabel(year)}</option>`).join("")}</select></label>
    <label><span>Activity</span><select id="accounting-activity" aria-label="Activity"><option value="">All activities</option>${activities.map(activity=>`<option ${activity===accountingActivity?"selected":""}>${h(activity)}</option>`).join("")}</select></label></div></section>
    <section class="metrics" aria-label="Tax year totals">${[["Income after refunds",totals.income],["Business expenses",totals.expenses],["Recorded cash result",totals.income-totals.expenses],["CIS withheld",totals.cis]]
      .map(([label,value])=>`<article class="metric"><span>${label}</span><strong>${gbp(value)}</strong></article>`).join("")}</section>
    <div class="filter-chips accounting-tabs" role="group" aria-label="Accounting sections">${[["transactions","Transactions"],["bank","Bank review"],["exports","Year-end"]].map(([name,label])=>
      `<button data-action="accounting-tab" data-key="${name}" aria-pressed="${accountingTab===name}">${label}</button>`).join("")}</div>
    ${accountingTab==="transactions" ? `<section class="panel"><div class="panel-head"><h2>Cash book</h2>${button("Export CSV","export-accountant")}</div>
      ${rows.length ? table([["Date"],["Transaction"],["Type"],["Amount","num"],["Evidence"]],tx,"accounting-table") :
        empty("No transactions in this view","Record income or expenses here. Invoice payments appear automatically.")}</section>` :
      accountingTab==="bank" ? `<section class="panel"><div class="panel-head"><div><h2>Bank review</h2><p class="small muted">${pending} to review · all activities this tax year</p></div>${button("Import statement","import-bank","","primary")}</div>
      ${bank.length ? table([["Date"],["Statement line"],["Amount","num"],["Status"],["Actions"]],bankRows,"accounting-table bank-table") :
        empty("No statement lines","Import a CSV to match deposits and expenses against the cash book.")}</section>` :
      `<section class="panel"><div class="panel-head"><div><h2>Year-end records</h2><p class="small muted">Save a dated cash book version and download records for review.</p></div></div>
        <div class="form-body"><div class="actions">${button("Save closing version","save-close")}${button("Download accountant pack","export-pack","","primary")}${button("Download full backup","export-backup")}</div>
        ${expired ? '<p class="form-note">The cash book has changed since the last saved version.</p>' : ""}
        ${pending ? `<p class="form-note">${pending} statement lines still need review for this tax year.</p>` : ""}
        <p class="muted small form-note">Cash-basis records in GBP for accountant review. Tax adjustments, VAT and submission are handled separately.</p></div>
        ${closes.length ? table([["Version"],["Saved on"],["File"]],closeRows) : ""}</section>`}`;
}

// HMRC Making Tax Digital quarterly update direction, section 1 (self-employment).
const transactionCategories={
  expense:["Stock and materials","Construction subcontractor payments","Wages and other staff costs",
    "Vehicle and travel costs","Rent, rates, utilities and insurance","Repairs and equipment maintenance",
    "Phone, stationery and office costs","Advertising","Business entertainment","Loan interest",
    "Bank and card charges","Accounting, legal and professional fees","Other business expenses"],
  income:["Turnover (sales and services)","Other business income"],
  transfer:["Transfer between own accounts","Owner contribution","Owner withdrawal","Other personal movement"],
  advance:["Customer advance","Customer overpayment","Unidentified deposit"]
};
function categoriesFor(kind,direction) {
  const categories=transactionCategories[kind] ?? [];
  if(kind!=="transfer") return categories;
  return categories.filter(category=>category!==(direction==="out" ? "Owner contribution" : "Owner withdrawal"));
}
function categoryOptions(kind,direction) {
  return '<option value="">Choose a category</option>'+categoriesFor(kind,direction).map(label=>`<option>${label}</option>`).join("");
}
function categoryHint(kind) {
  if(kind==="expense") return "HMRC reporting categories. Check whether the expense is allowable.";
  if(kind==="income") return "HMRC income categories. Use turnover for sales and services.";
  return kind==="transfer" ? "Internal category. Transfers stay outside income and expense totals." :
    "Internal category. Review and allocate the receipt when identified.";
}
function entryForm() {
  show("Record transaction",`<form data-form="book-entry" id="cash-entry"><div class="form-grid">
    <label><span>Type</span><select name="kind"><option value="expense">Expense</option><option value="income">Other income</option><option value="transfer">Transfer / personal</option><option value="advance">Unallocated receipt</option></select></label>
    <label class="transfer-direction"><span>Transfer direction</span><select name="direction"><option value="in">Money in</option><option value="out">Money out</option></select></label>
    ${field("Payment date","date",today(),`required max="${today()}"`,"date")}
    ${field("Amount (£)","amount","","required inputmode='decimal'")}
    ${field("Activity (optional)","activity","","maxlength=100")}
    <label class="span"><span>Category</span><select name="category" required aria-label="Category" aria-describedby="category-hint">${categoryOptions("expense")}</select>
    <span id="category-hint" class="muted small">${categoryHint("expense")}</span></label>
    ${field("Reference (optional)","reference","","maxlength=140")}
    ${area("Description","description","","required maxlength=250")}
    <label class="span"><span>Evidence (optional, up to 500 KB)</span><input type="file" name="evidence" accept="image/jpeg,image/png,application/pdf"></label>
    </div>
    ${formError}<div class="actions"><button class="primary">Save transaction</button></div></form>`);
}
function bankForm() {
  show("Import bank statement",`<form data-form="bank-import"><p class="muted form-note">Use the template or rearrange your bank CSV. Deposits are positive and withdrawals negative. Keep the same account label and include bank IDs when available.</p>
    <div class="actions">${button("Download CSV template","bank-template")}</div>
    ${field("Account label","account","","required maxlength=100")}
    <label><span>Statement CSV</span><input name="statement" type="file" accept=".csv,text/csv" required></label>
    ${formError}<div class="actions"><button class="primary">Preview statement</button></div></form>`);
}
function reviewBank(key) {
  const bank=books(state).bank.find(row=>row.id===key);
  const latest=new Map(books(state).matches.map(match=>[match.bank,match]));
  const existing=latest.get(key);
  const used=new Set([...latest.values()].filter(match=>match.bank!==key).flatMap(match=>match.keys));
  const rows=ledger(state).filter(row=>!used.has(row.id) && Math.sign(bankAmount(row))===Math.sign(bank.amount) &&
    (existing?.keys.includes(row.id) || Math.abs(Date.parse(row.date)-Date.parse(bank.date))<=31*86400000));
  show("Review bank line",`<form data-form="bank-review" data-key="${h(key)}"><p>${h(bank.description)} · <strong>${gbp(bank.amount)}</strong> · ${dateLabel(bank.date)}</p>
    <p class="muted small form-note">Select entries that add up to this line, or leave them unchecked and explain the difference.</p>
    <div class="check-list">${rows.map(row=>`<label><input type="checkbox" name="entry" value="${h(row.id)}" ${existing?.keys.includes(row.id)?"checked":""}><span>${h(row.description)} · ${dateLabel(row.date)}</span><strong class="num">${gbp(bankAmount(row))}</strong></label>`).join("") || '<p class="small muted">No available entries within 31 days.</p>'}</div>
    ${area("Explanation","reason",existing?.reason ?? "","required maxlength=300")}
    ${formError}<div class="actions"><button class="primary">Save bank review</button></div></form>`);
}
function creditDocument(credit) {
  const invoice=findInvoice(credit.invoice);
  return {...invoice,creditNote:true,documentVersion:2,number:credit.number,date:credit.date,replacesNumber:invoice.number,
    subject:"",order:"",total:credit.amount,lines:[{site:credit.reason,qty:1,rate:credit.amount,amount:credit.amount,dates:[],notes:[]}]};
}
function evidenceBlob(attachment) {
  return new Blob([Uint8Array.from(atob(attachment.data),char=>char.charCodeAt(0))],{type:attachment.type});
}

function settingsPage() {
  const s=state.settings;
  return heading("Settings","Manage the details used on your invoices.")+
    `<div class="settings-grid"><section class="panel"><div class="panel-head"><h2>Business and invoicing details</h2></div>
    <form class="form-body" data-form="settings"><div class="form-grid">
    ${field("Name or company","name",s.name,'required maxlength="100"')}
    ${field("Trading name (optional)","tradingName",s.tradingName,'maxlength="100"')}
    ${area("Address for legal notices (optional)","legalAddress",s.legalAddress,'maxlength="250"')}
    ${field("Email or phone number","contact",s.contact,'maxlength="100"')}
    ${area("Postal address","address",s.address,'required maxlength="250"')}
    ${field("Default rate (£)","rate",(s.rate/100).toFixed(2),'required inputmode="decimal"')}
    ${field("Payment terms in days","terms",s.terms,'min="0" max="365" required',"number")}
    ${field("Invoice prefix","prefix",s.prefix,'maxlength="20"')}
    ${field("Next invoice number","next",s.next,'min="1" max="99999999" required',"number")}
    ${field("UTR (optional)","utr",s.utr,'maxlength="30"')}
    ${area("Payment details (optional)","payment",s.payment,'maxlength="240" placeholder="Bank, sort code, account number"')}
    </div><div class="actions"><button class="primary" type="submit">Save settings</button></div><p class="dialog-error" role="alert"></p></form></section>
    <section class="panel"><div class="panel-head"><h2>Backup</h2></div><div class="form-body">
    <p class="muted">Your records are stored in this browser. Download a backup to keep a copy or move your records to another device.</p>
    <div class="actions">${button("Download receipts CSV","export-receipts")}</div>
    <div class="actions">${button("Download backup","export-backup")}${button("Import backup","import-backup")}</div></div></section></div>`;
}
function render() {
  const tab=currentTab();
  document.querySelectorAll("nav [data-tab]").forEach(anchor=>{
    if(anchor.dataset.tab===tab) anchor.setAttribute("aria-current","page");
    else anchor.removeAttribute("aria-current");
  });
  const pages={resumo:overview,trabalhos:jobsPage,invoices:invoicePage,accounting:accountingPage,clientes:clientsPage,dados:settingsPage};
  root.innerHTML=(error ? `<div class="notice" role="alert">${error}</div>` : "")+pages[tab]();
}
function show(title,body) {
  modal.innerHTML=`<header class="dialog-head"><h2 id="modal-title" tabindex="-1" autofocus>${title}</h2>${button("Close","close","","quiet")}</header><div class="dialog-body">${body}</div>`;
  dialog.setAttribute("aria-labelledby","modal-title");
  if(!dialog.open) dialog.showModal();
  modal.querySelector("#modal-title").focus({preventScroll:true});
  dialog.scrollTop=0;
}
function close() { pendingBackup=undefined; pendingBank=undefined; if(dialog.open) dialog.close(); }
const formError = '<p class="dialog-error" role="alert"></p>';
function clientForm(client={}) {
  show(client.id?"Edit client":"New client",`<form data-form="client" data-key="${h(client.id)}"><div class="form-grid">
    ${field("Name or company","name",client.name,'required maxlength="100"')}
    ${field("Email (optional)","email",client.email,'maxlength="100"',"email")}
    ${area("Billing address","address",client.address,'required maxlength="250"')}
    </div><div class="actions"><button class="primary">Save client</button></div>${formError}</form>`);
}
const options = selected => state.clients.map(c=>`<option value="${h(c.id)}" ${c.id===selected?"selected":""}>${h(c.name)}</option>`).join("");
function defaultServiceMonth() {
  const [year,month]=today().split("-");
  const filter=currentTab()==="trabalhos" ? jobPeriodFilter : currentTab()==="invoices" ? invoiceFilters : overviewPeriod;
  return (filter.year || year)+"-"+(filter.month || month);
}
function workForm(job={}) {
  if(!state.clients.length) {
    show("Add a client",'<p class="muted">Each job needs a client before it can be added to an invoice.</p><div class="actions">'+button("Add client","new-client","","primary")+"</div>");
    return;
  }
  const serviceMonth=job.id ? jobPeriod(job) : defaultServiceMonth();
  const last = sortedJobs()[0];
  show(job.id?"Edit job":"Add job",`<form data-form="job" data-key="${h(job.id)}"><div class="form-grid">
    <label><span>Client</span><select name="client" required>${options(job.client || last?.client)}</select></label>
    ${field("Service month","period",serviceMonth,"required","month")}
    ${workFields(job)}
    </div><div class="actions"><button class="primary">Save job</button>${job.id ? button("Delete","delete-job",job.id,"danger") : ""}</div>${formError}</form>`);
}
function workFields(job,limits="") {
  return `${field("Service date (optional)","date",job.date,limits,"date")}
    <div class="span site-field">
      ${field("Site or service","site",job.site,'required maxlength="100"')}
      <div class="site-tools">
        <label><span>Saved sites and services</span><select data-site-picker>${siteOptions()}</select></label>
        ${button("Save to list","save-site")}
      </div>
    </div>
    ${field("Quantity","qty",job.qty ?? 1,'required min="0.01" max="10000" step="0.01"',"number")}
    ${field("Rate (£)","rate",((job.rate ?? state.settings.rate)/100).toFixed(2),'required inputmode="decimal"')}
    ${area("Notes (optional)","note",job.note,'maxlength="500" placeholder="For multi-day work, enter the dates here"')}`;
}
function siteOptions() {
  const choices=siteChoices(state);
  return `<option value="">${choices.length ? "Choose a saved site or service" : "No saved sites or services yet"}</option>` +
    choices.map(name=>`<option value="${h(name)}">${h(name)}</option>`).join("");
}
function invoiceWorkForm() {
  const invoice=modal.querySelector('[data-form="invoice"]');
  const slot=modal.querySelector("#invoice-work");
  const month=invoice.elements.period.value;
  const client=invoice.elements.client.value;
  if(!isMonth(month) || !client) throw Error("Select a client and a service month.");
  const first=month+"-01";
  const start=new Date(first+"T00:00:00Z");
  start.setUTCMonth(start.getUTCMonth()+1,0);
  const last=start.toISOString().slice(0,10);
  slot.innerHTML=`<form data-form="invoice-job" class="invoice-work-form">
    <h3>Add a job to this invoice</h3>
    <p class="muted small form-note">${h(clientName(client))} · ${monthLabel(month)}</p>
    <div class="form-grid">${workFields({},`min="${first}" max="${last}"`)}</div>
    <div class="actions"><button type="submit" class="primary">Save and add</button>${button("Cancel","cancel-invoice-work","","quiet")}</div>${formError}</form>`;
  invoice.elements.client.disabled=true;
  invoice.elements.period.disabled=true;
  invoice.querySelector("[data-action=invoice-work]").disabled=true;
  selectedInvoiceTotal(invoice);
  slot.querySelector("[name=site]").focus();
}
function closeInvoiceWork(invoice) {
  modal.querySelector("#invoice-work").replaceChildren();
  invoice.elements.client.disabled=false;
  invoice.elements.period.disabled=false;
  invoice.querySelector("[data-action=invoice-work]").disabled=false;
}
function selectedInvoiceTotal(form) {
  const keys = new Set(new FormData(form).getAll("job"));
  const amount = state.jobs.reduce((sum,job)=>keys.has(job.id)?sum+jobTotal(job):sum,0);
  form.querySelector("#selected-total").textContent = `${keys.size} ${keys.size===1?"job":"jobs"} · ${gbp(amount)}`;
  form.querySelector("button[type=submit]").disabled=!keys.size || Boolean(modal.querySelector('[data-form="invoice-job"]'));
}
function updateInvoiceJobs(form, selection) {
  const {client,period:month}=Object.fromEntries(new FormData(form));
  const used=attachedJobs();
  const draft=findInvoice(form.dataset.key);
  const monthly=sortedJobs().filter(j=>j.client===client && jobPeriod(j)===month);
  const jobs=monthly.filter(j=>!used.has(j.id) || used.get(j.id).id===draft?.id);
  const emptyMessage=monthly.length
    ? "This client's jobs for the selected month are already linked to other invoices."
    : "No jobs have been added for this client and service month.";
  const keepSelection=draft?.client.id===client && draft.period===month;
  form.querySelector("#eligible").innerHTML= jobs.length ? `<div class="check-list">${jobs.map(j=>`<label><input type="checkbox" name="job" value="${h(j.id)}" ${(selection ? selection.has(j.id) : !keepSelection || draft.jobs.includes(j.id)) ? "checked":""}><span>${h(j.site)} <small class="muted">${j.date ? dateLabel(j.date) : h(j.note)}</small></span><span class="num">${gbp(jobTotal(j))}</span></label>`).join("")}</div>` :
    `<p class="muted form-note">${emptyMessage}</p>`;
  selectedInvoiceTotal(form);
}
function invoiceForm(draft) {
  if(!state.settings.name.trim() || !state.settings.address.trim()) {
    show("Complete your business details",'<p class="muted">Add your name and billing address before issuing an invoice.</p><div class="actions">'+button("Open Settings","go","dados","primary")+"</div>");
    return;
  }
  if(!state.clients.length) { clientForm(); return; }
  const date=draft?.date || today();
  const selectedMonth=draft?.period || defaultServiceMonth();
  const available=sortedJobs().find(j=>jobPeriod(j)===selectedMonth && !attachedJobs().has(j.id));
  show(draft?"Edit draft":"Create invoice",`<form data-form="invoice" data-key="${h(draft?.id)}"><div class="form-grid">
  <label><span>Client</span><select name="client" required>${options(draft?.client.id || (currentTab()==="trabalhos" && jobFilters.client) || available?.client)}</select></label>
  ${field("Service month","period",selectedMonth,"required","month")}
  ${field("Invoice number","number",draft?.number || nextReference(state).number,'required maxlength="28"')}
  ${field("Invoice date","date",date,"required","date")}
  ${field("Due date","due",draft?.due || nextDay(date,state.settings.terms),"required","date")}
  ${field("Purchase order (optional)","order",draft?.order,'maxlength="40"')}
  ${field("Subject (optional)","subject",draft?.subject,'maxlength="100"')}
  </div><div id="eligible"></div><div class="actions"><button type="submit" class="primary">${draft?"Save draft":"Create draft"}</button><output class="small muted" id="selected-total" aria-live="polite"></output></div>
  ${formError}<div class="actions">${button("+ Add job","invoice-work","","quiet")}</div></form><div id="invoice-work"></div>`);
  updateInvoiceJobs(modal.querySelector("form"));
}
function invoiceView(invoice) {
  if(usesUnicode(invoice)) invoiceFont().catch(()=>{});
  const balance=outstanding(state,invoice);
  const credits=books(state).credits.filter(row=>row.invoice===invoice.id);
  const deliveries=books(state).deliveries.filter(row=>row.invoice===invoice.id);
  const rows=invoice.lines.map(line=>`<tr><td>${h(line.site)}<span class="cell-detail">${[line.dates.map(dateLabel).join(", "), ...line.notes].filter(Boolean).map(h).join("<br>")}</span></td><td class="num">${line.qty}</td><td class="num">${gbp(line.amount)}</td></tr>`).join("");
  const replaced=superseded(state,invoice);
  const replacement=replaced ? state.invoices.find(item=>item.issued && item.replaces===invoice.id) : undefined;
  const transaction=paymentHistory(state,invoice).map(p=>`<tr><td>${dateLabel(p.date)}${p.reference ? `<span class="cell-detail">${h(p.reference)}</span>` : ""}
    ${p.reversal ? `<span class="cell-detail">Reversed ${dateLabel(p.reversal.date)} · ${h(p.reversal.reason)}</span>` : p.date>today() ? `<span class="cell-detail">Future date · not counted yet</span>` : ""}</td>
    <td class="num">${gbp(p.amount)}${p.cis ? `<span class="cell-detail">CIS ${gbp(p.cis)} · Bank ${gbp(p.amount-p.cis)}</span>` : ""}</td><td class="num">${p.reversal || replaced ? "" : button("Reverse","reverse-payment",JSON.stringify([invoice.id,p.id]),"quiet inline")}</td></tr>`).join("");
  show(h(invoice.number),`<p><strong>${h(invoice.client.name)}</strong> ${invoiceBadge(invoice)}</p>
    <p class="muted small">${monthLabel(invoice.period)} · Due date ${dateLabel(invoice.due)}</p>
    ${invoice.order ? `<p class="small">Purchase order <strong>${h(invoice.order)}</strong></p>` : ""}
    ${invoice.subject ? `<p class="small">${h(invoice.subject)}</p>` : ""}
    ${invoice.replaces ? `<p class="small">Replacement for ${button(h(invoice.replacesNumber),"view-invoice",invoice.replaces,"quiet inline")} · ${h(invoice.revisionReason)}</p>` : ""}
    ${replacement ? `<p class="muted small">Replaced by ${button(h(replacement.number),"view-invoice",replacement.id,"quiet inline")}</p>` : ""}
    ${invoice.issued && !replaced ? `<div class="invoice-balance"><p>Recorded payments <strong>${gbp(paid(state,invoice))}</strong> · Balance <strong>${gbp(balance)}</strong></p>
    ${balance>0 ? button("Mark as paid","mark-paid",invoice.id,"primary") : ""}</div>` : ""}
    ${table([["Service"],["Qty","num"],["Amount","num"]],rows+`<tr><td><strong>Total</strong></td><td></td><td class="num"><strong>${gbp(invoice.total)}</strong></td></tr>`)}
    <div class="actions">${button("Download PDF","download-pdf",invoice.id,"primary")}
    ${typeof navigator.share==="function" ? button("Share PDF","share-pdf",invoice.id):""}
    ${!invoice.issued ? button("Mark as issued","issue",invoice.id)+button("Edit draft","edit-invoice",invoice.id)+button("Delete draft","delete-invoice",invoice.id,"danger") :
      (canReplace(state,invoice) ? button("Create replacement","replace-invoice",invoice.id) : "")+(!replaced && balance>0 ? button("Record payment","payment",invoice.id) : "")}</div>
    ${invoice.issued ? `<div class="actions">${button("Set activity","invoice-activity",invoice.id)}
      ${!replaced && creditBalance(state,invoice)<invoice.total ? button("Issue credit note","credit-note",invoice.id) : ""}
      ${!replaced && refundable(state,invoice)>0 ? button("Record refund","record-refund",invoice.id) : ""}
      ${button("Record delivery","record-sent",invoice.id)}
      ${!replaced && balance>0 ? button("Prepare reminder","prepare-reminder",invoice.id) : ""}</div>` : ""}
    ${credits.length ? `<details class="details"><summary>Credit notes</summary>${credits.map(credit=>`<p>${dateLabel(credit.date)} · ${gbp(credit.amount)} · ${h(credit.reason)} ${button("Download PDF","download-credit",credit.id,"quiet inline")}</p>`).join("")}</details>` : ""}
    ${deliveries.length ? `<details class="details"><summary>Delivery history</summary>${deliveries.map(entry=>`<p>${dateLabel(entry.date)} · ${h(entry.note)}</p>`).join("")}</details>` : ""}
    ${transaction ? `<details class="details"><summary>Payment history</summary>${table([["Date"],["Amount","num"],["Actions","num"]],transaction)}</details>`:""}`);
}
const replacementLines = new WeakMap();
function addReplacementLine(form,line) {
  const row=document.createElement("fieldset");
  row.className="invoice-line-editor";
  row.innerHTML=`<legend>Charge</legend>
    <div class="actions">${button("Remove line","remove-replacement-line","","quiet danger")}</div>
    <div class="form-grid">
      ${area("Description","description",line?.site,'required maxlength="200"')}
      ${field("Quantity","quantity",line?.qty ?? 1,'required min="0.01" max="1000000" step="0.01"',"number")}
      ${field("Rate (£)","line-rate",((line?.rate ?? state.settings.rate)/100).toFixed(2),'required inputmode="decimal"')}
      <div class="span">${field("Service dates (optional)","service-dates",line?.dates.map(dateLabel).join(", "),'placeholder="DD/MM/YYYY, DD/MM/YYYY"')}</div>
      ${area("Service notes (optional)","service-notes",line?.notes.join("\n"),'maxlength="1000"')}
    </div>`;
  replacementLines.set(row,line);
  form.querySelector("[data-replacement-lines]").append(row);
}
function replacementForm(original,draft) {
  if (!canReplace(state,original)) throw Error("Only an unpaid invoice can be replaced.");
  const {sender,client,lines}=draft ?? original;
  const date=draft?.date ?? today();
  show("Replacement draft",`<form data-form="replacement" data-key="${h(draft?.id)}" data-original="${h(original.id)}">
    <p class="muted form-note">Replaces ${h(original.number)} once issued. The original PDF stays available and linked jobs stay billed.</p>
    <div class="form-grid">
      ${field("Invoice number","number",draft?.number ?? nextReference(state).number,'required maxlength="28"')}
      ${field("Work period","period",draft?.period ?? original.period,"required","month")}
      ${field("Invoice date","date",date,"required","date")}
      ${field("Due date","due",draft?.due ?? nextDay(date,sender.terms),"required","date")}
      ${field("Purchase order (optional)","order",draft?.order ?? original.order,'maxlength="40"')}
      ${field("Subject (optional)","subject",draft?.subject ?? original.subject,'maxlength="100"')}
      ${area("Reason for replacement","reason",draft?.revisionReason,'required maxlength="300"')}
    </div>
    <details class="issued-section">
      <summary>Billing and payment details</summary>
      <div class="form-grid">
        ${field("Sender name","sender-name",sender.name,'maxlength="100"')}
        ${field("Sender contact","sender-contact",sender.contact,'maxlength="120"')}
        ${area("Sender address","sender-address",sender.address,'maxlength="250"')}
        ${field("Bill to name","bill-name",client.name,'maxlength="100"')}
        ${area("Billing address","bill-address",client.address,'maxlength="250"')}
        ${area("Payment instructions (optional)","payment-instructions",sender.payment,'maxlength="450"')}
        ${field("UTR (optional)","sender-utr",sender.utr,'maxlength="40"')}
      </div>
    </details>
    <div data-replacement-lines></div>
    <div class="actions">${button("+ Charge","add-replacement-line")}</div>
    ${formError}<div class="actions"><button class="primary">Save replacement draft</button>${button("Cancel","view-invoice",(draft ?? original).id)}</div>
  </form>`);
  const form=modal.querySelector("form");
  lines.forEach(line=>addReplacementLine(form,line));
}
function issueForm(invoice) {
  const dates=invoice.lines.flatMap(line=>line.dates).sort();
  const complete=invoice.lines.every(line=>line.dates.length) &&
    invoice.jobs.every(key=>state.jobs.find(job=>job.id===key)?.date);
  show("Issue invoice",`<form data-form="issue" data-key="${h(invoice.id)}">
    <p class="muted form-note">Confirm the supply date and contact printed on the invoice. Issued documents are locked.</p>
    <div class="form-grid">
      ${field("Sender email or phone","contact",invoice.sender.contact,'required maxlength="120"')}
      ${field("Supply date or start date","supplyFrom",complete ? dates[0] : "",'required',"date")}
      ${field("Supply end date (optional)","supplyTo",complete && dates[0]!==dates.at(-1) ? dates.at(-1) : "","","date")}
    </div>${formError}<div class="actions"><button class="primary">Confirm issue</button>${button("Back","view-invoice",invoice.id)}</div>
  </form>`);
}
function paymentForm(invoice,full=false) {
  const balance=outstanding(state,invoice);
  const title=full ? "Mark as paid" : "Record payment";
  const summary=full ? `Record the remaining ${gbp(balance)} on invoice ${h(invoice.number)}.` : `Balance of ${gbp(balance)} on invoice ${h(invoice.number)}.`;
  show(title,`<form data-form="payment" data-key="${h(invoice.id)}" ${full ? "data-full-payment" : ""}><p class="muted form-note">${summary}</p><div class="form-grid">
  ${full ? "" : field("Amount received (£)","amount",(balance/100).toFixed(2),'required inputmode="decimal"')}
  ${field("Payment date","date",today(),`required max="${today()}"`,"date")}
  ${field("Payment reference (optional)","reference","","maxlength=\"100\"")}
  ${full ? "" : field("CIS withheld (£, if applicable)","cis","","inputmode=\"decimal\"")}
  </div><div class="actions"><button class="primary">${full ? "Confirm payment" : "Save payment"}</button>${button("Back","view-invoice",invoice.id)}</div>${formError}</form>`);
}
function download(blob,name) {
  const url=URL.createObjectURL(blob);
  const link=document.createElement("a");
  link.href=url;
  link.download=name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
let fontPromise;
function invoiceFont() {
  fontPromise ??= Promise.all([
    import("./fonts/DejaVuSans-invoice.mjs"),
    fetch(new URL("./fonts/DejaVuSans-invoice.ttf",import.meta.url)).then(response=>{
      if(!response.ok) throw Error("The PDF font could not be loaded. Try downloading again.");
      return response.arrayBuffer();
    })
  ]).then(([font,bytes])=>({bytes:new Uint8Array(bytes),metrics:new Map(font.metrics.map(([code,glyph,width])=>[code,[glyph,width]]))}))
    .catch(error=>{fontPromise=undefined;throw error;});
  return fontPromise;
}
async function fileFor(invoice) {
  const name=invoice.number.replace(/[^a-z0-9 ._-]/gi,"-");
  const font=usesUnicode(invoice) ? await invoiceFont() : undefined;
  return new File([invoicePdf(invoice,font)],`${name}${invoice.issued?"":"-draft"}.pdf`,{type:"application/pdf"});
}
function findInvoice(key) { return state.invoices.find(invoice=>invoice.id===key); }
const actions = {
  "accounting-tab":key=>{accountingTab=key;render();},
  "add-entry":entryForm,
  "import-bank":bankForm,
  "review-bank":reviewBank,
  "bank-template":()=>download(new Blob(["Date,Description,Amount,ID\r\n"],{type:"text/csv"}),"MyInvoices-bank-template.csv"),
  "confirm-bank":()=>{
    const {text,account}=pendingBank;
    let imported;
    save(draft=>{
      imported=bankPreview(draft,text,account);
      for(const row of imported.rows) appendBook(draft,"bank",row);
    },"Bank statement imported.");
    accountingYear=taxYear(imported.rows[0]?.date ?? today());
    close();
    render();
  },
  "download-evidence":key=>{
    const entry=books(state).entries.find(row=>row.id===key);
    download(evidenceBlob(entry.attachment),entry.attachment.name);
  },
  "export-accountant":()=>download(new Blob([accountantCSV(accountingRows())],{type:"text/csv;charset=utf-8"}),`MyInvoices-${accountingYear}-cash-book.csv`),
  "download-close":key=>{
    const closed=books(state).closes.find(entry=>entry.id===key);
    download(new Blob([closed.csv],{type:"text/csv;charset=utf-8"}),`MyInvoices-${closed.year}-closing-${closed.date}.csv`);
  },
  "save-close":()=>{
    const rows=accountingRows();
    if(!rows.length) throw Error("Record transactions before saving a closing version.");
    save(draft=>appendBook(draft,"closes",{id:id(),date:today(),year:accountingYear,activity:accountingActivity,csv:accountantCSV(rows)}),"Closing version saved.");
  },
  "export-pack":async ()=>{
    const year=accountingYear, entries=accountingRows(), snapshot=state;
    const data=books(snapshot);
    const bank=data.bank.filter(row=>inYear(row.date,year));
    const reviews=new Map(data.matches.map(row=>[row.bank,row]));
    const byId=new Map(ledger(snapshot).map(row=>[row.id,row]));
    const files=[
      ["cash-book.csv",accountantCSV(entries)],
      ["bank-review.csv",csv([["Date","Account","Description","Amount GBP","Status","Explanation","Matched entries"],
        ...bank.map(row=>[row.date,row.account,row.description,row.amount/100,reviewStatus(reviews.get(row.id),row,byId),
          reviews.get(row.id)?.reason ?? "",(reviews.get(row.id)?.keys ?? []).map(key=>byId.get(key)?.description ?? key).join(" / ")])])],
      ["README.txt",`UK tax year ${yearLabel(year)}. Cash-basis workpapers for accountant review.\nCash book activity: ${accountingActivity || "All"}. Bank review shows all activities.\nKeep the full JSON backup separately to restore the application.\n`]
    ];
    const related=new Set(entries.map(row=>row.invoice).filter(Boolean));
    for(const invoice of snapshot.invoices) if(invoice.issued && (related.has(invoice.id) || (!accountingActivity && inYear(invoice.date,year)))) {
      files.push([`invoices/${invoice.id.replace(/[^a-zA-Z0-9_-]/g,"_")}-${files.length}.pdf`,await fileFor(invoice)]);
    }
    for(const credit of data.credits) if(related.has(credit.invoice) || (!accountingActivity && inYear(credit.date,year))) {
      files.push([`credits/credit-${files.length}.pdf`,await fileFor(creditDocument(credit))]);
      const parent=snapshot.invoices.find(invoice=>invoice.id===credit.invoice);
      if(parent && !related.has(parent.id) && !inYear(parent.date,year)) files.push([`invoices/original-${files.length}.pdf`,await fileFor(parent)]);
    }
    for(const row of entries) if(row.attachment) {
      files.push([`evidence/${files.length}-${row.attachment.name.replace(/[^a-zA-Z0-9._-]/g,"_")}`,evidenceBlob(row.attachment)]);
    }
    for(const close of data.closes.filter(row=>row.year===year && row.activity===accountingActivity)) files.push([`closings/${files.length}.csv`,close.csv]);
    download(await zip(files),`MyInvoices-${year}-accountant.zip`);
  },
  "allocate-receipt":key=>{
    const row=ledger(state).find(entry=>entry.id===key && entry.kind==="advance");
    const invoices=state.invoices.filter(invoice=>invoice.issued && !superseded(state,invoice) && outstanding(state,invoice)>0);
    show("Allocate receipt",`<form data-form="allocate-receipt" data-key="${h(key)}"><p class="form-note">${gbp(row.amount)} available · ${dateLabel(row.date)}</p>
      <label><span>Invoice</span><select name="invoice" required><option value="">Choose an invoice</option>${invoices.map(invoice=>
        `<option value="${h(invoice.id)}">${h(invoice.number)} · ${gbp(outstanding(state,invoice))} due</option>`).join("")}</select></label>
      ${field("Amount to allocate (£)","amount","","required inputmode='decimal'")}
      ${formError}<div class="actions"><button class="primary">Allocate payment</button></div></form>`);
  },
  "book-correction":key=>{
    show("Correct cash book entry",`<form data-form="book-correction" data-key="${h(key)}">${area("Reason","reason","","required maxlength=300")}
      ${formError}<div class="actions"><button class="primary">Reverse entry</button></div></form>`);
  },
  "invoice-activity":key=>{
    const invoice=findInvoice(key);
    const entry=books(state).entries.filter(row=>row.kind==="activity" && row.invoice===key).at(-1);
    show("Invoice activity",`<form data-form="invoice-activity" data-key="${h(key)}"><p>${h(invoice.number)}</p>
      ${field("Activity","activity",entry?.category ?? "","maxlength=100")}
      ${formError}<div class="actions"><button class="primary">Save activity</button></div></form>`);
  },
  "credit-note":key=>{
    const invoice=findInvoice(key);
    show("Issue credit note",`<form data-form="credit-note" data-key="${h(key)}"><p class="form-note">Credit against ${h(invoice.number)}. This records a GBP credit without VAT and preserves the original PDF.</p>
      ${field("Credit amount (£)","amount","","required inputmode='decimal'")}${area("Reason","reason","","required maxlength=250")}
      ${formError}<div class="actions"><button class="primary">Issue credit note</button></div></form>`);
  },
  "download-credit":async key=>{
    const credit=books(state).credits.find(row=>row.id===key);
    const file=await fileFor(creditDocument(credit));
    download(file,file.name);
  },
  "record-refund":key=>{
    const invoice=findInvoice(key);
    show("Record refund",`<form data-form="refund" data-key="${h(key)}"><p class="form-note">Refund available ${gbp(refundable(state,invoice))}. Record a refund after the money leaves your account.</p>
      ${field("Refund amount (£)","amount",(refundable(state,invoice)/100).toFixed(2),"required inputmode='decimal'")}
      ${field("Refund date","date",today(),`required max="${today()}"`,"date")}
      ${field("Bank reference (optional)","reference","","maxlength=140")}
      ${formError}<div class="actions"><button class="primary">Save refund</button></div></form>`);
  },
  "record-sent":key=>{
    show("Record invoice delivery",`<form data-form="delivery" data-key="${h(key)}">${field("Date sent","date",today(),`required max="${today()}"`,"date")}
      ${field("Channel or note","note","","required maxlength=250")}
      ${formError}<div class="actions"><button class="primary">Save delivery</button></div></form>`);
  },
  "prepare-reminder":key=>{
    const invoice=findInvoice(key);
    const message=`Hello ${invoice.client.name},\n\nThis is a reminder about invoice ${invoice.number}. The outstanding balance is ${gbp(outstanding(state,invoice))}, due ${dateLabel(invoice.due)}.\n\nThank you,\n${invoice.sender.name}`;
    show("Payment reminder",`<label><span>Message</span><textarea rows="8" readonly>${h(message)}</textarea></label>
      <div class="actions">${button("Copy message","copy-reminder")}${invoice.client.email ? `<a class="button" href="mailto:${encodeURIComponent(invoice.client.email)}?subject=${encodeURIComponent("Invoice "+invoice.number)}&amp;body=${encodeURIComponent(message)}">Open email draft</a>` : ""}</div>`);
  },
  "copy-reminder":async ()=>{
    const message=modal.querySelector("textarea");
    message.select();
    if(navigator.clipboard) {
      await navigator.clipboard.writeText(message.value);
      toast("Reminder copied.");
    }
  },

  go:key=>{close();navigate(key);},
  "view-month":key=>{
    const [year,month=""]=key.split("-");
    Object.assign(overviewPeriod,{year,month});
    render();
    root.querySelector(".overview-point[aria-pressed='true']")?.focus({preventScroll:true});
  },
  "overview-series":key=>{
    overviewSeries=key;
    render();
    root.querySelector(".overview-chart-controls [aria-pressed='true']")?.focus({preventScroll:true});
  },
  close,
  "invoice-filter":key=>{invoiceFilters.status=key;render();},
  "client-filter":key=>{customerFilters.open=key==="open";render();},
  "view-client":key=>clientView(state.clients.find(c=>c.id===key)),
  "new-job":()=>workForm(),
  "save-site":(_,trigger)=>{
    const form=trigger.closest("form");
    const input=form.elements.site;
    const {added,name}=commit(draft=>saveSite(draft,input.value));
    for (const picker of modal.querySelectorAll("[data-site-picker]")) {
      const selected=picker.value;
      picker.innerHTML=siteOptions();
      picker.value=picker.form===form ? name : selected;
    }
    input.value=name;
    toast(added?"Saved to your list.":"This site or service is already saved.");
  },
  "edit-job":key=>workForm(state.jobs.find(j=>j.id===key)),
  "new-client":()=>clientForm(),
  "edit-client":key=>clientForm(state.clients.find(c=>c.id===key)),
  "new-invoice":()=>invoiceForm(),
  "invoice-work":invoiceWorkForm,
  "cancel-invoice-work":()=>{
    const invoice=modal.querySelector('[data-form="invoice"]');
    closeInvoiceWork(invoice);
    selectedInvoiceTotal(invoice);
    invoice.querySelector("[data-action=invoice-work]").focus();
  },
  "edit-invoice":key=>{
    const draft=findInvoice(key);
    if(draft?.replaces) replacementForm(findInvoice(draft.replaces),draft);
    else if(draft && !draft.issued) invoiceForm(draft);
  },
  "view-invoice":key=>invoiceView(findInvoice(key)),
  "replace-invoice":key=>replacementForm(findInvoice(key)),
  "add-replacement-line":(_,trigger)=>addReplacementLine(trigger.form),
  "remove-replacement-line":(_,trigger)=>trigger.closest("fieldset").remove(),
  payment:key=>paymentForm(findInvoice(key)),
  "mark-paid":key=>paymentForm(findInvoice(key),true),
  "download-pdf":async key=>{const file=await fileFor(findInvoice(key));download(file,file.name);},
  "share-pdf":async key=>{
    const file=await fileFor(findInvoice(key));
    if(navigator.canShare?.({files:[file]})) {
      try { await navigator.share({files:[file]}); }
      catch(e) { if(e.name!=="AbortError") download(file,file.name); }
    } else download(file,file.name);
  },
  issue:key=>issueForm(findInvoice(key)),
  "delete-invoice":key=>{
    if(!window.confirm("Delete this draft? Its jobs will be available to invoice again.")) return;
    save(draft=>{draft.invoices=draft.invoices.filter(i=>i.id!==key || i.issued);},"Draft deleted.");
    close();
  },
  "delete-job":key=>{
    if(!window.confirm("Delete this job?")) return;
    save(draft=>{draft.jobs=draft.jobs.filter(j=>j.id!==key);},"Job deleted.");
    close();
  },
  "reverse-payment":key=>{
    const [invoiceId,paymentId]=JSON.parse(key);
    show("Reverse payment",`<form data-form="reverse" data-key="${h(invoiceId)}">
      <p class="muted form-note">This records a correction and keeps the original payment in the history.</p>
      <input type="hidden" name="paymentId" value="${h(paymentId)}">
      ${area("Reason","reason","","required maxlength=\"300\"")}
      ${formError}<div class="actions"><button class="primary">Confirm reversal</button>${button("Back","view-invoice",invoiceId)}</div>
    </form>`);
  },
  "export-backup":()=>download(new Blob([error && typeof storedRecords==="string" ? storedRecords : JSON.stringify(state,null,2)],{type:"application/json"}),`MyInvoices-${today()}.json`),
  "export-receipts":()=>{
    const rows=state.invoices.flatMap(invoice=>paymentHistory(state,invoice).map(payment=>[
      invoice.number,invoice.client.name,payment.date,(payment.amount/100).toFixed(2),payment.reference ?? "",
      payment.reversal ? "Reversed" : payment.date>today() ? "Future date" : "Received",
      payment.reversal?.date ?? "",payment.reversal?.reason ?? ""
    ])).sort((a,b)=>b[2].localeCompare(a[2]));
    const cell=value=>'"'+(/^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? "'" : "")+value.replaceAll('"','""')+'"';
    const csv=[["Invoice","Client","Payment date","Amount (GBP)","Reference","Status","Reversal date","Reason"],...rows]
      .map(row=>row.map(cell).join(",")).join("\r\n");
    download(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}),`MyInvoices-receipts-${today()}.csv`);
  },
  "restore-backup":()=>{
    if(!pendingBackup) return;
    const backup=pendingBackup;
    commit(()=>backup,true);
    close();
    render();
    toast("Backup imported.");
  },
  "import-backup":()=>fileInput.click()
};
document.addEventListener("click", async event=>{
  const trigger=event.target.closest("[data-action]");
  if(!trigger) return;
  try{await actions[trigger.dataset.action]?.(trigger.dataset.key,trigger);}
  catch(e){toast(e.message || "Could not complete this action.");}
});
document.addEventListener("change", event=>{
  const el=event.target;
  if(el.form?.id==="cash-entry" && ["kind","direction"].includes(el.name)) {
    const {kind,direction,category}=el.form.elements;
    category.innerHTML=categoryOptions(kind.value,direction.value);
    el.form.querySelector("#category-hint").textContent=categoryHint(kind.value);
  }
  if(el.id==="accounting-year") {accountingYear=Number(el.value);render();}
  if(el.id==="accounting-activity") {accountingActivity=el.value;render();}
  if(el.id==="year" || el.id==="month") {
    const filters={resumo:overviewPeriod,trabalhos:jobPeriodFilter,invoices:invoiceFilters};
    const selected=filters[currentTab()];
    selected[el.id]=el.value;
    if(!selected.year) selected.month="";
    render();
  }
  if(el.id==="job-client" || el.id==="job-billing") {
    jobFilters[el.id==="job-client" ? "client" : "billing"]=el.value;
    refreshJobResults();
  }
  if(el.matches("[data-site-picker]") && el.value) el.form.elements.site.value=el.value;
  if(el.form?.dataset.form==="invoice") {
    if(["client","period"].includes(el.name)) updateInvoiceJobs(el.form);
    if(el.name==="job") selectedInvoiceTotal(el.form);
    if(el.name==="date" && isDay(el.value)) el.form.elements.due.value=nextDay(el.value,state.settings.terms);
  }
});
document.addEventListener("input",event=>{
  const el=event.target;
  if(el.name==="site" && el.form) el.form.querySelector("[data-site-picker]").value="";
  if(el.id==="job-search") {
    jobFilters.search=el.value;
    refreshJobResults();
  }
  if(el.id==="invoice-search") {
    invoiceFilters.search=el.value;
    document.querySelector("#invoice-results").innerHTML=invoiceResults();
  }
  if(el.id==="client-search") {
    customerFilters.search=el.value;
    document.querySelector("#client-results").innerHTML=clientsResults();
  }
});
const forms = {
  async "book-entry"(data,key,form) {
    if(!categoriesFor(data.kind,data.direction).includes(data.category)) throw Error("Choose a category for this transaction type.");
    const file=form.elements.evidence.files[0];
    let attachment;
    if(file) {
      if(!["image/jpeg","image/png","application/pdf"].includes(file.type) || file.size>500000) throw Error("Choose a JPG, PNG or PDF under 500 KB.");
      const bytes=new Uint8Array(await file.arrayBuffer());
      let binary="";
      for(const byte of bytes) binary+=String.fromCharCode(byte);
      attachment={name:file.name.slice(0,200),type:file.type,data:btoa(binary)};
    }
    const amount=moneyInput(data.amount);
    save(draft=>addEntry(draft,{...data,evidence:undefined,amount,bankAmount:data.kind==="transfer" && data.direction==="out" ? -amount : data.kind==="expense" ? -amount : amount,attachment}),"Transaction recorded.");
    accountingYear=taxYear(data.date);
    accountingTab="transactions";
    if(accountingActivity && accountingActivity!==data.activity) accountingActivity="";
    close();
    render();
  },
  async "bank-import"(data,key,form) {
    const file=form.elements.statement.files[0];
    if(!file || file.size>500000) throw Error("Choose a CSV below 500 KB.");
    const text=await file.text();
    const preview=bankPreview(state,text,data.account);
    pendingBank={text,account:data.account};
    show("Statement preview",`<p class="form-note">${preview.rows.length} new lines · ${preview.duplicates} duplicates skipped</p>
      ${preview.rows.length ? table([["Date"],["Description"],["Amount","num"]],preview.rows.slice(0,8).map(row=>`<tr><td>${dateLabel(row.date)}</td><td>${h(row.description)}</td><td class="num">${gbp(row.amount)}</td></tr>`).join("")) : ""}
      <div class="actions">${preview.rows.length ? button("Import new lines","confirm-bank","","primary") : ""}${button("Back","import-bank")}</div>`);
  },
  "bank-review"(data,key,form) {
    const bank=books(state).bank.find(row=>row.id===key);
    save(draft=>bankReview(draft,bank,new FormData(form).getAll("entry"),data.reason),"Bank review saved.");
    close();
  },
  "allocate-receipt"(data,key) {
    const amount=moneyInput(data.amount);
    save(draft=>{
      const row=ledger(draft).find(entry=>entry.id===key && entry.kind==="advance");
      const invoice=draft.invoices.find(entry=>entry.id===data.invoice && entry.issued);
      if(!row || !invoice || amount>row.amount) throw Error("Select an invoice and an amount within the available receipt.");
      addPayment(draft,invoice,amount,row.date,row.reference);
      appendBook(draft,"entries",{id:id(),kind:"correction",target:key,date:today(),description:"Allocated to "+invoice.number});
      if(amount<row.amount) addEntry(draft,{...row,amount:row.amount-amount,bankAmount:row.amount-amount,attachment:undefined});
    },"Receipt allocated. Recheck any bank match for this deposit.");
    close();
  },
  "book-correction"(data,key) {
    if(!data.reason || !ledger(state).some(row=>row.id===key && !row.invoice && books(state).entries.some(entry=>entry.id===key))) throw Error("Choose an active manual entry and enter a reason.");
    save(draft=>appendBook(draft,"entries",{id:id(),kind:"correction",target:key,date:today(),description:data.reason}),"Entry reversed. The original is retained in the backup.");
    close();
  },
  "invoice-activity"(data,key) {
    save(draft=>appendBook(draft,"entries",{id:id(),kind:"activity",invoice:key,category:data.activity}),"Activity saved.");
    invoiceView(findInvoice(key));
  },
  "credit-note"(data,key) {
    save(draft=>addCredit(draft,draft.invoices.find(invoice=>invoice.id===key),moneyInput(data.amount),data.reason),"Credit note issued.");
    invoiceView(findInvoice(key));
  },
  refund(data,key) {
    const amount=moneyInput(data.amount);
    const invoice=findInvoice(key);
    const activity=books(state).entries.filter(row=>row.kind==="activity" && row.invoice===key).at(-1)?.category ?? "";
    if(amount>refundable(state,invoice) || data.date<books(state).credits.filter(credit=>credit.invoice===key).at(-1)?.date) throw Error("Enter a refund within the available amount and dated on or after the credit note.");
    save(draft=>addEntry(draft,{id:id(),invoice:key,kind:"refund",category:"Customer refund",description:invoice.number,
      date:data.date,amount,reference:data.reference,activity}),"Refund recorded.");
    invoiceView(invoice);
  },
  delivery(data,key) {
    if(!isDay(data.date) || data.date>today() || !data.note) throw Error("Enter the delivery date and channel.");
    save(draft=>appendBook(draft,"deliveries",{id:id(),invoice:key,date:data.date,note:data.note}),"Delivery recorded.");
    invoiceView(findInvoice(key));
  },

  settings(data) {
    const next=Number(data.next), terms=Number(data.terms), rate=moneyInput(data.rate);
    if(!data.name || !data.address || !Number.isInteger(next) || !Number.isInteger(terms) || terms<0 || terms>365 || next<1 || next>99999999) throw Error("Check your invoicing details.");
    save(draft=>{draft.settings={...data,next,terms,rate};},"Settings saved.");
  },
  client(data,key) {
    if(!data.name || !data.address) throw Error("Enter the client's name and address.");
    save(draft=>{
      if(key) Object.assign(draft.clients.find(c=>c.id===key),data);
      else draft.clients.push({...data,id:id()});
    },"Client saved.");
    close();
    if(currentTab()==="resumo" && state.clients.length===1) navigate("clientes");
  },
  job(data,key) {
    const qty=Number(data.qty), rate=moneyInput(data.rate);
    if(!data.site || !validJobPeriod(data.period,data.date) || !Number.isFinite(qty) || qty<=0 || qty>10000 || !state.clients.some(c=>c.id===data.client)) throw Error("Check the client, site, quantity and service month. If you enter a service date, it must be in that month.");
    if(key && attachedJobs().has(key)) throw Error("This job is already linked to an invoice.");
    save(draft=>{
      if(key) Object.assign(draft.jobs.find(j=>j.id===key),{...data,qty,rate});
      else draft.jobs.push({...data,id:id(),qty,rate});
    },"Job saved.",false);
    if(!data.period.startsWith(jobsPeriod())) [jobPeriodFilter.year,jobPeriodFilter.month]=data.period.split("-");
    close();
    navigate("trabalhos");
  },
  "invoice-job"(data) {
    const invoice=modal.querySelector('[data-form="invoice"]');
    const client=invoice.elements.client.value;
    const month=invoice.elements.period.value;
    const qty=Number(data.qty), rate=moneyInput(data.rate);
    if(!data.site || !validJobPeriod(month,data.date) || !Number.isFinite(qty) || qty<=0 || qty>10000 || !state.clients.some(c=>c.id===client)) {
      throw Error("Check the site and quantity. If you enter a service date, it must be in the invoice's service month.");
    }
    const jobId=id();
    const selection=new Set(new FormData(invoice).getAll("job"));
    save(draft=>draft.jobs.push({...data,id:jobId,client,period:month,qty,rate}),"Job added.");
    selection.add(jobId);
    closeInvoiceWork(invoice);
    updateInvoiceJobs(invoice,selection);
    invoice.querySelector("button[type=submit]").focus();
  },
  invoice(data,key,form) {
    if(modal.querySelector('[data-form="invoice-job"]')) throw Error("Save or cancel the job you are editing.");
    const previous=findInvoice(key);
    if(key && (!previous || previous.issued)) throw Error("This invoice has already been issued.");
    const candidates=previous ? {...state,invoices:state.invoices.filter(i=>i.id!==key)} : state;
    const invoice=makeInvoice(candidates,{...data,jobs:new FormData(form).getAll("job")});
    if(state.settings.tradingName) invoice.sender.name += " trading as "+state.settings.tradingName;
    if(state.settings.legalAddress && state.settings.legalAddress!==state.settings.address) invoice.sender.address += "\nLegal notices: "+state.settings.legalAddress;
    const ref=nextReference(state);
    save(draft=>{
      if(data.number===ref.number) draft.settings.next=ref.sequence;
      if(previous) {
        invoice.id=previous.id;
        draft.invoices[draft.invoices.findIndex(i=>i.id===key)]=invoice;
      } else {
        draft.invoices.push(invoice);
      }
    },previous?"Draft updated.":"Draft created.");
    navigate("invoices");
    invoiceView(invoice);
  },
  replacement(data,key,form) {
    const original=findInvoice(form.dataset.original);
    const previous=findInvoice(key);
    const edits=Array.from(form.querySelectorAll("[data-replacement-lines] fieldset"),line=>({
      original:replacementLines.get(line),
      values:{site:line.querySelector('[name="description"]').value.trim(),
        qty:line.querySelector('[name="quantity"]').value,rate:line.querySelector('[name="line-rate"]').value,
        dates:line.querySelector('[name="service-dates"]').value.trim(),notes:line.querySelector('[name="service-notes"]').value}
    }));
    const fields={...data,client:{name:data["bill-name"],address:data["bill-address"]},
      sender:{name:data["sender-name"],address:data["sender-address"],contact:data["sender-contact"],
        utr:data["sender-utr"],payment:data["payment-instructions"]}};
    const replacement=makeReplacementDraft(state,original,previous,fields,edits);
    const ref=nextReference(state);
    save(draft=>{
      if(replacement.number===ref.number) draft.settings.next=ref.sequence;
      if(previous) draft.invoices[draft.invoices.findIndex(i=>i.id===key)]=replacement;
      else draft.invoices.push(replacement);
    },"Replacement draft saved.");
    invoiceView(replacement);
  },
  issue(data,key) {
    save(draft=>issueInvoice(draft,draft.invoices.find(i=>i.id===key),data),"Invoice issued.");
    invoiceView(findInvoice(key));
  },
  reverse(data,key) {
    save(draft=>reversePayment(draft,draft.invoices.find(i=>i.id===key),data.paymentId,data.reason),"Payment reversed.");
    invoiceView(findInvoice(key));
  },
  payment(data,key,form) {
    const full=form.hasAttribute("data-full-payment");
    save(draft=>{
      const invoice=draft.invoices.find(i=>i.id===key);
      const cis=!full && data.cis ? moneyInput(data.cis) : 0;
      addPayment(draft,invoice,full ? outstanding(draft,invoice) : moneyInput(data.amount)+cis,data.date,data.reference,cis);
    },full ? "Invoice marked as paid." : "Payment recorded.");
    invoiceView(findInvoice(key));
  }
};
document.addEventListener("submit",async event=>{
  const form=event.target;
  if(!form.dataset.form) return;
  event.preventDefault();
  const data=Object.fromEntries([...new FormData(form)].filter(([,value])=>typeof value==="string").map(([key,value])=>[key,value.trim()]));
  const submit=event.submitter;
  if(submit) submit.disabled=true;
  try { await forms[form.dataset.form](data,form.dataset.key,form); }
  catch(e) { form.querySelector(".dialog-error").textContent=e.message; }
  finally { if(submit?.isConnected) submit.disabled=false; }
});
fileInput.addEventListener("change",async()=>{
  const file=fileInput.files[0];
  fileInput.value="";
  if(!file) return;
  try {
    if(file.size>10_000_000) throw Error("The backup file must be 10 MB or less.");
    if(error) throw Error("Download the unreadable records first. Restore your backup into an empty browser profile.");
    const backup=parseBackup(await file.text());
    preservePublished(state,backup);
    validateBooks(backup);
    preserveBooks(state,backup);
    pendingBackup=backup;
    const issued=backup.invoices.filter(invoice=>invoice.issued).length;
    show("Preview backup",`<p>${h(file.name)}</p>
      <p class="muted form-note">${backup.clients.length} clients · ${backup.jobs.length} jobs · ${issued} issued invoices · ${backup.invoices.length-issued} drafts · ${books(backup).entries.length} accounting entries</p>
      <p>This replaces the records in this browser. Download a copy of your current records before restoring if you want to keep them.</p>
      <div class="actions">${button("Download current backup","export-backup")}${button("Restore backup","restore-backup","","primary")}</div>`);
  } catch(e) { toast(e.message || "Could not import the backup."); }
});
dialog.addEventListener("close",()=>{pendingBackup=undefined;pendingBank=undefined;});
window.addEventListener("hashchange",render);
render();
document.body.classList.add("app-ready");
