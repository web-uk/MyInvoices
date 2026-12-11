import {dateLabel,gbp} from "./model.mjs?v=3";

const ascii = input => String(input).replace(/[–—]/g,"-").replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[^\x20-\x7e\xa0-\xff]/g,"?");
const pdfString = input => ascii(input).replace(/[()\\\xa0-\xff]/g, char => char.charCodeAt(0)>127 ? "\\" + char.charCodeAt(0).toString(8) : "\\"+char);
const wrap = (input, limit) => String(input).split("\n").flatMap(paragraph => {
  const words = paragraph.trim().split(/\s+/).flatMap(word=>word.length>limit ? word.match(new RegExp(`.{1,${limit}}`, "gu")) : [word]);
  const lines = [""];
  for (const word of words) {
    const last = lines.length - 1;
    if (lines[last] && lines[last].length + 1 + word.length > limit) lines.push(word);
    else lines[last] = lines[last] ? lines[last] + " " + word : word;
  }
  return lines;
});
const quantity = value => new Intl.NumberFormat("en-GB",{minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
const englishMonth = period => new Intl.DateTimeFormat("en-GB",{year:"numeric",month:"long",timeZone:"UTC"}).format(new Date(period + "-01T00:00:00Z"));

const needsUnicode = /[^\x20-\x7e\xa0-\xff–—‘’“”]/u;
const hex = value => value.toString(16).padStart(4,"0");
export function usesUnicode(invoice) {
  if (invoice.issued && invoice.documentVersion!==2) return false;
  const strings=[invoice.number,invoice.order,invoice.subject,invoice.replacesNumber,
    ...Object.values(invoice.sender),...Object.values(invoice.client),
    ...invoice.lines.flatMap(line=>[line.site,...line.notes])];
  return strings.some(value=>typeof value==="string" && needsUnicode.test(value.replaceAll("\n","")));
}
function unicodeFonts(font,glyphs,firstId) {
  const file=Array.from(font.bytes,byte=>byte.toString(16).padStart(2,"0")).join("")+">";
  const entries=[...glyphs.entries()];
  const widths=entries.map(([glyph,{width}])=>`${glyph} [${width}]`).join(" ");
  const cmap=[
    "/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /InvoiceUnicode def", "/CMapType 2 def",
    "1 begincodespacerange", "<0000> <FFFF>", "endcodespacerange"
  ];
  for(let i=0;i<entries.length;i+=100) {
    const group=entries.slice(i,i+100);
    cmap.push(`${group.length} beginbfchar`,...group.map(([glyph,{code}])=>`<${hex(glyph)}> <${hex(code)}>`),"endbfchar");
  }
  cmap.push("endcmap","CMapName currentdict /CMap defineresource pop","end","end");
  const mapping=cmap.join("\n")+"\n";
  return [
    `<< /Type /Font /Subtype /Type0 /BaseFont /DejaVuSans /Encoding /Identity-H /DescendantFonts [${firstId+1} 0 R] /ToUnicode ${firstId+4} 0 R >>`,
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /DejaVuSans /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${firstId+2} 0 R /CIDToGIDMap /Identity /W [${widths}] >>`,
    `<< /Type /FontDescriptor /FontName /DejaVuSans /Flags 32 /FontBBox [-1021 -463 1793 1232] /ItalicAngle 0 /Ascent 928 /Descent -236 /CapHeight 730 /StemV 80 /FontFile2 ${firstId+3} 0 R >>`,
    `<< /Length ${file.length+1} /Length1 ${font.bytes.length} /Filter /ASCIIHexDecode >>\nstream\n${file}\nendstream`,
    `<< /Length ${mapping.length} >>\nstream\n${mapping}endstream`
  ];
}

export function invoicePdf(invoice, font) {
  let content, y;
  const pages = [];
  const current = !invoice.issued || invoice.documentVersion===2;
  const glyphs = new Map();
  function encode(value) {
    if (!current || !font || !needsUnicode.test(String(value))) return null;
    return Array.from(String(value).normalize("NFC"),character=>{
      const code=character.codePointAt(0);
      const [glyph,width]=font.metrics.get(code) ?? font.metrics.get(63);
      glyphs.set(glyph,{width,code:font.metrics.has(code) ? code : 63});
      return hex(glyph);
    }).join("");
  }
  const add = command => content.push(command);
  const text = (x, top, value, size=9, bold=false, shade="0.12 0.14 0.24") => {
    const encoded=encode(value);
    if (encoded!==null) add(`BT /F3 ${size} Tf ${shade} rg ${x} ${842-top} Td <${encoded}> Tj ET`);
    else add(`BT /${bold?"F2":"F1"} ${size} Tf ${shade} rg ${x} ${842-top} Td (${pdfString(value)}) Tj ET`);
  };
  const rule = (top) => add(`0.87 0.88 0.93 RG 0.6 w 40 ${842-top} m 555 ${842-top} l S`);
  const rect = (x, top, width, height, color) => add(`${color} rg ${x} ${842-top-height} ${width} ${height} re f`);
  const block = (lines,x,top,size=9) => lines.forEach((line,i)=>text(x,top+i*13,line,size,i===0));
  const heading = () => {
    rect(40,y,515,25,"0.22 0.16 0.45");
    for(const [x,label] of [[47,"#"],[68,"Description"],[246,"Service dates / notes"],[427,"Qty"],[464,"Rate"],[506,"Amount"]]) text(x,y+16,label,9,true,"1 1 1");
    y += 25;
  };
  const start = first => {
    content=[];
    pages.push(content);
    y=48;
    text(395,55,invoice.creditNote?"CREDIT NOTE":invoice.issued?"INVOICE":"DRAFT INVOICE",19,true,"0.22 0.16 0.45");
    text(395,74,invoice.number,10,true);
    if (!first) { y=102; heading(); return; }
    const from=wrap([invoice.sender.name,invoice.sender.address,invoice.sender.contact].filter(Boolean).join("\n"),54);
    const to=wrap([invoice.client.name,invoice.client.address].filter(Boolean).join("\n"),54);
    text(40,y,"FROM",8,true);
    block(from,40,y+17);
    text(395,101,`Invoice date  ${dateLabel(invoice.date)}`);
    if (!invoice.creditNote) text(395,116,`Due date  ${dateLabel(invoice.due)}`);
    text(395,131,`Work period  ${englishMonth(invoice.period)}`);
    if (current && invoice.supplyFrom) {
      const supply=invoice.supplyTo===invoice.supplyFrom ? dateLabel(invoice.supplyFrom) : `${dateLabel(invoice.supplyFrom)} to ${dateLabel(invoice.supplyTo)}`;
      text(395,146,`Supply  ${supply}`,8);
    }
    y=Math.max(current ? 165 : 150,65+from.length*13+13);
    text(40,y,"BILL TO",8,true);
    block(to,40,y+17);
    y += 19 + to.length*13;
    const references = [
      invoice.order && "Purchase order: " + invoice.order,
      invoice.subject && "Subject: " + invoice.subject,
      current && invoice.replacesNumber && (invoice.creditNote ? "Credit against invoice: " : "Replaces invoice: ") + invoice.replacesNumber
    ].filter(Boolean).flatMap(value=>wrap(value,90));
    if (references.length) {
      references.forEach((line,index)=>text(40,y+index*13,line));
      y+=references.length*13+8;
    }
    heading();
  };
  start(true);
  invoice.lines.forEach((line,index)=>{
    const names=wrap(line.site,33);
    const dates=line.dates.length ? wrap(line.dates.map(dateLabel).join(", "),35) : [];
    const notes=line.notes.flatMap(note=>wrap(note,35));
    const details=[...dates,...notes];
    const max=Math.max(names.length,details.length);
    let cursor=0;
    while(cursor<max) {
      let count=Math.min(max-cursor,Math.floor((743-y-12)/12));
      if (count<1) { start(false); continue; }
      const height=12+count*12;
      if(index%2===0) rect(40,y,515,height,"0.97 0.97 0.99");
      if(cursor===0) {
        text(47,y+15,index+1);
        text(423,y+15,quantity(line.qty));
        text(458,y+15,gbp(line.rate));
        text(504,y+15,gbp(line.amount),9,true);
      }
      for(let row=0;row<count;row++) {
        if(names[cursor+row]) text(68,y+15+row*12,names[cursor+row]);
        if(details[cursor+row]) text(246,y+15+row*12,details[cursor+row]);
      }
      y+=height;
      rule(y);
      cursor+=count;
    }
  });
  const pay = wrap([invoice.sender.payment,invoice.sender.utr && "UTR: " + invoice.sender.utr].filter(Boolean).join("\n"),55).filter(Boolean);
  if(y+70+pay.length*13>786) start(false);
  y+=16;
  rect(363,y,192,37,"0.93 0.92 0.99");
  text(373,y+22,"TOTAL",10,true);
  text(472,y+23,gbp(invoice.total),12,true);
  if(pay.length) {
    text(40,y+13,"PAYMENT DETAILS",8,true);
    block(pay,40,y+29);
  }
  pages.forEach((page,index)=>page.push(`BT /F1 8 Tf 0.37 0.39 0.49 rg 40 38 Td (${pdfString(invoice.number)}  |  ${index+1} / ${pages.length}) Tj ET`));
  const pageIds = pages.map((_,i)=>5+i*2);
  const unicodeId=5+pages.length*2;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map(i=>`${i} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"
  ];
  for (const [i,page] of pages.entries()) {
    const stream=page.join("\n")+"\n";
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R${glyphs.size ? ` /F3 ${unicodeId} 0 R` : ""} >> >> /Contents ${pageIds[i]+1} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  }
  if (glyphs.size) objects.push(...unicodeFonts(font,glyphs,unicodeId));
  let file="%PDF-1.4\n";
  const offsets=[0];
  objects.forEach((object,i)=>{offsets.push(file.length);file+=`${i+1} 0 obj\n${object}\nendobj\n`;});
  const startXref=file.length;
  file+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF\n`;
  return new TextEncoder().encode(file);
}
