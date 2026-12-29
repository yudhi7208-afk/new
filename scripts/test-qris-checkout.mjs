import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { withStoryPackages } from '../src/story-packages.mjs';

const html = await readFile(new URL('../public/pembayaran/index.html', import.meta.url), 'utf8');
const script = await readFile(new URL('../public/checkout/checkout.js', import.meta.url), 'utf8');
const qrPath = '/checkout/qris-nusa-digital-20261124.jpg';
const quote = { id: 'quote_'+'a'.repeat(32), city: 'Medan', packageId: 'komplit', packageName: 'Paket Komplit', baseAmount: 35000, uniqueCode: 7, amount: 35007, expiresAt: Date.now() + 90000 };
const wait = () => new Promise(resolve => setImmediate(resolve));

async function load({ preview = false, baseAmount = 35000, discountPercent = 0, canSubmit = true, expire = false, selected = true, storage = new Map(), requests = [], packageId = 'komplit', query = '', wrongQuote = null, receipt = null } = {}) {
  const catalog = withStoryPackages({cities:[{name:'Medan',pricingKey:'medan'}],pricing:{medan:[
    {id:'komplit',name:'Paket Komplit',price:baseAmount},
    {id:'komplit-plus',name:'Komplit PLUS',price:50000},
    {id:'ig-story',name:'Paket IG + Story',price:17500},
  ]}});
  const item = catalog.pricing.medan.find(option => option.id === packageId);
  const els = new Map([...html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g)].map(([tag, id]) => {
    const attrs = new Map(), handlers = {};
    return [id, {
      hidden: /\shidden\b/.test(tag), classList: { add(){}, remove(){}, toggle(){} }, dataset: {}, handlers,
      addEventListener(type, callback) { handlers[type] = callback; }, focus(){}, scrollIntoView(){}, replaceChildren(){}, showModal(){ this.open = true; }, close(){ this.open = false; },
      setAttribute(name, value) { attrs.set(name,value); }, removeAttribute(name) { attrs.delete(name); }, hasAttribute(name) { return attrs.has(name); },
      get src(){ return attrs.get('src'); }, set src(value){attrs.set('src',value);},
      get href(){ return attrs.get('href'); }, set href(value){attrs.set('href',value);}
    }];
  }));
  const $ = id => { assert.ok(els.has(id), 'Missing checkout element: '+id); return els.get(id); };
  $('qrisImage').dataset.src = qrPath;
  $('orderForm').reset = () => {};
  const written = [], navigations = [], downloads = [];
  const body = { classList: { toggle(){} }, append(){} };
  const blobs = new Map();
  class TestURL extends URL {
    static createObjectURL(blob) { blobs.set('blob:test', blob); return 'blob:test'; }
  }
  function createElement(tag) {
    assert.equal(tag, 'a');
    return { click() { downloads.push({ file:blobs.get(this.href), name:this.download, target:this.target }); }, remove(){} };
  }
  let tick, time = Date.now();
  class TestDate extends Date { static now() { return time; } }
  runInNewContext(script,{
    URL:TestURL, document: { getElementById:$, createElement, body, activeElement:body, documentElement:{classList:{add(){},remove(){}}} },
    navigator: { clipboard: { async writeText(value){written.push(value);} } },
    location: { search:receipt ? '?order='+receipt.id+query : selected?'?city=Medan&package='+packageId+query:'', hash:receipt ? '#key='+'f'.repeat(64) : '', assign(url){ navigations.push(url); } },
    history: { replaceState(){} }, matchMedia: () => ({ matches:false }),
    crypto, Intl, URLSearchParams, AbortController, Date:TestDate, clearTimeout(){}, clearInterval(){}, setTimeout(){}, setInterval(callback){tick=callback;}, addEventListener(){},
    sessionStorage: { getItem:k => storage.get(k), setItem:(k,v) => storage.set(k,v), removeItem:k => storage.delete(k) },
    async fetch(path, options) {
      if (receipt) {
        assert.equal(path, '/api/checkout/receipt');
        if (options.headers.Accept === 'application/pdf') return new Response('%PDF-test', { headers:{ 'Content-Type':'application/pdf' } });
        return Response.json({ order:receipt });
      }
      if (path === '/api/checkout/session') return Response.json({ preview, canSubmit, csrfToken:'a'.repeat(64), catalog, payment:{tutoringSurcharge:2500,limits:{proofMaxBytes:10,materialsMaxBytes:10,materialsMaxFiles:10,videoMaxBytes:10}} });
      assert.equal(path,'/api/checkout/quote');
      const input = JSON.parse(options.body);
      requests.push(input);
      const tutoring = input.service === 'les-privat';
      const count = input.quantity ?? 1, subtotal = count * (item.price + (tutoring ? 2500 : 0));
      const uniqueCode = subtotal ? quote.uniqueCode : 0;
      const packageName = (tutoring ? 'Promosi Les Privat · ' : '') + (count === 1 ? item.name : item.name + ' · ' + count + '×');
      const discountAmount = Math.round(subtotal * discountPercent / 100);
      return Response.json({ preview, quote:{ ...quote,packageId,packageName,originalAmount:subtotal,discountPercent,discountAmount,baseAmount:subtotal-discountAmount,uniqueCode,amount:subtotal-discountAmount+uniqueCode,expiresAt:expire?Date.now()-10000:quote.expiresAt,...wrongQuote } });
    },
  });
  await wait();
  assert.equal($('pageError').hidden,true,$('pageError').textContent);
  assert.equal($('quoteError').hidden,!wrongQuote,$('quoteError').textContent);
  return { $, written, navigations, downloads, expireQuote() { time=quote.expiresAt+1; tick(); } };
}

