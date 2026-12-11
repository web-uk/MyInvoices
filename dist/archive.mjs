const encoder=new TextEncoder();
const crcTable=Array.from({length:256},(_,index)=>{
  let crc=index;
  for(let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1) ? 0xedb88320 : 0);
  return crc;
});
const checksum=bytes=>{
  let crc=0xffffffff;
  for(const byte of bytes) crc=(crc>>>8)^crcTable[(crc^byte)&255];
  return (crc^0xffffffff)>>>0;
};
export async function zip(files) {
  const local=[], directory=[];
  let offset=0, directorySize=0;
  for(const [name,source] of files) {
    const path=encoder.encode(name);
    const bytes=typeof source==="string" ? encoder.encode(source) : new Uint8Array(await source.arrayBuffer());
    const crc=checksum(bytes);
    const record=new DataView(new ArrayBuffer(30));
    record.setUint32(0,0x04034b50,true);
    record.setUint16(4,20,true);
    record.setUint16(6,0x800,true);
    record.setUint16(12,33,true);
    record.setUint32(14,crc,true);
    record.setUint32(18,bytes.length,true);
    record.setUint32(22,bytes.length,true);
    record.setUint16(26,path.length,true);
    const central=new DataView(new ArrayBuffer(46));
    central.setUint32(0,0x02014b50,true);
    central.setUint16(4,20,true);
    new Uint8Array(central.buffer).set(new Uint8Array(record.buffer).slice(4,28),6);
    central.setUint32(42,offset,true);
    local.push(record.buffer,path,bytes);
    directory.push(central.buffer,path);
    offset+=30+path.length+bytes.length;
    directorySize+=46+path.length;
  }
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,files.length,true);
  end.setUint16(10,files.length,true);
  end.setUint32(12,directorySize,true);
  end.setUint32(16,offset,true);
  return new Blob([...local,...directory,end.buffer],{type:"application/zip"});
}
