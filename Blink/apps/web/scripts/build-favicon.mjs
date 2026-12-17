// Derive icons directly from the existing transparent Blink wordmark; no external package.
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
const input = readFileSync(new URL('../public/blink-logo.png', import.meta.url));
const out = new URL('../dist/', import.meta.url);
const signature = Buffer.from([137,80,78,71,13,10,26,10]);
if (!input.subarray(0,8).equals(signature)) throw Error('Invalid Blink PNG');
const w=input.readUInt32BE(16), h=input.readUInt32BE(20);
if (w!==1600 || h!==631 || input[24]!==8 || input[25]!==6 || input[28]!==0) throw Error('Blink logo changed; review icon crop');
const chunks=[];
for(let p=8;p+12<=input.length;){
  const len=input.readUInt32BE(p), type=input.toString('ascii',p+4,p+8);
  if(p+12+len>input.length) throw Error('Truncated PNG');
  if(type==='IDAT') chunks.push(input.subarray(p+8,p+8+len));
  p+=12+len;
  if(type==='IEND') break;
}
const stride=w*4, raw=inflateSync(Buffer.concat(chunks));
if(raw.length!==(stride+1)*h) throw Error('Unexpected logo scanline size');
const pixels=Buffer.alloc(stride*h);
function paeth(a,b,c){const p=a+b-c, x=Math.abs(p-a), y=Math.abs(p-b), z=Math.abs(p-c);return x<=y&&x<=z?a:y<=z?b:c;}
for(let y=0;y<h;y++){
 const filter=raw[y*(stride+1)];
 if(filter>4) throw Error('Unsupported PNG filter');
 for(let x=0;x<stride;x++){
  const i=y*stride+x, a=x>=4?pixels[i-4]:0, b=y?pixels[i-stride]:0, c=y&&x>=4?pixels[i-stride-4]:0;
  const d=[0,a,b,Math.floor((a+b)/2),paeth(a,b,c)][filter];
  pixels[i]=(raw[y*(stride+1)+1+x]+d)&255;
 }
}
function crc32(buf){let c=0xffffffff;for(const b of buf){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function chunk(type,data){const payload=Buffer.concat([Buffer.from(type,'ascii'),data]), n=Buffer.alloc(4), crc=Buffer.alloc(4);n.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(payload));return Buffer.concat([n,payload,crc]);}
function resizeRegion(width,height,left,top,sourceWidth,sourceHeight){
 const scan=Buffer.alloc((width*4+1)*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const x0=left+Math.floor(x*sourceWidth/width), x1=left+Math.floor((x+1)*sourceWidth/width);
  const y0=top+Math.floor(y*sourceHeight/height), y1=top+Math.floor((y+1)*sourceHeight/height);
  let r=0,g=0,b=0,a=0,n=0;
  for(let sy=y0;sy<y1;sy++)for(let sx=x0;sx<x1;sx++){
   const j=(sy*w+sx)*4, alpha=pixels[j+3];
   r+=pixels[j]*alpha;g+=pixels[j+1]*alpha;b+=pixels[j+2]*alpha;a+=alpha;n++;
  }
  const i=y*(width*4+1)+1+x*4;
  scan[i]=a?Math.round(r/a):0;scan[i+1]=a?Math.round(g/a):0;scan[i+2]=a?Math.round(b/a):0;scan[i+3]=Math.round(a/n);
 }
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=6;
 return Buffer.concat([signature,chunk('IHDR',ihdr),chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
// Preserve the exact original artwork for social previews; use a smaller transparent
// wordmark for the site header (displayed at roughly 100–150 CSS pixels).
const icon=size=>resizeRegion(size,size,92,53,470,470);
const png=icon(96), apple=icon(180);
const wordmark=resizeRegion(640,252,0,0,w,h);
if(wordmark.length>=input.length) throw Error('Optimized wordmark must be smaller than original');
writeFileSync(fileURLToPath(new URL('blink-logo-social.png',out)),input);
writeFileSync(fileURLToPath(new URL('blink-logo.png',out)),wordmark);
console.log(`Blink wordmark: ${input.length} -> ${wordmark.length} bytes`);
writeFileSync(fileURLToPath(new URL('favicon.png',out)),png);
writeFileSync(fileURLToPath(new URL('apple-touch-icon.png',out)),apple);
writeFileSync(fileURLToPath(new URL('favicon.svg',out)), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><image width="96" height="96" href="data:image/png;base64,'+png.toString('base64')+'"/></svg>');
const ico=Buffer.alloc(22);ico.writeUInt16LE(1,2);ico.writeUInt16LE(1,4);ico[6]=96;ico[7]=96;ico.writeUInt16LE(1,10);ico.writeUInt16LE(32,12);ico.writeUInt32LE(png.length,14);ico.writeUInt32LE(22,18);
writeFileSync(fileURLToPath(new URL('favicon.ico',out)),Buffer.concat([ico,png]));
console.log('Generated Blink favicon and Apple touch icon from original logo.');
