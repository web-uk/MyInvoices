import {KEY,blank,gbp,today,isDay,dateLabel,nextDay,id,jobTotal,paid,outstanding,status,report,moneyInput,makeInvoice,addPayment,nextReference,parseBackup,daysForMonth,receivables,daysOverdue} from "./model.mjs";
import {invoicePdf} from "./pdf.mjs";

const root = document.querySelector("#app");
const dialog = document.querySelector("#dialog");
const modal = document.querySelector("#dialog-content");
const fileInput = document.querySelector("#backup-file");
const months = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const tabNames = ["resumo","trabalhos","invoices","clientes","dados"];
const columns = ["Realizado","Faturado","Recebido","Saldo em aberto"];
const entity = {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};
const h = text => String(text ?? "").replace(/[&<>"']/g, character=>entity[character]);
const button = (label,action,key="",variant="") => `<button type="button" class="${variant}" data-action="${action}" data-key="${h(key)}">${label}</button>`;
const pill = (label, variant="") => `<span class="pill ${variant}">${label}</span>`;
const monthLabel = period => `${months[Number(period.slice(5))-1]} ${period.slice(0,4)}`;
const range =  new Set(tabNames);
let error = "";
let state = blank();
try {
  const stored = localStorage.getItem(KEY);
  if (stored) state = parseBackup(stored);
} catch {
  error = "O navegador não conseguiu carregar os registros. Confira o armazenamento ou importe um backup antes de registrar novos dados.";
}
let year = today().slice(0,4);
let month = today().slice(5,7);
let toastTimeout;
const invoiceFilters = {status:"all", search:""};
const customerFilters = {open:false,search:""};
const fold = value => value.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase();
const searchField = (label,key,value,placeholder) =>
  `<label class="list-search"><span>${label}</span><input type="search" id="${key}" value="${h(value)}" placeholder="${placeholder}"></label>`;
const statusFilters = [
  ["all","Todas"],["open","Em aberto"],["overdue","Vencidas"],["paid","Pagas"],["draft","Rascunhos"]
];
const invoiceBadge = invoice => {
  const [name,category] = status(invoice);
  if(category!=="overdue") return pill(name,category);
  const days=daysOverdue(invoice.due);
  return pill(`${days} ${days===1?"dia":"dias"} em atraso`,category);
};

function toast(message) {
  const box = document.querySelector("#toast");
  box.textContent=message;
  box.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout=setTimeout(()=>box.classList.remove("show"),4300);
}
function commit(change) {
  const draft=structuredClone(state);
  const result=change(draft);
  localStorage.setItem(KEY,JSON.stringify(draft));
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
const belongs = value => value.startsWith(period());
const clientName = key => state.clients.find(client=>client.id===key)?.name || "Cliente";
const attachedJobs = () => new Map(state.invoices.flatMap(invoice=>invoice.jobs.map(job=>[job,invoice])));
function heading(title,description,actions="") {
  return `<header class="hero"><div><h1>${title}</h1><p class="muted">${description}</p></div><div class="actions">${actions}</div></header>`;
}
function filters() {
  const years=new Set([today().slice(0,4),year,String(Number(today().slice(0,4))-1),String(Number(today().slice(0,4))+1)]);
  state.jobs.forEach(j=>years.add(j.date.slice(0,4)));
  state.invoices.forEach(i=>years.add(i.period.slice(0,4)));
  return `<div class="filters"><label>Ano <select id="year">${[...years].sort().reverse().map(value=>`<option ${value===year?"selected":""}>${value}</option>`).join("")}</select></label>
  <label>Mês <select id="month"><option value="">Ano inteiro</option>${months.map((name,index)=>{
    const value=String(index+1).padStart(2,"0");
    return `<option value="${value}" ${value===month?"selected":""}>${name}</option>`;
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
    return `<tr><td><strong>${h(j.site)}</strong><span class="cell-detail">${dateLabel(j.date)}${j.note?" · "+h(j.note):""}</span></td>
    <td>${h(clientName(j.client))}</td><td class="num">${gbp(jobTotal(j))}</td>
    <td>${invoice ? pill(invoice.issued?"Faturado":"Em rascunho","invoiced") : pill("A faturar")}</td>
    ${editable ? `<td class="num">${invoice?button("Ver invoice","view-invoice",invoice.id,"quiet inline"):button("Editar","edit-job",j.id,"quiet inline")}</td>` : ""}</tr>`;
  }).join("");
}
function workTable(jobs,editable=false) {
  return table([["Trabalho"],["Cliente"],["Valor","num"],["Situação"],...(editable?[["Ações","num"]]:[])],jobRows(jobs,editable),"work-table");
}
function sortedJobs() {
  return [...state.jobs].sort((a,b)=>b.date.localeCompare(a.date));
}
function receivablesPanel() {
  const [current,...late] = receivables(state.invoices.filter(invoice=>belongs(invoice.period)));
  const overdue=late.reduce((total,amount)=>total+amount,0);
  const values=[current,...late];
  const max=Math.max(1,...values);
  const labels=["No prazo","1 a 15 dias","16 a 30 dias","31 a 45 dias","Mais de 45 dias"];
  return `<section class="panel collection-panel">
    <header class="panel-head"><div><h2>A receber</h2><p class="muted small">Saldo das invoices emitidas no período de serviço</p></div><strong class="collection-total">${gbp(current+overdue)}</strong></header>
    <div class="collection-totals"><div><span>No prazo</span><strong>${gbp(current)}</strong></div><div><span>Vencido</span><strong>${gbp(overdue)}</strong></div></div>
    <ul class="aging-list" aria-label="Saldos por dias de atraso">${values.map((amount,i)=>`<li><span>${labels[i]}</span><span aria-hidden="true" class="aging-track"><span class="${i?"late":""}" style="width:${(amount*100/max).toFixed(3)}%"></span></span><strong>${gbp(amount)}</strong></li>`).join("")}</ul>
  </section>`;
}
function overview() {
  const jobs=sortedJobs().filter(job=>belongs(job.date));
  const annual=months.map((name,i)=>{
    const value=daysForMonth(year,i+1);
    return `<tr class="${value===period()?"active-month":""}"><td>${button(name,"view-month",value.slice(5),"quiet inline")}</td>
    ${report(state,value).map(cents=>`<td class="num">${gbp(cents)}</td>`).join("")}</tr>`;
  }).join("");
  return heading("Resumo","Acompanhe seus trabalhos e pagamentos.")+
    `<nav class="quick-actions" aria-label="Ações rápidas">${button("+ Trabalho","new-job","","primary")}${button("+ Invoice","new-invoice")}${button("+ Cliente","new-client")}</nav>`+
    filters()+
    (!state.settings.name || !state.clients.length ? `<div class="notice"><strong>Configure sua primeira invoice</strong><p class="small">Preencha seus dados e cadastre um cliente para começar.</p><div class="actions">${button("Meus dados","go","dados","quiet")}</div></div>` : "")+
    `<section class="metrics" aria-label="Totais do período">${report(state,period()).map((amount,i)=>`<article class="metric"><span>${columns[i]}</span><strong>${gbp(amount)}</strong></article>`).join("")}</section>
    ${receivablesPanel()}
    <section class="panel"><div class="panel-head"><h2>Invoices recentes</h2><a href="#invoices">Ver invoices</a></div>
    ${invoiceList(state.invoices.filter(i=>belongs(i.period)).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,4))}
    </section>
    <section class="panel"><div class="panel-head"><div><h2>Trabalhos recentes</h2><p class="muted small">${month ? monthLabel(period()) : year}</p></div><a href="#trabalhos">Ver trabalhos</a></div>
    ${jobs.length ? workTable(jobs.slice(0,5)) : empty("Nenhum trabalho neste período","Os trabalhos lançados neste mês aparecem aqui.",button("Registrar trabalho","new-job","","primary"))}</section>
    <section class="panel"><div class="panel-head"><div><h2>Fechamento anual</h2><p class="muted small">Valores pelo mês do serviço, incluindo recebimentos vinculados.</p></div></div>
    ${table([["Mês"],...columns.map(c=>[c,"num"])],annual,"overview-table")}</section>`;
}
function jobsPage() {
  const jobs=sortedJobs().filter(job=>belongs(job.date));
  return heading("Trabalhos","Registre cada serviço, data e tarifa.",button("+ Trabalho","new-job","","primary"))+
    filters()+`<section class="panel"><div class="panel-head"><h2>${jobs.length===1 ? "1 trabalho" : jobs.length+" trabalhos"}</h2><div class="actions">${button("Criar invoice","new-invoice")}</div></div>
    ${jobs.length ? workTable(jobs,true) : empty("Sem trabalhos no período","Cadastre um trabalho ou selecione outro mês.")}</section>`;
}
function invoiceList(invoices) {
  if (!invoices.length) return empty("Nenhuma invoice encontrada","Confira o período ou selecione trabalhos para criar uma invoice.");
  return `<div class="record-list">${invoices.map(inv=>`<button type="button" class="record" data-action="view-invoice" data-key="${h(inv.id)}">
    <span class="record-main"><strong>${h(inv.client.name)}</strong><span class="cell-detail">${h(inv.number)} · ${dateLabel(inv.date)}</span></span>
    <span class="record-end"><strong>${gbp(inv.total)}</strong>${invoiceBadge(inv)}</span></button>`).join("")}</div>`;
}
function invoiceResults() {
  const search=fold(invoiceFilters.search.trim());
  const invoices=state.invoices.filter(inv=>{
    if (!belongs(inv.period) || !fold(inv.number+" "+inv.client.name).includes(search)) return false;
    const type=invoiceFilters.status;
    if(type==="open") return inv.issued && outstanding(inv)>0;
    return type==="all" || status(inv)[1]===type;
  }).sort((a,b)=>b.date.localeCompare(a.date));
  return invoiceList(invoices);
}
function invoicePage() {
  return heading("Invoices","Emita, baixe o PDF e registre pagamentos.",button("+ Invoice","new-invoice","","primary"))+
    filters()+`<section class="panel"><div class="list-controls">
    ${searchField("Buscar invoices","invoice-search",invoiceFilters.search,"Cliente ou número")}
    <div class="filter-chips" role="group" aria-label="Status da invoice">${statusFilters.map(([key,label])=>`<button type="button" data-action="invoice-filter" data-key="${key}" aria-pressed="${invoiceFilters.status===key}">${label}</button>`).join("")}</div>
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
  if(!entries.length) return empty("Nenhum cliente encontrado","Cadastre um cliente ou ajuste a busca.");
  return `<div class="record-list">${entries.map(({client,open})=>`<button type="button" class="record" data-action="view-client" data-key="${h(client.id)}">
    <span class="record-main"><strong>${h(client.name)}</strong><span class="cell-detail">${h(client.email||client.address)}</span></span>
    <span class="record-end"><strong>${gbp(open)}</strong><span class="cell-detail">A receber</span></span></button>`).join("")}</div>`;
}
function clientsPage() {
  return heading("Clientes","Reutilize dados e confira o saldo de cada cliente.",button("+ Cliente","new-client","","primary"))+
    `<section class="panel"><div class="list-controls">${searchField("Buscar clientes","client-search",customerFilters.search,"Nome ou e-mail")}
    <div class="filter-chips" role="group" aria-label="Filtrar clientes">
      <button type="button" data-action="client-filter" data-key="all" aria-pressed="${!customerFilters.open}">Todos</button>
      <button type="button" data-action="client-filter" data-key="open" aria-pressed="${customerFilters.open}">Com saldo em aberto</button>
    </div></div><div id="client-results">${clientsResults()}</div></section>`;
}
function clientView(client) {
  const invoices=clientInvoices(client.id).sort((a,b)=>b.date.localeCompare(a.date));
  const [current,...late]=receivables(invoices);
  const overdue=late.reduce((total,amount)=>total+amount,0);
  show(h(client.name),`<p class="muted">${h(client.address).replaceAll("\n","<br>")}</p>
    ${client.email ? `<p class="muted">${h(client.email)}</p>`:""}
    <div class="collection-totals"><div><span>No prazo</span><strong>${gbp(current)}</strong></div><div><span>Vencido</span><strong>${gbp(overdue)}</strong></div></div>
    <h3>Invoices do cliente</h3>${invoiceList(invoices)}
    <div class="actions">${button("Editar cliente","edit-client",client.id)}</div>`);
}
const field = (label,name,value="",attributes="",type="text") => `<label><span>${label}</span><input type="${type}" name="${name}" value="${h(value)}" ${attributes}></label>`;
const area = (label,name,value="",attributes="") => `<label class="span"><span>${label}</span><textarea rows="3" name="${name}" ${attributes}>${h(value)}</textarea></label>`;
function settingsPage() {
  const s=state.settings;
  return heading("Dados","Configure as informações reutilizadas nas invoices.")+
    `<div class="settings-grid"><section class="panel"><div class="panel-head"><h2>Remetente e faturamento</h2></div>
    <form class="form-body" data-form="settings"><div class="form-grid">
    ${field("Nome ou empresa","name",s.name,'required maxlength="100"')}
    ${field("E-mail ou telefone","contact",s.contact,'maxlength="100"')}
    ${area("Endereço postal","address",s.address,'required maxlength="250"')}
    ${field("Tarifa padrão (£)","rate",(s.rate/100).toFixed(2),'required inputmode="decimal"')}
    ${field("Prazo de pagamento em dias","terms",s.terms,'min="0" max="365" required',"number")}
    ${field("Prefixo da invoice","prefix",s.prefix,'maxlength="20"')}
    ${field("Próximo número sugerido","next",s.next,'min="1" max="99999999" required',"number")}
    ${field("UTR (opcional)","utr",s.utr,'maxlength="30"')}
    ${area("Dados de pagamento (opcional)","payment",s.payment,'maxlength="240" placeholder="Bank, sort code, account number"')}
    </div><div class="actions"><button class="primary" type="submit">Salvar dados</button></div><p class="dialog-error" role="alert"></p></form></section>
    <section class="panel"><div class="panel-head"><h2>Backup</h2></div><div class="form-body">
    <p class="muted">Os registros ficam neste navegador. Baixe um backup para guardar uma cópia ou transferir os dados para outro aparelho.</p>
    <div class="actions">${button("Baixar backup","export-backup")}${button("Importar backup","import-backup")}</div></div></section></div>`;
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
  modal.innerHTML=`<header class="dialog-head"><h2 id="modal-title">${title}</h2>${button("Fechar","close","","quiet")}</header><div class="dialog-body">${body}</div>`;
  dialog.setAttribute("aria-labelledby","modal-title");
  if(!dialog.open) dialog.showModal();
}
function close() { if(dialog.open) dialog.close(); }
const formError = '<p class="dialog-error" role="alert"></p>';
function clientForm(client={}) {
  show(client.id?"Editar cliente":"Novo cliente",`<form data-form="client" data-key="${h(client.id)}"><div class="form-grid">
    ${field("Nome ou empresa","name",client.name,'required maxlength="100"')}
    ${field("E-mail (opcional)","email",client.email,'maxlength="100"',"email")}
    ${area("Endereço para a invoice","address",client.address,'required maxlength="250"')}
    </div><div class="actions"><button class="primary">Salvar cliente</button></div>${formError}</form>`);
}
const options = selected => state.clients.map(c=>`<option value="${h(c.id)}" ${c.id===selected?"selected":""}>${h(c.name)}</option>`).join("");
function workForm(job={}) {
  if(!state.clients.length) {
    show("Cadastre um cliente",'<p class="muted">Cada trabalho precisa de um cliente para entrar na invoice.</p><div class="actions">'+button("Cadastrar cliente","new-client","","primary")+"</div>");
    return;
  }
  const todayDate=today();
  const defaultDate=month && !todayDate.startsWith(period()) ? period()+"-01" : todayDate;
  const last = sortedJobs()[0];
  const locations=[...new Set(state.jobs.map(j=>j.site))].sort();
  show(job.id?"Editar trabalho":"Registrar trabalho",`<form data-form="job" data-key="${h(job.id)}"><div class="form-grid">
    <label><span>Cliente</span><select name="client" required>${options(job.client || last?.client)}</select></label>
    ${field("Data do serviço","date",job.date || defaultDate,"required","date")}
    ${field("Local ou serviço","site",job.site,'required maxlength="100" list="saved-sites"')}
    <datalist id="saved-sites">${locations.map(site=>`<option value="${h(site)}"></option>`).join("")}</datalist>
    ${field("Quantidade","qty",job.qty ?? 1,'required min="0.01" max="10000" step="0.01"',"number")}
    ${field("Tarifa (£)","rate",((job.rate ?? state.settings.rate)/100).toFixed(2),'required inputmode="decimal"')}
    ${area("Observações (opcional)","note",job.note,'maxlength="200"')}
    </div><div class="actions"><button class="primary">Salvar trabalho</button>${job.id ? button("Excluir","delete-job",job.id,"danger") : ""}</div>${formError}</form>`);
}
function selectedInvoiceTotal(form) {
  const keys = new Set(new FormData(form).getAll("job"));
  const amount = state.jobs.reduce((sum,job)=>keys.has(job.id)?sum+jobTotal(job):sum,0);
  form.querySelector("#selected-total").textContent = `${keys.size} ${keys.size===1?"trabalho":"trabalhos"} · ${gbp(amount)}`;
  form.querySelector("button[type=submit]").disabled=!keys.size;
}
function updateInvoiceJobs(form) {
  const {client,period:month}=Object.fromEntries(new FormData(form));
  const used=attachedJobs();
  const draft=findInvoice(form.dataset.key);
  const jobs=sortedJobs().filter(j=>j.client===client && j.date.startsWith(month) && (!used.has(j.id) || used.get(j.id).id===draft?.id));
  const keepSelection=draft?.client.id===client && draft.period===month;
  form.querySelector("#eligible").innerHTML= jobs.length ? `<div class="check-list">${jobs.map(j=>`<label><input type="checkbox" name="job" value="${h(j.id)}" ${!keepSelection || draft.jobs.includes(j.id) ? "checked":""}><span>${h(j.site)} <small class="muted">${dateLabel(j.date)}</small></span><span class="num">${gbp(jobTotal(j))}</span></label>`).join("")}</div>` :
    '<p class="muted form-note">Sem trabalhos disponíveis para este cliente neste mês.</p>';
  selectedInvoiceTotal(form);
}
function invoiceForm(draft) {
  if(!state.settings.name.trim() || !state.settings.address.trim()) {
    show("Complete seus dados",'<p class="muted">Para emitir uma invoice, informe seu nome e endereço de faturamento.</p><div class="actions">'+button("Abrir Dados","go","dados","primary")+"</div>");
    return;
  }
  if(!state.clients.length) { clientForm(); return; }
  const date=draft?.date || today();
  const selectedMonth=draft?.period || (month?period():date.slice(0,7));
  const available=sortedJobs().find(j=>j.date.startsWith(selectedMonth) && !attachedJobs().has(j.id));
  show(draft?"Editar rascunho":"Criar invoice",`<form data-form="invoice" data-key="${h(draft?.id)}"><div class="form-grid">
  <label><span>Cliente</span><select name="client" required>${options(draft?.client.id || available?.client)}</select></label>
  ${field("Mês dos trabalhos","period",selectedMonth,"required","month")}
  ${field("Número da invoice","number",draft?.number || nextReference(state).number,'required maxlength="28"')}
  ${field("Data de emissão","date",date,"required","date")}
  ${field("Vencimento","due",draft?.due || nextDay(date,state.settings.terms),"required","date")}
  ${field("Purchase order (opcional)","order",draft?.order,'maxlength="40"')}
  ${field("Assunto (opcional)","subject",draft?.subject,'maxlength="100"')}
  </div><div id="eligible"></div><div class="actions"><button type="submit" class="primary">${draft?"Salvar rascunho":"Criar rascunho"}</button><output class="small muted" id="selected-total"></output></div>${formError}</form>`);
  updateInvoiceJobs(modal.querySelector("form"));
}
function invoiceView(invoice) {
  const rows=invoice.lines.map(line=>`<tr><td>${h(line.site)}<span class="cell-detail">${line.dates.map(dateLabel).join(", ")}</span></td><td class="num">${line.qty}</td><td class="num">${gbp(line.amount)}</td></tr>`).join("");
  const transaction=invoice.payments.map(p=>`<tr><td>${dateLabel(p.date)}</td><td class="num">${gbp(p.amount)}</td><td class="num">${button("Remover","remove-payment",p.id,"quiet inline")}</td></tr>`).join("");
  show(h(invoice.number),`<p><strong>${h(invoice.client.name)}</strong> ${invoiceBadge(invoice)}</p>
    <p class="muted small">${monthLabel(invoice.period)} · Vencimento ${dateLabel(invoice.due)}</p>
    ${invoice.order ? `<p class="small">Purchase order <strong>${h(invoice.order)}</strong></p>` : ""}
    ${invoice.subject ? `<p class="small">${h(invoice.subject)}</p>` : ""}
    ${table([["Serviço"],["Qtd","num"],["Valor","num"]],rows+`<tr><td><strong>Total</strong></td><td></td><td class="num"><strong>${gbp(invoice.total)}</strong></td></tr>`)}
    ${invoice.issued?`<p>Recebido <strong>${gbp(paid(invoice))}</strong> · Saldo <strong>${gbp(outstanding(invoice))}</strong></p>`:""}
    <div class="actions">${button("Baixar PDF","download-pdf",invoice.id,"primary")}
    ${typeof navigator.share==="function" ? button("Compartilhar PDF","share-pdf",invoice.id):""}
    ${!invoice.issued ? button("Marcar como emitida","issue",invoice.id)+button("Editar rascunho","edit-invoice",invoice.id)+button("Excluir rascunho","delete-invoice",invoice.id,"danger") :
      outstanding(invoice)>0 ? button("Registrar pagamento","payment",invoice.id) : ""}</div>
    ${transaction ? `<details class="details"><summary>Histórico de pagamentos</summary>${table([["Data"],["Valor","num"],["Ações","num"]],transaction)}</details>`:""}`);
}
function paymentForm(invoice) {
  show("Registrar pagamento",`<form data-form="payment" data-key="${h(invoice.id)}"><p class="muted form-note">Saldo de ${gbp(outstanding(invoice))} na invoice ${h(invoice.number)}.</p><div class="form-grid">
  ${field("Valor recebido (£)","amount",(outstanding(invoice)/100).toFixed(2),'required inputmode="decimal"')}
  ${field("Data do pagamento","date",today(),"required","date")}
  </div><div class="actions"><button class="primary">Salvar pagamento</button>${button("Voltar","view-invoice",invoice.id)}</div>${formError}</form>`);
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
  "edit-job":key=>workForm(state.jobs.find(j=>j.id===key)),
  "new-client":()=>clientForm(),
  "edit-client":key=>clientForm(state.clients.find(c=>c.id===key)),
  "new-invoice":()=>invoiceForm(),
  "edit-invoice":key=>{
    const draft=findInvoice(key);
    if(draft && !draft.issued) invoiceForm(draft);
  },
  "view-invoice":key=>invoiceView(findInvoice(key)),
  payment:key=>paymentForm(findInvoice(key)),
  "download-pdf":key=>{const file=fileFor(findInvoice(key));download(file,file.name);},
  "share-pdf":async key=>{
    const file=fileFor(findInvoice(key));
    if(navigator.canShare?.({files:[file]})) {
      try { await navigator.share({files:[file]}); }
      catch(e) { if(e.name!=="AbortError") download(file,file.name); }
    } else download(file,file.name);
  },
  issue:key=>{
    save(draft=>{draft.invoices.find(i=>i.id===key).issued=true;},"Invoice marcada como emitida.");
    invoiceView(findInvoice(key));
  },
  "delete-invoice":key=>{
    if(!window.confirm("Excluir este rascunho? Os trabalhos voltam a ficar disponíveis para faturar.")) return;
    save(draft=>{draft.invoices=draft.invoices.filter(i=>i.id!==key || i.issued);},"Rascunho excluído.");
    close();
  },
  "delete-job":key=>{
    if(!window.confirm("Excluir este trabalho?")) return;
    save(draft=>{draft.jobs=draft.jobs.filter(j=>j.id!==key);},"Trabalho excluído.");
    close();
  },
  "remove-payment":key=>{
    const invoice=state.invoices.find(i=>i.payments.some(p=>p.id===key));
    if(!invoice || !window.confirm("Remover este pagamento do histórico?")) return;
    save(draft=>{const target=draft.invoices.find(i=>i.id===invoice.id);target.payments=target.payments.filter(p=>p.id!==key);},"Pagamento removido.");
    invoiceView(findInvoice(invoice.id));
  },
  "export-backup":()=>download(new Blob([JSON.stringify(state,null,2)],{type:"application/json"}),`MyInvoices-${today()}.json`),
  "import-backup":()=>fileInput.click()
};
document.addEventListener("click", async event=>{
  const trigger=event.target.closest("[data-action]");
  if(!trigger) return;
  try{await actions[trigger.dataset.action]?.(trigger.dataset.key);}
  catch(e){toast(e.message || "Não foi possível concluir a ação.");}
});
document.addEventListener("change", event=>{
  const el=event.target;
  if(el.id==="year") { year=el.value;render(); }
  if(el.id==="month") { month=el.value;render(); }
  if(el.form?.dataset.form==="invoice") {
    if(["client","period"].includes(el.name)) updateInvoiceJobs(el.form);
    if(el.name==="job") selectedInvoiceTotal(el.form);
    if(el.name==="date" && isDay(el.value)) el.form.elements.due.value=nextDay(el.value,state.settings.terms);
  }
});
document.addEventListener("input",event=>{
  const el=event.target;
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
    if(!data.name || !data.address || !Number.isInteger(next) || !Number.isInteger(terms) || terms<0 || terms>365 || next<1 || next>99999999) throw Error("Confira os dados de faturamento.");
    save(draft=>{draft.settings={...data,next,terms,rate};},"Dados salvos.");
  },
  client(data,key) {
    if(!data.name || !data.address) throw Error("Informe o nome e o endereço do cliente.");
    save(draft=>{
      if(key) Object.assign(draft.clients.find(c=>c.id===key),data);
      else draft.clients.push({...data,id:id()});
    },"Cliente salvo.");
    close();
    if(currentTab()==="resumo" && state.clients.length===1) navigate("clientes");
  },
  job(data,key) {
    const qty=Number(data.qty), rate=moneyInput(data.rate);
    if(!data.site || !isDay(data.date) || qty<=0 || qty>10000 || !state.clients.some(c=>c.id===data.client)) throw Error("Confira o cliente, a data do serviço e a quantidade.");
    if(key && attachedJobs().has(key)) throw Error("Este trabalho já está vinculado a uma invoice.");
    year=data.date.slice(0,4);month=data.date.slice(5,7);
    save(draft=>{
      if(key) Object.assign(draft.jobs.find(j=>j.id===key),{...data,qty,rate});
      else draft.jobs.push({...data,id:id(),qty,rate});
    },"Trabalho salvo.");
    close();
    navigate("trabalhos");
  },
  invoice(data,key,form) {
    const previous=findInvoice(key);
    if(key && (!previous || previous.issued)) throw Error("Esta invoice já foi emitida.");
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
    },previous?"Rascunho atualizado.":"Rascunho criado.");
    year=invoice.period.slice(0,4);month=invoice.period.slice(5,7);
    navigate("invoices");
    invoiceView(invoice);
  },
  payment(data,key) {
    save(draft=>addPayment(draft.invoices.find(i=>i.id===key),moneyInput(data.amount),data.date),"Pagamento registrado.");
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
    if(file.size>10_000_000) throw Error("O backup deve ter até 10 MB.");
    const backup=parseBackup(await file.text());
    if((state.clients.length || state.jobs.length || state.invoices.length || state.settings.name) &&
      !window.confirm("Substituir os registros deste navegador pelo conteúdo do backup?")) return;
    save(draft=>Object.assign(draft,backup),"Backup importado.");
  } catch(e) { toast(e.message || "Não foi possível importar o backup."); }
});
window.addEventListener("hashchange",render);
render();