const storage = new Map(), requests = [];
const paid = await load({ storage, requests });
assert.equal(paid.$('dailySaving').hidden, true);
assert.equal(paid.$('summaryDiscountRow').hidden, true);
for (const [packageId, query, price, rate] of [['ig-story','',17500,5], ['story-7x','',40000,2], ['komplit-plus','&service=les-privat&quantity=3',157500,3]]) {
  const sale = await load({packageId, query, discountPercent:rate});
  const amount = price - Math.round(price * rate / 100) + 7;
  for (const id of ['summaryAmount','qrisAmount','paymentReminderAmount']) {
    assert.equal(Number(sale.$(id).textContent.replace(/\D/g,'')), amount);
  }
  assert.equal(sale.$('summaryDiscountRow').hidden,false);
  assert.equal(sale.$('summaryDiscountLabel').textContent, 'Diskon '+rate+'%');
  assert.match(sale.$('paymentReminderSaving').textContent, /Hemat/);
  assert.equal(sale.$('dailySaving').hidden,false);
  await sale.$('copyQrisAmountButton').handlers.click();
  assert.equal(sale.written.at(-1), String(amount));
  sale.expireQuote();
  assert.equal(sale.$('dailySaving').hidden,true);
  assert.equal(sale.$('paymentReminderSaving').hidden,true);
}
for (const wrongQuote of [{discountAmount:0}, {discountPercent:6}, {originalAmount:1}, {baseAmount:35000,amount:35007}]) {
  const invalid = await load({discountPercent:3,wrongQuote});
  assert.equal(invalid.$('qrisCard').hidden,true);
}
assert.equal(paid.$('storySchedule').hidden, true);
const story = await load({ packageId: 'story-7x', baseAmount: 40000 });
assert.equal(story.$('storySchedule').hidden, false);
assert.equal(story.$('quantityBreakdown').hidden, true);
assert.equal(story.$('paymentReminderPackage').hidden, true);
assert.match(story.$('storySchedule').textContent, /1 Story per hari selama 7 hari.*24 jam/);
assert.match(story.$('qrisAmount').textContent, /40\.007/);
assert.equal(paid.$('promoEmailField').hidden, false);
assert.match(html, /id="promoEmail" type="checkbox" value="2" autocomplete="off"><span>Setuju untuk mendapatkan informasi paket promo setiap bulannya\.<\/span>/);
assert.equal((await load({preview:true})).$('promoEmailField').hidden, true);
await load({ storage, requests });
assert.equal(requests[0].resumeId, undefined);
assert.equal(requests[1].resumeId, quote.id);
assert.equal(storage.size, 1);
assert.ok(storage.has('pl-quote:false:Medan:komplit'));
assert.equal(paid.$('quantityBreakdown').hidden, true);
assert.equal(paid.$('paymentReminderPackage').hidden, true);
await load({ storage, requests, query:'&quantity=1' });
assert.equal(requests.at(-1).resumeId, quote.id);
assert.ok(!Object.hasOwn(requests.at(-1), 'quantity'));
for (const count of [2,3]) {
  const options = { storage, requests, query:'&quantity='+count };
  const multi = await load(options);
  assert.deepEqual(requests.at(-1), { city:'Medan', packageId:'komplit', quantity:count });
  assert.equal(multi.$('summaryPackage').textContent, 'Paket Komplit · '+count+'×');
  const schedule = '1× posting per hari selama ' + count + ' hari.';
  assert.equal(multi.$('paymentReminderPackage').textContent, 'Medan · Paket Komplit · '+count+'× — '+schedule);
  assert.ok(multi.$('quantityBreakdown').textContent.startsWith(schedule));
  assert.equal(multi.$('quantityBreakdown').hidden, false);
  assert.match(multi.$('quantityBreakdown').textContent, count === 2 ? /2 × Rp\s?35\.000 = Rp\s?70\.000/ : /3 × Rp\s?35\.000 = Rp\s?105\.000/);
  assert.equal(multi.$('summaryCode').textContent, '07');
  assert.equal(multi.$('summaryAmount').textContent, multi.$('qrisAmount').textContent);
  await multi.$('copyQrisAmountButton').handlers.click();
  assert.deepEqual(multi.written, [String(35000 * count + 7)]);
  await load(options);
  assert.equal(requests.at(-1).resumeId, quote.id);
}
assert.equal(storage.size, 3);

