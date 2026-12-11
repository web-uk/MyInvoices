import {KEY,blank,gbp,today,isDay,dateLabel,nextDay,id,jobTotal,paid,outstanding,status,report,moneyInput,makeInvoice,editIssuedInvoice,issuedLineSources,invoiceLinesForJobs,addPayment,nextReference,parseBackup,daysForMonth,receivables,daysOverdue,isMonth,jobPeriod,validJobPeriod,siteChoices,saveSite} from "./model.mjs";
import {invoicePdf} from "./pdf.mjs";

const root = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const modal = document.querySelector("#dialog-content");
const fileInput = document.querySelector("#backup-file");
const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const tabNames = ["resumo","trabalhos","invoices","clientes","dados"];
const columns = ["Work completed","Invoiced","Received","Outstanding"];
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
  if (storedRecords !== null) state = parseBackup(storedRecords);
} catch {
  error = "Your records could not be loaded. Check your browser storage or import a backup before adding new records.";
}
let [year,month] = today().split("-");
let jobsYear = year;
let jobsMonth = month;
let toastTimeout;
const invoiceFilters = {status:"all", search:""};
const customerFilters = {open:false,search:""};
const fold = value => value.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase();
const searchField = (label,key,value,placeholder) =>
  `<label class="list-search"><span>${label}</span><input type="search" id="${key}" value="${h(value)}" placeholder="${placeholder}"></label>`;
