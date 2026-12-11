import {id,isDay,today,paymentHistory,superseded} from "./model.mjs?v=3";

export const bookLists=["entries","bank","matches","closes","credits","deliveries"];
const kinds=["income","expense","transfer","advance","refund"];
const emptyBooks=Object.fromEntries(bookLists.map(key=>[key,[]]));
export const books=state=>state.books ?? emptyBooks;
export function appendBook(state,key,value) {
  state.books ??= structuredClone(emptyBooks);
  state.books[key].push(value);
}
export const taxYear=date=>Number(date.slice(0,4))-(date.slice(5)<"04-06" ? 1 : 0);
export const inYear=(date,year)=>taxYear(date)===Number(year);
export const yearLabel=year=>year+"/"+String(Number(year)+1).slice(-2);

export function ledger(state) {
  const assigned=new Map();
  for(const entry of books(state).entries) if(entry.kind==="activity") assigned.set(entry.invoice,entry.category);
  const corrections=new Set(books(state).entries.filter(entry=>entry.kind==="correction").map(entry=>entry.target));
  const manual=books(state).entries.filter(entry=>!["activity","correction"].includes(entry.kind) && !corrections.has(entry.id));
  const payments=state.invoices.filter(invoice=>invoice.issued).flatMap(invoice=>
    paymentHistory(state,invoice).filter(p=>!p.reversal && p.date<=today()).map(p=>({
      id:JSON.stringify([invoice.id,p.id]), kind:"income", category:"Invoice receipt", invoice:invoice.id,
      activity:assigned.get(invoice.id) ?? "", date:p.date, amount:p.amount, bankAmount:p.amount-(p.cis ?? 0), cis:p.cis ?? 0,
      description:invoice.number+" · "+invoice.client.name, reference:p.reference ?? ""
    })));
  return [...manual,...payments].sort((a,b)=>b.date.localeCompare(a.date));
}

export function balanceRows(rows) {
  return rows.reduce((sum,row)=>{
    if(row.kind==="income") sum.income+=row.amount;
    if(row.kind==="expense") sum.expenses+=row.amount;
    if(row.kind==="refund") sum.income-=row.amount;
    sum.cis+=row.cis ?? 0;
    return sum;
  },{income:0,expenses:0,cis:0});
}
export const bankAmount=row=>row.bankAmount ?? (["expense","refund"].includes(row.kind) ? -row.amount : row.amount);

export function addEntry(state,entry) {
  if(!kinds.includes(entry.kind) || !isDay(entry.date) || entry.date>today() ||
     !Number.isSafeInteger(entry.amount) || entry.amount<=0 || !entry.description || !entry.category) {
    throw Error("Enter a valid date, amount, description and category.");
  }
  appendBook(state,"entries",{...entry,id:id()});
}
export function creditBalance(state,invoice) {
  return books(state).credits.filter(credit=>credit.invoice===invoice.id).reduce((sum,credit)=>sum+credit.amount,0);
}
export function addCredit(state,invoice,amount,reason) {
  if(!invoice?.issued || superseded(state,invoice) || !reason || !Number.isSafeInteger(amount) ||
     amount<=0 || amount+creditBalance(state,invoice)>invoice.total) throw Error("Enter a reason and an amount within the invoice total.");
  const key=id();
  let sequence=books(state).credits.length+1;
  const taken=new Set([...state.invoices,...books(state).credits].map(row=>row.number.toUpperCase()));
  let number;
  do { number="CN-"+String(sequence++).padStart(6,"0"); } while(taken.has(number));
  const credit={id:key,number,invoice:invoice.id,date:today(),amount,reason};
  appendBook(state,"credits",credit);
  return credit;
}
export function refundable(state,invoice) {
  const receipts=paymentHistory(state,invoice).filter(p=>!p.reversal && p.date<=today());
  const gross=receipts.reduce((sum,p)=>sum+p.amount,0);
  const cash=receipts.reduce((sum,p)=>sum+p.amount-(p.cis ?? 0),0);
  const refunded=books(state).entries.filter(e=>e.kind==="refund" && e.invoice===invoice.id).reduce((sum,e)=>sum+e.amount,0);
  return Math.max(0,Math.min(cash,gross-invoice.total+creditBalance(state,invoice))-refunded);
}