// Reuse the exact same form and upload policies, but never a job quote, for tutoring.
const tutoringQuery = '&service=les-privat';
const tutoringOrder = await load({ storage, requests, query:tutoringQuery });
assert.deepEqual(requests.at(-1), { city:'Medan', packageId:'komplit', service:'les-privat' });
assert.equal(tutoringOrder.$('summaryPackage').textContent, 'Promosi Les Privat · Paket Komplit');
assert.equal(tutoringOrder.$('paymentReminderPackage').textContent, 'Medan · Promosi Les Privat · Paket Komplit');
assert.match(tutoringOrder.$('qrisAmount').textContent, /37\.507/);
assert.equal(tutoringOrder.$('choosePackage').href, '/?kota=Medan&service=les-privat#pilih-paket');
tutoringOrder.$('acknowledgePaymentButton').handlers.click();
tutoringOrder.$('continueButton').handlers.click();
assert.equal(tutoringOrder.$('confirmationStep').hidden, false);
assert.equal(tutoringOrder.$('confirmationTitle').textContent, 'Posting Khusus Promosi Jasa Les Privat');
assert.match(tutoringOrder.$('materialsChoice').textContent, /poster les privat/i);
assert.match(tutoringOrder.$('adText').placeholder, /les privat/i);
assert.match(tutoringOrder.$('caption').placeholder, /les privat/i);
assert.equal(tutoringOrder.$('proofInput').required, true);
assert.equal(tutoringOrder.$('videoSection').hidden, true);
await load({ storage, requests, query:tutoringQuery });
assert.equal(requests.at(-1).resumeId, quote.id);
await load({ storage, requests, query:'&service=loker' });
assert.deepEqual(requests.at(-1), { city:'Medan', packageId:'komplit', resumeId:quote.id });
const tutoringMulti = await load({ storage, requests, query:tutoringQuery+'&quantity=2' });
assert.deepEqual(requests.at(-1), { city:'Medan', packageId:'komplit', service:'les-privat', quantity:2 });
assert.match(tutoringMulti.$('quantityBreakdown').textContent, /2 × Rp\s?37\.500 = Rp\s?75\.000/);
assert.match(tutoringMulti.$('qrisAmount').textContent, /75\.007/);
const tutoringStory = await load({ packageId:'story-7x', query:tutoringQuery });
assert.match(tutoringStory.$('qrisAmount').textContent, /42\.507/);
const tutoringPlus = await load({ packageId:'komplit-plus', query:tutoringQuery+'&quantity=3' });
assert.match(tutoringPlus.$('qrisAmount').textContent, /157\.507/);
assert.equal(tutoringPlus.$('videoInput').disabled, false);
for (const query of ['&service=', '&service=other', tutoringQuery+'&service=loker', tutoringQuery+tutoringQuery]) {
  const forbiddenRequests = [];
  const invalid = await load({ query, requests:forbiddenRequests });
  assert.equal(invalid.$('qrisCard').hidden, true);
  assert.equal(forbiddenRequests.length, 0);
}
for (const wrongQuote of [{ packageName:'Paket Komplit' }, { baseAmount:35000, amount:35007 }]) {
  const mismatch = await load({ query:tutoringQuery, wrongQuote });
  assert.equal(mismatch.$('qrisCard').hidden, true);
  assert.equal(mismatch.$('continueButton').disabled, true);
}
const reopened = await load({ receipt:{ id:'cf_'+'a'.repeat(32), orderNumber:'CF-TEST', packageName:'Promosi Les Privat · Paket Komplit', isTest:false }, query:'&service=loker' });
assert.equal(reopened.$('serviceLabel').textContent, 'PROMOSI LES PRIVAT');
await Promise.all([reopened.$('invoiceButton').handlers.click(), reopened.$('invoiceButton').handlers.click()]);
assert.equal(reopened.downloads.length, 1);
assert.equal(reopened.downloads[0].name, 'Invoice-PosLoker-CF-TEST.pdf');
assert.equal(reopened.downloads[0].target, '_self');
assert.equal(reopened.downloads[0].file.type, 'application/octet-stream');
assert.equal(await reopened.downloads[0].file.text(), '%PDF-test');
assert.deepEqual(reopened.navigations, []);
reopened.$('newOrderButton').handlers.click();
assert.deepEqual(reopened.navigations, ['/?service=les-privat#pilih-paket']);