const statusFilters = [
  ["all","All"],["open","Outstanding"],["overdue","Overdue"],["paid","Paid"],["draft","Drafts"]
];
const invoiceBadge = invoice => {
  const [name,category] = status(invoice);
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
  if (error && !restore) throw Error("Your existing records could not be read. Export them before restoring a valid backup.");
  const draft=structuredClone(state);
  const result=change(draft);
  const updated=JSON.stringify(draft);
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
const period = () => month ? year+"-"+month : year;
const jobsPeriod = () => jobsMonth ? jobsYear+"-"+jobsMonth : jobsYear;
const belongs = value => value.startsWith(period());
const clientName = key => state.clients.find(client=>client.id===key)?.name || "Client";
const attachedJobs = () => new Map(state.invoices.flatMap(invoice=>invoice.jobs.map(job=>[job,invoice])));
function heading(title,description,actions="") {
  return `<header class="hero"><div><h1>${title}</h1><p class="muted">${description}</p></div><div class="actions">${actions}</div></header>`;
}
function filters(selectedYear=year,selectedMonth=month,allMonths="All months") {
  const currentYear=Number(today().slice(0,4));
  const years=new Set([String(currentYear),selectedYear,String(currentYear-1),String(currentYear+1)]);
  state.jobs.forEach(j=>years.add(jobPeriod(j).slice(0,4)));
  state.invoices.forEach(i=>years.add(i.period.slice(0,4)));
  return `<div class="filters"><label><span id="year-label">Year</span> <select id="year" aria-labelledby="year-label">${[...years].sort().reverse().map(value=>`<option ${value===selectedYear?"selected":""}>${value}</option>`).join("")}</select></label>
  <label><span id="month-label">Month</span> <select id="month" aria-labelledby="month-label"><option value="" ${selectedMonth===""?"selected":""}>${allMonths}</option>${months.map((name,index)=>{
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
function receivablesPanel() {
  const [current,...late] = receivables(state.invoices.filter(invoice=>belongs(invoice.period)));
  const overdue=late.reduce((total,amount)=>total+amount,0);
  const values=[current,...late];
  const max=Math.max(1,...values);
  const labels=["Not yet overdue","1–15 days","16–30 days","31–45 days","Over 45 days"];
  return `<section class="panel collection-panel">
    <header class="panel-head"><div><h2>To collect</h2><p class="muted small">Unpaid balances for invoices in the selected service period</p></div><strong class="collection-total">${gbp(current+overdue)}</strong></header>
    <div class="collection-totals"><div><span>Not yet overdue</span><strong>${gbp(current)}</strong></div><div><span>Overdue</span><strong>${gbp(overdue)}</strong></div></div>
    <ul class="aging-list" aria-label="Balances by days overdue">${values.map((amount,i)=>`<li><span>${labels[i]}</span><span aria-hidden="true" class="aging-track"><span class="${i?"late":""}" style="width:${(amount*100/max).toFixed(3)}%"></span></span><strong>${gbp(amount)}</strong></li>`).join("")}</ul>
  </section>`;
}
function overview() {
  const jobs=sortedJobs().filter(job=>belongs(jobPeriod(job)));
  const annual=months.map((name,i)=>{
    const value=daysForMonth(year,i+1);
    return `<tr class="${value===period()?"active-month":""}"><td>${button(name,"view-month",value.slice(5),"quiet inline")}</td>
    ${report(state,value).map(cents=>`<td class="num">${gbp(cents)}</td>`).join("")}</tr>`;
  }).join("");
  return heading("Overview","Track your jobs and payments.")+
    `<nav class="quick-actions" aria-label="Quick actions">${button("+ Job","new-job","","primary")}${button("+ Invoice","new-invoice")}${button("+ Client","new-client")}</nav>`+
    filters()+
    (!state.settings.name || !state.clients.length ? `<div class="notice"><strong>Set up your first invoice</strong><p class="small">Add your business details and a client to get started.</p><div class="actions">${button("My details","go","dados","quiet")}</div></div>` : "")+
    `<section class="metrics" aria-label="Period totals">${report(state,period()).map((amount,i)=>`<article class="metric"><span>${columns[i]}</span><strong>${gbp(amount)}</strong></article>`).join("")}</section>
    ${receivablesPanel()}
    <section class="panel"><div class="panel-head"><h2>Recent invoices</h2><a href="#invoices">View invoices</a></div>
    ${invoiceList(state.invoices.filter(i=>belongs(i.period)).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,4))}
    </section>
    <section class="panel"><div class="panel-head"><div><h2>Recent jobs</h2><p class="muted small">${month ? monthLabel(period()) : year}</p></div><a href="#trabalhos">View jobs</a></div>
    ${jobs.length ? workTable(jobs.slice(0,5)) : empty("No jobs in this period","Jobs for the selected period will appear here.",button("Add job","new-job","","primary"))}</section>
    <section class="panel"><div class="panel-head"><div><h2>Annual summary</h2><p class="muted small">Totals by service month, including payments against those invoices.</p></div></div>
    ${table([["Month"],...columns.map(c=>[c,"num"])],annual,"overview-table")}</section>`;
}
function jobsPage() {
  const selectedPeriod=jobsPeriod();
  const jobs=sortedJobs().filter(job=>jobPeriod(job).startsWith(selectedPeriod));
  const total=jobs.reduce((sum,job)=>sum+jobTotal(job),0);
  const label=jobsMonth ? monthLabel(selectedPeriod) : `Full year ${jobsYear}`;
  return heading("Jobs","Track services, rates and dates.",button("+ Job","new-job","","primary"))+
    `<section class="metric jobs-total" aria-labelledby="jobs-total-title"><h2 id="jobs-total-title">Jobs total</h2><span>${label}</span><strong>${gbp(total)}</strong></section>`+
    filters(jobsYear,jobsMonth,"Full year")+`<section class="panel"><div class="panel-head"><h2>${jobs.length===1 ? "1 job" : jobs.length+" jobs"}</h2><div class="actions">${button("Create invoice","new-invoice")}</div></div>
    ${jobs.length ? workTable(jobs,true) : empty("No jobs in this period","Add a job or choose a different period.")}</section>`;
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
    if(type==="all") return inv.issued;
    if(!belongs(inv.period)) return false;
    if(type==="open") return inv.issued && outstanding(inv)>0;
    return status(inv)[1]===type;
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
    (invoiceFilters.status==="all" ? "" : filters())+`<section class="panel"><div class="list-controls">
    ${searchField("Search invoices","invoice-search",invoiceFilters.search,"Client or invoice number")}
    <div class="filter-chips" role="group" aria-label="Invoice status">${statusFilters.map(([key,label])=>`<button type="button" data-action="invoice-filter" data-key="${key}" aria-pressed="${invoiceFilters.status===key}">${label}</button>`).join("")}</div>
    </div><div id="invoice-results">${invoiceResults()}</div></section>`;
}
function clientInvoices(key) {
  return state.invoices.filter(inv=>inv.client.id===key);
}
function clientsResults() {
  const search=fold(customerFilters.search.trim());
  const entries=state.clients.map(client=>({client, open:receivables(clientInvoices(client.id)).reduce((a,b)=>a+b,0)}))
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
  const [current,...late]=receivables(invoices);
  const overdue=late.reduce((total,amount)=>total+amount,0);
  show(h(client.name),`<p class="muted">${h(client.address).replaceAll("\n","<br>")}</p>
    ${client.email ? `<p class="muted">${h(client.email)}</p>`:""}
    <div class="collection-totals"><div><span>Not yet overdue</span><strong>${gbp(current)}</strong></div><div><span>Overdue</span><strong>${gbp(overdue)}</strong></div></div>
    <h3>Client invoices</h3>${invoiceList(invoices)}
    <div class="actions">${button("Edit client","edit-client",client.id)}</div>`);
}
const field = (label,name,value="",attributes="",type="text") => `<label><span>${label}</span><input type="${type}" name="${name}" value="${h(value)}" ${attributes}></label>`;
const area = (label,name,value="",attributes="") => `<label class="span"><span>${label}</span><textarea rows="3" name="${name}" ${attributes}>${h(value)}</textarea></label>`;
function settingsPage() {
  const s=state.settings;
  return heading("Settings","Manage the details used on your invoices.")+
    `<div class="settings-grid"><section class="panel"><div class="panel-head"><h2>Business and invoicing details</h2></div>
    <form class="form-body" data-form="settings"><div class="form-grid">
    ${field("Name or company","name",s.name,'required maxlength="100"')}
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
    <div class="actions">${button("Download backup","export-backup")}${button("Import backup","import-backup")}</div></div></section></div>`;
}
function render() {
  const tab=currentTab();
  document.querySelectorAll("nav [data-tab]").forEach(anchor=>{
    if(anchor.dataset.tab===tab) anchor.setAttribute("aria-current","page");
    else anchor.removeAttribute("aria-current");
  });
  const pages={resumo:overview,trabalhos:jobsPage,invoices:invoicePage,clientes:clientsPage,dados:settingsPage};
  root.innerHTML=(error ? `<div class="notice" role="alert">${error}</div>` : "")+pages[tab]();
}
function show(title,body) {
  modal.innerHTML=`<header class="dialog-head"><h2 id="modal-title" tabindex="-1" autofocus>${title}</h2>${button("Close","close","","quiet")}</header><div class="dialog-body">${body}</div>`;
  dialog.setAttribute("aria-labelledby","modal-title");
  if(!dialog.open) dialog.showModal();
  modal.querySelector("#modal-title").focus({preventScroll:true});
  dialog.scrollTop=0;
}
function close() { if(dialog.open) dialog.close(); }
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
  const currentMonth=today().slice(5,7);
  if(currentTab()==="trabalhos") return jobsYear+"-"+(jobsMonth || currentMonth);
  return month ? period() : today().slice(0,7);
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
  <label><span>Client</span><select name="client" required>${options(draft?.client.id || available?.client)}</select></label>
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
  const balance=outstanding(invoice);
  const rows=invoice.lines.map(line=>`<tr><td>${h(line.site)}<span class="cell-detail">${[line.dates.map(dateLabel).join(", "), ...line.notes].filter(Boolean).map(h).join("<br>")}</span></td><td class="num">${line.qty}</td><td class="num">${gbp(line.amount)}</td></tr>`).join("");
  const transaction=invoice.payments.map(p=>`<tr><td>${dateLabel(p.date)}</td><td class="num">${gbp(p.amount)}</td><td class="num">${button("Remove","remove-payment",p.id,"quiet inline")}</td></tr>`).join("");
  show(h(invoice.number),`<p><strong>${h(invoice.client.name)}</strong> ${invoiceBadge(invoice)}</p>
    <p class="muted small">${monthLabel(invoice.period)} · Due date ${dateLabel(invoice.due)}</p>
    ${invoice.order ? `<p class="small">Purchase order <strong>${h(invoice.order)}</strong></p>` : ""}
    ${invoice.subject ? `<p class="small">${h(invoice.subject)}</p>` : ""}
    ${invoice.issued ? `<div class="invoice-balance"><p>Received <strong>${gbp(paid(invoice))}</strong> · Balance <strong>${gbp(balance)}</strong></p>
    ${balance>0 ? button("Mark as paid","mark-paid",invoice.id,"primary") : ""}</div>` : ""}
    ${table([["Service"],["Qty","num"],["Amount","num"]],rows+`<tr><td><strong>Total</strong></td><td></td><td class="num"><strong>${gbp(invoice.total)}</strong></td></tr>`)}
    <div class="actions">${button("Download PDF","download-pdf",invoice.id,"primary")}
    ${typeof navigator.share==="function" ? button("Share PDF","share-pdf",invoice.id):""}
    ${!invoice.issued ? button("Mark as issued","issue",invoice.id)+button("Edit draft","edit-invoice",invoice.id)+button("Delete draft","delete-invoice",invoice.id,"danger") :
      button("Edit PDF","edit-issued-invoice",invoice.id)+(balance>0 ? button("Record payment","payment",invoice.id) : "")}</div>
    ${transaction ? `<details class="details"><summary>Payment history</summary>${table([["Date"],["Amount","num"],["Actions","num"]],transaction)}</details>`:""}`);
}
const issuedLineDrafts = new WeakMap();
function issuedJobLabel(job) {
  return [job.site,dateLabel(job.date),gbp(jobTotal(job))].filter(Boolean).join(" · ");
}
function addIssuedLine(form,line) {
  const rows=form.querySelector("[data-issued-lines]");
  const jobs=(line?.jobs ?? []).map(key=>state.jobs.find(job=>job.id===key));
  const row=document.createElement("fieldset");
  row.className="invoice-line-editor";
  row.dataset.issuedLine="";
  row.innerHTML=`<legend>Job line</legend>
    <div class="actions">${button("Remove line","remove-issued-line","","quiet danger")}</div>
    <div class="form-grid">
      ${area("Description","description",line?.site,"required")}
      ${field("Quantity","quantity",line?.qty ?? 1,'required min="0.01" max="1000000" step="0.01"',"number")}
      ${field("Rate (£)","line-rate",((line?.rate ?? state.settings.rate)/100).toFixed(2),'required inputmode="decimal"')}
      <div class="span">${field("Service dates (optional)","service-dates",line?.dates.map(dateLabel).join(", "),'placeholder="DD/MM/YYYY, DD/MM/YYYY"')}</div>
      ${area("Service notes (optional)","service-notes",line?.notes.join("\n"))}
    </div>
    ${jobs.length>1 ? `<details class="issued-section"><summary>Linked jobs (${jobs.length})</summary>
      <ul class="issued-linked-jobs">${jobs.map(job=>`<li>${h(issuedJobLabel(job))} ${button("Remove job","remove-issued-job",job.id,"quiet danger")}</li>`).join("")}</ul></details>` : ""}`;
  issuedLineDrafts.set(row,line);
  rows.append(row);
  return row;
}
function updateIssuedJobOptions(form) {
  const invoice=findInvoice(form.dataset.key);
  const picker=form.querySelector("[data-issued-job-picker]");
  const selected=picker.value;
  const linked=attachedJobs();
  const included=new Set([
    ...Array.from(form.querySelectorAll("[data-issued-line]"),row=>issuedLineDrafts.get(row)?.jobs ?? []).flat(),
    ...new FormData(form).getAll("retained-job")
  ]);
  const jobs=sortedJobs().filter(job=>job.client===invoice.client.id && jobPeriod(job)===form.elements.period.value &&
    !included.has(job.id) && (!linked.has(job.id) || linked.get(job.id).id===invoice.id));
  picker.innerHTML=`<option value="">${jobs.length ? "Choose a job" : "No available jobs in this period"}</option>`+
    jobs.map(job=>`<option value="${h(job.id)}">${h(issuedJobLabel(job))}</option>`).join("");
  picker.value=jobs.some(job=>job.id===selected) ? selected : "";
  form.querySelector('[data-action="add-issued-existing"]').disabled=!picker.value;
}
function issuedInvoiceForm(invoice) {
  const lines=issuedLineSources(state,invoice);
  const mapped=new Set(lines.flatMap(line=>line.jobs));
  const otherJobs=invoice.jobs.filter(key=>!mapped.has(key)).map(key=>state.jobs.find(job=>job.id===key));
  const {sender,client}=invoice;
  show("Edit PDF",`<form data-form="issued-invoice" data-key="${h(invoice.id)}">
    <p class="muted form-note">Corrections apply to this invoice. Download a new PDF after saving.</p>
    <div class="form-grid">
      ${field("Invoice number","number",invoice.number,"required")}
      ${field("Work period","period",invoice.period,"required","month")}
      ${field("Invoice date","date",invoice.date,"required","date")}
      ${field("Due date","due",invoice.due,"required","date")}
      ${field("Purchase order (optional)","order",invoice.order)}
      ${field("Subject (optional)","subject",invoice.subject)}
    </div>
    <details class="issued-section">
      <summary>Billing and payment details</summary>
      <div class="form-grid">
        ${field("Sender name","sender-name",sender.name,'maxlength="80"')}
        ${field("Sender contact (optional)","sender-contact",sender.contact,'maxlength="120"')}
        ${area("Sender address","sender-address",sender.address,'maxlength="250"')}
        ${field("Bill to name","bill-name",client.name,'maxlength="100"')}
        ${area("Billing address","bill-address",client.address,'maxlength="250"')}
        ${area("Payment instructions (optional)","payment-instructions",sender.payment,'maxlength="450"')}
        ${field("UTR (optional)","sender-utr",sender.utr,'maxlength="40"')}
      </div>
    </details>
    <section class="issued-section" aria-label="Invoice jobs">
      <h3>Jobs</h3>
      <p class="small muted form-note">Removed jobs stay in Jobs and can be invoiced again. New jobs are added to Jobs when you save.</p>
      <div class="site-tools">
        <label><span>Existing jobs</span><select data-issued-job-picker></select></label>
        ${button("Add existing job","add-issued-existing")}
      </div>
      <div class="actions">${button("+ New job","add-issued-new")}</div>
    </section>
    ${otherJobs.length ? `<details class="issued-section"><summary>Other linked jobs</summary>
      <p class="small muted form-note">This older invoice has links without matching PDF lines. Clear a checkbox to release a job and remove its PDF line separately.</p>
      <div class="check-list">${otherJobs.map(job=>`<label><input type="checkbox" name="retained-job" value="${h(job.id)}" checked>${h(issuedJobLabel(job))}</label>`).join("")}</div>
    </details>` : ""}
    <div data-issued-lines></div>
    ${formError}<div class="actions"><button class="primary">Save changes</button>${button("Cancel","view-invoice",invoice.id)}</div>
  </form>`);
  const form=modal.querySelector("form");
  lines.forEach(line=>addIssuedLine(form,line));
  updateIssuedJobOptions(form);
}
function paymentForm(invoice,full=false) {
  const balance=outstanding(invoice);
  const title=full ? "Mark as paid" : "Record payment";
  const summary=full ? `Record the remaining ${gbp(balance)} on invoice ${h(invoice.number)}.` : `Balance of ${gbp(balance)} on invoice ${h(invoice.number)}.`;
  show(title,`<form data-form="payment" data-key="${h(invoice.id)}" ${full ? "data-full-payment" : ""}><p class="muted form-note">${summary}</p><div class="form-grid">
  ${full ? "" : field("Amount received (£)","amount",(balance/100).toFixed(2),'required inputmode="decimal"')}
  ${field("Payment date","date",today(),"required","date")}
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
function fileFor(invoice) {
  const name=invoice.number.replace(/[^a-z0-9 ._-]/gi,"-");
  return new File([invoicePdf(invoice)],`${name}${invoice.issued?"":"-draft"}.pdf`,{type:"application/pdf"});
}
function findInvoice(key) { return state.invoices.find(invoice=>invoice.id===key); }
const actions = {
  go:key=>{close();navigate(key);},
  "view-month":key=>{month=key;render();},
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
    if(draft && !draft.issued) invoiceForm(draft);
  },
  "view-invoice":key=>invoiceView(findInvoice(key)),
  "edit-issued-invoice":key=>issuedInvoiceForm(findInvoice(key)),
  "add-issued-new":(_,trigger)=>{
    const form=trigger.form;
    const row=addIssuedLine(form);
    row.scrollIntoView({block:"nearest"});
    row.querySelector("textarea").focus({preventScroll:true});
  },
  "add-issued-existing":(_,trigger)=>{
    const form=trigger.form;
    const key=form.querySelector("[data-issued-job-picker]").value;
    if (!key) return;
    const job=state.jobs.find(job=>job.id===key);
    const [line]=invoiceLinesForJobs([job]);
    const row=addIssuedLine(form,line);
    row.scrollIntoView({block:"nearest"});
    updateIssuedJobOptions(form);
  },
  "remove-issued-line":(_,trigger)=>{
    const form=trigger.form;
    trigger.closest("[data-issued-line]").remove();
    updateIssuedJobOptions(form);
  },
  "remove-issued-job":(key,trigger)=>{
    const form=trigger.form;
    const row=trigger.closest("[data-issued-line]");
    if (!window.confirm("Remove this job and rebuild the line from the other linked jobs? Edits to this line will be replaced.")) return;
    const ids=issuedLineDrafts.get(row).jobs.filter(job=>job!==key);
    const [line]=invoiceLinesForJobs(ids.map(id=>state.jobs.find(job=>job.id===id)));
    row.replaceWith(addIssuedLine(form,line));
    updateIssuedJobOptions(form);
  },
  payment:key=>paymentForm(findInvoice(key)),
  "mark-paid":key=>paymentForm(findInvoice(key),true),
  "download-pdf":key=>{const file=fileFor(findInvoice(key));download(file,file.name);},
  "share-pdf":async key=>{
    const file=fileFor(findInvoice(key));
    if(navigator.canShare?.({files:[file]})) {
      try { await navigator.share({files:[file]}); }
      catch(e) { if(e.name!=="AbortError") download(file,file.name); }
    } else download(file,file.name);
  },
  issue:key=>{
    save(draft=>{
      const invoice=draft.invoices.find(i=>i.id===key);
      invoice.issued=true;
      invoice.issuedAt=Date.now();
    },"Invoice marked as issued.");
    invoiceView(findInvoice(key));
  },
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
  "remove-payment":key=>{
    const invoice=state.invoices.find(i=>i.payments.some(p=>p.id===key));
    if(!invoice || !window.confirm("Remove this payment from the history?")) return;
    save(draft=>{const target=draft.invoices.find(i=>i.id===invoice.id);target.payments=target.payments.filter(p=>p.id!==key);},"Payment removed.");
    invoiceView(findInvoice(invoice.id));
  },
  "export-backup":()=>download(new Blob([error && typeof storedRecords==="string" ? storedRecords : JSON.stringify(state,null,2)],{type:"application/json"}),`MyInvoices-${today()}.json`),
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
  if(el.id==="year" || el.id==="month") {
    const isJobs=currentTab()==="trabalhos";
    if(el.id==="year") {
      if(isJobs) jobsYear=el.value;
      else year=el.value;
    } else {
      if(isJobs) jobsMonth=el.value;
      else month=el.value;
    }
    render();
  }
  if(el.matches("[data-site-picker]") && el.value) el.form.elements.site.value=el.value;
  if(el.form?.dataset.form==="issued-invoice" &&
    (el.name==="period" || el.name==="retained-job" || el.matches("[data-issued-job-picker]"))) {
    updateIssuedJobOptions(el.form);
  }
  if(el.form?.dataset.form==="invoice") {
    if(["client","period"].includes(el.name)) updateInvoiceJobs(el.form);
    if(el.name==="job") selectedInvoiceTotal(el.form);
    if(el.name==="date" && isDay(el.value)) el.form.elements.due.value=nextDay(el.value,state.settings.terms);
  }
});
document.addEventListener("input",event=>{
  const el=event.target;
  if(el.name==="site" && el.form) el.form.querySelector("[data-site-picker]").value="";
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
    if(!data.period.startsWith(jobsPeriod())) [jobsYear,jobsMonth]=data.period.split("-");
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
    year=invoice.period.slice(0,4);month=invoice.period.slice(5,7);
    navigate("invoices");
    invoiceView(invoice);
  },
  "issued-invoice"(data,key,form) {
    const edits=Array.from(form.querySelectorAll("[data-issued-line]"),line=>({
      original:issuedLineDrafts.get(line),
      values:{site:line.querySelector('[name="description"]').value.trim(),
      qty:line.querySelector('[name="quantity"]').value,
      rate:line.querySelector('[name="line-rate"]').value,
      dates:line.querySelector('[name="service-dates"]').value.trim(),
      notes:line.querySelector('[name="service-notes"]').value}
    }));
    const fields={...data,client:{name:data["bill-name"],address:data["bill-address"]},
      sender:{name:data["sender-name"],address:data["sender-address"],contact:data["sender-contact"],
        utr:data["sender-utr"],payment:data["payment-instructions"]}};
    const retainedLinks=new FormData(form).getAll("retained-job");
    save(draft=>{
      const index=draft.invoices.findIndex(i=>i.id===key);
      draft.invoices[index]=editIssuedInvoice(draft,draft.invoices[index],fields,edits,retainedLinks);
    },"Invoice updated. Your revised PDF is ready.");
    const revised=findInvoice(key);
    [year,month]=revised.period.split("-");
    render();
    invoiceView(revised);
  },
  payment(data,key,form) {
    const full=form.hasAttribute("data-full-payment");
    save(draft=>{
      const invoice=draft.invoices.find(i=>i.id===key);
      addPayment(invoice,full ? outstanding(invoice) : moneyInput(data.amount),data.date);
    },full ? "Invoice marked as paid." : "Payment recorded.");
    invoiceView(findInvoice(key));
  }
};
document.addEventListener("submit",event=>{
  const form=event.target;
  if(!form.dataset.form) return;
  event.preventDefault();
  const data=Object.fromEntries([...new FormData(form)].map(([key,value])=>[key,value.trim()]));
  try { forms[form.dataset.form](data,form.dataset.key,form); }
  catch(e) { form.querySelector(".dialog-error").textContent=e.message; }
});
fileInput.addEventListener("change",async()=>{
  const file=fileInput.files[0];
  fileInput.value="";
  if(!file) return;
  try {
    if(file.size>10_000_000) throw Error("The backup file must be 10 MB or less.");
    const backup=parseBackup(await file.text());
    if((error || state.clients.length || state.jobs.length || state.invoices.length || state.settings.name) &&
      !window.confirm("Replace the records in this browser with this backup?")) return;
    commit(draft=>Object.assign(draft,backup),true);
    render();
    toast("Backup imported.");
  } catch(e) { toast(e.message || "Could not import the backup."); }
});
window.addEventListener("hashchange",render);
render();
document.body.classList.add("app-ready");
