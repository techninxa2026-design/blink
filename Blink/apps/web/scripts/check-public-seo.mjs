import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const dist=new URL('../dist/',import.meta.url), read=p=>readFileSync(new URL(p,dist),'utf8');
const origin='https://techninxa.com';
for (const [path,file,title] of [['/','index.html','Blink'],['/about/','about/index.html','About Blink'],['/terms/','terms/index.html','Terms of Service'],['/privacy/','privacy/index.html','Privacy Policy'],['/app/download/','app/download/index.html','Download Blink for Android']]){
 const html=read(file);
 assert.ok(html.includes('rel="canonical" href="'+origin+path+'"'));
 assert.ok(html.includes(title));
 assert.ok(html.includes('href="/favicon.png"'));
 assert.ok(html.includes('<h1>'));
 assert.ok(read('sitemap.xml').includes('<loc>'+origin+path+'</loc>'));
}
assert.ok(read('robots.txt').includes(origin+'/sitemap.xml'));
const png=readFileSync(new URL('favicon.png',dist));
assert.equal(png.readUInt32BE(16),96);assert.equal(png.readUInt32BE(20),96);
assert.ok(read('favicon.svg').includes('data:image/png;base64,'));
console.log('Public SEO routes, canonical URLs, sitemap, robots and favicon verified.');
const logo=readFileSync(new URL('blink-logo.png',dist));
const social=readFileSync(new URL('blink-logo-social.png',dist));
assert.equal(logo.readUInt32BE(16),640);assert.equal(logo.readUInt32BE(20),252);
assert.ok(logo.length<social.length);

const llms=read('llms.txt');
assert.ok(llms.startsWith('# Blink\n'));
assert.ok(llms.includes('https://techninxa.com/about/'));
assert.ok(llms.includes('https://techninxa.com/privacy/'));
assert.ok(!llms.includes('<html'));
console.log('Public llms.txt guide verified.');

const download=read('app/download/index.html');
assert.ok(download.includes('/app/download/blink-android-qr.png'));
assert.ok(download.includes('The official Android release is not available yet.') || download.includes('href="/app/download/blink-android.apk"'));
const qr=readFileSync(new URL('app/download/blink-android-qr.png',dist));
assert.equal(qr.readUInt32BE(16),296);assert.equal(qr.readUInt32BE(20),296);
assert.ok(llms.includes(origin+'/app/download/'));
console.log('Android app download route and QR verified.');