function readCSV(text) {
  const rows=[];
  let fields=[], cell="", quoted=false;
  const data=text.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n")+"\n";
  for(let i=0;i<data.length;i++) {
    const char=data[i];
    if(char==='"') {
      if(quoted && data[i+1]==='"') {cell+='"';i++;}
      else if(quoted || !cell) quoted=!quoted;
      else throw Error("Check the CSV quotes.");
    } else if(!quoted && (char==="," || char==="\n")) {
      fields.push(cell.trim());cell="";
      if(char==="\n") {if(fields.some(Boolean)) rows.push(fields);fields=[];}
    } else cell+=char;
  }
  if(quoted) throw Error("The CSV contains an unterminated quote.");
  return rows;
}
export function bankPreview(state,text,account) {
  if(!account.trim() || text.length>500000) throw Error("Enter an account label and a CSV below 500 KB.");
  const [header,...lines]=readCSV(text);
  const columns=header?.map(key=>key.toLowerCase());
  const indexes=["date","description","amount","id"].map(key=>columns?.indexOf(key) ?? -1);
  if(indexes.slice(0,3).some(index=>index<0) || !lines.length) throw Error("Use the template: Date, Description, Amount and optional ID.");
  const known=new Map(books(state).bank.map(row=>[row.id,row]));
  const batch=new Map();
  const occurrences=new Map();
  let duplicates=0;
  for(const line of lines) {
    const [raw,description,decimal,externalId]=indexes.map(index=>line[index] ?? "");
    const date=/^\d{2}\/\d{2}\/\d{4}$/.test(raw) ? raw.split("/").reverse().join("-") : raw;
    const [whole,fraction=""]=decimal.replace(/^[-+]/,"").split(".");
    const amount=(Number(whole)*100+Number(fraction.padEnd(2,"0")))*(decimal.startsWith("-") ? -1 : 1);
    if(!isDay(date) || date>today() || !description || description.length>240 || !/^[+-]?\d{1,8}(\.\d{1,2})?$/.test(decimal) || !amount) throw Error("Check line "+(batch.size+duplicates+2)+". Use a valid date and a non-zero signed amount.");
    const identity=JSON.stringify([account.toLowerCase(),date,description,amount]);
    const count=(occurrences.get(identity) ?? 0)+1;
    occurrences.set(identity,count);
    const key=externalId ? JSON.stringify([account.toLowerCase(),externalId]) : JSON.stringify([identity,count]);
    const prior=known.get(key) ?? batch.get(key);
    if(prior) {
      if(prior.date!==date || prior.amount!==amount || prior.description!==description) throw Error("A bank ID already exists with different details.");
      duplicates++;
    } else batch.set(key,{id:key,account,date,description,amount});
  }
  return {rows:[...batch.values()],duplicates};
}

export function bankReview(state,bank,keys,reason) {
  if(!books(state).bank.some(row=>row.id===bank.id) || !reason.trim() || new Set(keys).size!==keys.length) throw Error("Choose a bank line and enter an explanation.");
  const latest=new Map(books(state).matches.map(match=>[match.bank,match]));
  const used=new Set([...latest.values()].filter(match=>match.bank!==bank.id).flatMap(match=>match.keys));
  const byId=new Map(ledger(state).map(row=>[row.id,row]));
  const rows=keys.map(key=>byId.get(key));
  if(rows.some(row=>!row || used.has(row.id) || Math.sign(bankAmount(row))!==Math.sign(bank.amount)) ||
      (rows.length && rows.reduce((total,row)=>total+bankAmount(row),0)!==bank.amount)) {
    throw Error("Selected entries must be available and total the signed bank amount.");
  }
  appendBook(state,"matches",{id:id(),bank:bank.id,keys,reason,date:today()});
}