const plus = await load({ packageId:'komplit-plus', query:'&quantity=3' });
assert.match(plus.$('qrisAmount').textContent, /150\.007/);
plus.$('acknowledgePaymentButton').handlers.click();
plus.$('continueButton').handlers.click();
assert.equal(plus.$('videoSection').hidden, false);
assert.equal(plus.$('videoInput').disabled, false);
const combo = await load({ packageId:'ig-story', query:'&quantity=2' });
assert.match(combo.$('qrisAmount').textContent, /35\.007/);
assert.equal(combo.$('videoSection').hidden, true);
for (const [packageId, value] of [['story-3x','2'], ...['','0','-1','4','1.5','2.0','02','2&quantity=2'].map(value => ['komplit',value])]) {
  const forbiddenRequests = [];
  const invalid = await load({packageId, query:'&quantity='+value, requests:forbiddenRequests});
  assert.equal(invalid.$('orderSelectionNotice').hidden, false);
  assert.equal(invalid.$('qrisCard').hidden, true);
  assert.equal(forbiddenRequests.length, 0);
}
for (const wrongQuote of [{packageName:'Paket Komplit'}, {baseAmount:35000,amount:35007}, {amount:70014}]) {
  const mismatch = await load({query:'&quantity=2', wrongQuote});
  assert.equal(mismatch.$('qrisCard').hidden, true);
  assert.equal(mismatch.$('continueButton').disabled, true);
}
assert.equal(paid.$('qrisCard').hidden,false);
assert.equal(paid.$('qrisImage').src,qrPath);
assert.equal(paid.$('downloadQris').href,qrPath);
assert.match(paid.$('qrisAmount').textContent,/35\.007/);
assert.equal(paid.$('paymentDialog').open,true);
await paid.$('copyQrisAmountButton').handlers.click();
assert.deepEqual(paid.written,['35007']);
paid.$('acknowledgePaymentButton').handlers.click();
paid.$('continueButton').handlers.click();
assert.equal(paid.$('qrisCard').hidden,true);
assert.equal(paid.$('downloadQris').href,undefined);
assert.equal(paid.$('proofInput').required,true);

const elapsed = await load();
elapsed.expireQuote();
assert.equal(elapsed.$('qrisCard').hidden,true);
assert.equal(elapsed.$('downloadQris').href,undefined);
assert.equal(elapsed.$('paymentDialog').open,false);
await elapsed.$('copyAmountButton').handlers.click();
assert.deepEqual(elapsed.written,[]);

for (const options of [{preview:true},{expire:true},{baseAmount:0},{selected:false},{canSubmit:false}]) {
  const { $, written } = await load(options);
  assert.equal($('qrisCard').hidden,true);
  assert.equal($('downloadQris').href,undefined);
  assert.equal($('qrisImage').src,undefined);
  await $('copyQrisAmountButton').handlers.click();
  assert.deepEqual(written,[]);
  assert.notEqual($('paymentDialog').open,true);
  if (options.baseAmount === 0) assert.equal($('proofInput').required,false);
}
console.log('QRIS checkout UI checks passed: job and tutoring orders, quantity validation, resume isolation, PLUS, Story, exact totals, proof required, and no QR for invalid/unpaid quote states.');
