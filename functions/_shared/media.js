// UUIDv8 identifies R2 paths. Earlier uploads used crypto.randomUUID (version 4).
const pattern=/^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/)?[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[a-f0-9]{4}-[a-f0-9]{12}\.(?:jpg|png|webp|gif|mp3)$/;
export const isMedia=asset=>typeof asset==='string' && pattern.test(asset);
export const keyFor=asset=>'media/'+asset.split('/').at(-1);
export const mime={jpg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',mp3:'audio/mpeg'};
export function newAsset(kind,owner,ext) {
  const id=crypto.randomUUID();
  return (kind==='photo'?owner+'/':'')+id.slice(0,14)+'8'+id.slice(15)+'.'+ext;
}
export async function validFile(request,ext,size) {
  const reader=request.clone().body.getReader();
  const data=new Uint8Array(Math.min(size,4106));
  let offset=0, start=0, end=data.length;
  try {
    while(offset<end) {
      const {value,done}=await reader.read();
      if(done) break;
      if (offset<10) data.set(value.subarray(0,Math.min(10-offset,data.length-offset)),offset);
      if (ext==='mp3' && offset<10 && offset+value.length>=10 && data[0]===73 && data[1]===68 && data[2]===51) {
        if (data.slice(6,10).some(n=>n>127)) return false;
        start=10+data.slice(6,10).reduce((n,b)=>128*n+b,0)+(data[3]===4 && (data[5]&16)?10:0);
        if(start+4>size) return false;
        end=Math.min(size,start+data.length);
      }
      const from=Math.max(start,offset),to=Math.min(end,offset+value.length);
      if(to>from) data.set(value.subarray(from-offset,to-offset),from-start);
      offset+=value.length;
    }
  } finally { void reader.cancel().catch(()=>{}); }
  const ascii=(i,n)=>String.fromCharCode(...data.subarray(i,i+n));
  if(ext==='jpg') return data[0]===255 && data[1]===216 && data[2]===255;
  if(ext==='png') return [137,80,78,71,13,10,26,10].every((byte,i)=>data[i]===byte);
  if(ext==='webp') return ascii(0,4)==='RIFF' && ascii(8,4)==='WEBP' && ['VP8 ','VP8L','VP8X'].includes(ascii(12,4));
  if(ext==='gif') return ['GIF87a','GIF89a'].includes(ascii(0,6)) && (data[6]||data[7]) && (data[8]||data[9]);
  for(let i=0;i+3<Math.min(offset-start,data.length);i++){
    const rate=data[i+2]>>4;
    if(data[i]===255 && (data[i+1]&224)===224 && ((data[i+1]>>3)&3)!==1 &&
      ((data[i+1]>>1)&3)===1 && rate>0 && rate<15 && ((data[i+2]>>2)&3)!==3) return true;
  }
  return false;
}