export function reviewStatus(match,row,byId) {
  if(!match) return "Unreviewed";
  if(!match.keys.length) return "Explained";
  const entries=match.keys.map(key=>byId.get(key));
  return entries.some(entry=>!entry) || entries.reduce((sum,entry)=>sum+bankAmount(entry),0)!==row.amount ? "Review again" : "Matched";
}

export function validateBooks(state) {
  if(state.books===undefined) return;
  const data=state.books;
  const string=(value,max=500)=>typeof value==="string" && value.length<=max;
  const positive=n=>Number.isSafeInteger(n)&&n>0;
  const checks={
    entries:e=>e.kind==="correction" ? isDay(e.date)&&string(e.description)&&data.entries.some(entry=>entry.id===e.target&&kinds.includes(entry.kind)&&!entry.invoice) : e.kind==="activity" ? string(e.category)&&state.invoices.some(i=>i.id===e.invoice&&i.issued) :
      kinds.includes(e.kind)&&isDay(e.date)&&positive(e.amount)&&string(e.category)&&string(e.description)&&string(e.reference)&&string(e.activity)&&(e.bankAmount===undefined || Number.isSafeInteger(e.bankAmount)&&Math.abs(e.bankAmount)===e.amount)&&
      (!e.attachment || (string(e.attachment.name,200)&&["image/jpeg","image/png","application/pdf"].includes(e.attachment.type)&&string(e.attachment.data,700000)&&/^[A-Za-z0-9+/]+={0,2}$/.test(e.attachment.data))) &&
      (e.kind!=="refund" || state.invoices.some(i=>i.id===e.invoice&&i.issued)),
    bank:e=>isDay(e.date)&&Number.isSafeInteger(e.amount)&&e.amount!==0&&string(e.description,240)&&string(e.account,100),
    matches:e=>data.bank.some(row=>row.id===e.bank)&&isDay(e.date)&&string(e.reason)&&Array.isArray(e.keys)&&e.keys.every(key=>string(key)),
    closes:e=>Number.isInteger(e.year)&&isDay(e.date)&&string(e.activity)&&string(e.csv,3000000),
    credits:e=>state.invoices.some(i=>i.id===e.invoice&&i.issued)&&isDay(e.date)&&positive(e.amount)&&string(e.reason)&&string(e.number,50),
    deliveries:e=>state.invoices.some(i=>i.id===e.invoice&&i.issued)&&isDay(e.date)&&string(e.note)
  };
  if(!data || bookLists.some(key=>!Array.isArray(data[key]) ||
      !data[key].every(e=>e && string(e.id,1600)&&checks[key](e)) ||
      new Set(data[key].map(e=>e.id)).size!==data[key].length)) throw Error("The accounting records in this backup are invalid.");
  for(const invoice of state.invoices) if(creditBalance(state,invoice)>invoice.total) throw Error("Credits exceed an invoice total.");
}

export function preserveBooks(before,after) {
  for(const key of bookLists) {
    const current=new Map(books(after)[key].map(entry=>[entry.id,entry]));
    for(const entry of books(before)[key]) {
      if(JSON.stringify(entry)!==JSON.stringify(current.get(entry.id))) throw Error("This backup would overwrite accounting history. Restore it in an empty browser profile.");
    }
  }
}
export const csv=rows=>"\uFEFF"+rows.map(row=>row.map(value=>{
  const text=String(value ?? "");
  return '"'+(typeof value!=="number" && /^(?:\s*[=+@-]|[\t\r\n])/.test(text) ? "'" : "")+text.replaceAll('"','""')+'"';
}).join(",")).join("\r\n");
