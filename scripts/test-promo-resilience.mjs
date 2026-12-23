import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';

const script = new Script(await readFile(new URL('../public/assets/promo/homepage.js', import.meta.url), 'utf8'));

// Only requested images emit events. The clock is virtual; no browser or network.
function promo({ deadline, saveData = false, mobile, effectiveType, downlink, reduced = false } = {}) {
  const timers = new Set();
  let now = 10000;
  function tick(ms) {
    const until = now + ms;
    for (;;) {
      const next = [...timers].sort((a, b) => a.at - b.at)[0];
      if (!next || next.at > until) break;
      timers.delete(next);
      now = next.at;
      next.fn();
    }
    now = until;
  }
  const node = props => Object.assign(new EventTarget(), { dataset: {}, setAttribute() {}, focus() {} }, props);
  const images = ['les-privat', 'story-6k', '5k', 'qris', 'guru', 'media-sosial'].map((name, i) => node({
    dataset: { src: '/assets/web/promo-' + name + '.webp', service: i === 0 ? 'les-privat' : undefined },
    hidden: i !== 0, complete: false, naturalWidth: 0,
    hasAttribute(name) { return name in this; },
  }));
  if (deadline !== undefined) {
    images[0].hidden = true;
    images.unshift(node({
      dataset: { src: '/assets/web/promo-diskon-harian.webp', dailyPromo: '' },
      hidden: false, complete: false, naturalWidth: 0,
      hasAttribute(name) { return name in this; },
      remove() { images.shift(); },
    }));
  }
  const link = () => node({ href: '/?service=les-privat#pilih-paket', dataset: { orderService: 'les-privat' } });
  const stage = link();
  stage.querySelectorAll = () => images;
  const cta = link();
  const controls = { stage, cta, prev: node(), next: node(), close: node(), status: node(), toggle: node() };
  const dialog = node({
    open: false, showModal() { this.open = true; }, close() { this.open = false; this.dispatchEvent(new Event('close')); },
    querySelector: selector => controls[selector.replace('.pl-promo-', '')],
  });
  const document = node({
    getElementById: id => id === 'pl-homepage-promo' ? dialog :
      id === 'pl-promo-early' ? { dataset: { dailyUntil: deadline } } : null,
    querySelector: () => dialog.open ? dialog : null,
  });
  const window = node();
  if (mobile !== undefined) window.matchMedia = query => ({
    matches: query === '(max-width: 767px)' ? mobile : query === '(prefers-reduced-motion: reduce)' && reduced,
  });
  const storage = { getItem() {}, setItem() {} };
  script.runInNewContext({
    window, document, navigator: { connection: { saveData, effectiveType, downlink } }, location: { hash: '' }, sessionStorage: storage, localStorage: storage,
    Event, Date: { now: () => now },
    setTimeout(fn, ms) { const timer = { fn, at: now + ms }; timers.add(timer); return timer; },
    clearTimeout: timer => timers.delete(timer),
  });
  let fallbacks = 0;
  window.poslokerShowHomepagePromo(() => { fallbacks++; });
  return {
    dialog, tick, images, document,
    get fallbacks() { return fallbacks; },
    requested: () => images.flatMap((img, i) => img.src ? [i + 1] : []),
    swipe(dx) {
      for (const [type, clientX] of [['pointerdown', 0], ['pointerup', dx]]) {
        stage.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX, clientY: 0 }));
      }
    },
    click: name => controls[name].dispatchEvent(new Event('click')),
    settle(number, success = true) {
      const img = images[number - 1];
      assert.ok(img.src, 'Poster ' + number + ' was not requested');
      img.complete = true;
      img.naturalWidth = success ? 896 : 0;
      img.dispatchEvent(new Event(success ? 'load' : 'error'));
    },
    visible(number) {
      assert.ok(dialog.open);
      assert.deepEqual(images.flatMap((img, i) => img.hidden ? [] : [i + 1]), [number]);
      assert.ok(images[number - 1].naturalWidth > 0);
      assert.equal(controls.status.textContent, number + ' / ' + images.length);
      const daily = images.length === 7 && number === 1;
      const tutoring = number === (images.length === 7 ? 2 : 1);
      for (const link of [stage, cta]) {
        assert.equal(link.dataset.orderService, daily ? undefined : tutoring ? 'les-privat' : 'loker');
        assert.equal(link.href, daily ? '/?pilih-layanan#pilih-paket' : tutoring ? '/?service=les-privat#pilih-paket' : '/#pilih-paket');
      }
    },
  };
}

const p = promo();
p.settle(1);
p.tick(999);
assert.equal(p.images.filter(img => img.src).length, 1);
p.tick(1);
assert.equal(p.images.filter(img => img.src).length, 3);
p.settle(2);
p.settle(3);
p.tick(2999);
p.visible(1);
p.tick(1);
p.visible(2);
for (let n = 4; n <= 6; n++) {
  p.tick(1000);
  p.settle(n, n !== 6);
  p.tick(3000);
}
p.tick(4000);
p.visible(1);
p.click('prev');
p.visible(5);
p.click('next');
p.visible(1);

// A pending poster is skipped, but can return once loaded without resetting the timer.
const late = promo();
late.settle(1);
late.tick(1000);
late.settle(3);
late.tick(3000);
late.visible(3);
late.tick(3000);
late.settle(2);
late.tick(1000);
late.visible(1);
late.tick(4000);
late.visible(2);

for (const slow of [false, true]) {
  const fallback = promo();
  if (slow) fallback.tick(5000);
  else fallback.settle(1, false);
  assert.equal(fallback.dialog.open, false);
  fallback.settle(2);
  fallback.visible(2);
  if (slow) {
    fallback.settle(1);
    fallback.visible(2); // Late load must not steal the active poster or CTA.
    fallback.tick(4000);
    fallback.visible(1);
  }
}

const broken = promo();
for (let n = 1; n <= 6; n++) broken.settle(n, false);
broken.tick(30000);
assert.equal(broken.dialog.open, false);

const daily = promo({ deadline: 40000 });
daily.settle(1);
daily.visible(1);
daily.tick(1000);
daily.settle(2);
daily.settle(3);
daily.tick(2999);
daily.visible(1);
daily.tick(1);
daily.visible(2);
daily.tick(1000);
daily.settle(4);
daily.tick(3000);
daily.visible(3);
for (let n = 5; n <= 7; n++) {
  daily.tick(1000);
  daily.settle(n);
  daily.tick(3000);
}
daily.tick(8000);
daily.visible(1);
daily.click('toggle'); // A paused poster must still expire.
let expired = false;
daily.document.addEventListener('posloker:promo-ended', () => { expired = true; });
daily.tick(2000);
assert.ok(expired);
assert.equal(daily.images.length, 6);
daily.visible(1);

const ended = promo({ deadline: 9999 });
assert.equal(ended.images.length, 6);
ended.settle(1);
ended.visible(1);
const savesData = promo({ deadline: 11000, saveData: true });
savesData.settle(1);
savesData.tick(1000);
assert.equal(savesData.dialog.open, false);
assert.ok(savesData.images.every(img => !img.src));
const dismissed = promo({ deadline: 11000 });
dismissed.settle(1);
dismissed.click('close');
dismissed.tick(1000);
assert.ok(dismissed.images.every(img => !img.src));
const unfinished = promo({ deadline: 11000 });
unfinished.tick(1000);
unfinished.settle(1);
unfinished.visible(1);
const second = promo({ deadline: 15000 });
second.settle(1);
second.tick(1000);
second.settle(2);
second.tick(3000);
second.visible(2);
second.tick(1000);
second.visible(1);

for (const options of [{ mobile: true }, { downlink: 2 }, { downlink: 0.512 },
  { effectiveType: 'slow-2g' }, { effectiveType: '2g' }, { effectiveType: '3g' }]) {
  const small = promo({ ...options, deadline: 60000 });
  assert.equal(small.images[0].src, '/assets/web/promo-diskon-harian-640.webp');
  small.settle(1);
  small.tick(999);
  assert.deepEqual(small.requested(), [1]);
  small.tick(1);
  assert.deepEqual(small.requested(), [1, 2]);
  assert.equal(small.images[1].src, '/assets/web/promo-les-privat-640.webp');
  small.settle(2);
  small.tick(2999);
  small.visible(1);
  small.tick(1);
  small.visible(2);
  small.tick(4300);
  small.visible(2); // Still waiting: keep the active CTA, do not race all images.
  assert.deepEqual(small.requested(), [1, 2, 3]);
  assert.equal(small.images[2].src, '/assets/web/promo-story-6k-640.webp');
  small.settle(3);
  small.visible(3); // Already due, no extra four-second delay.
  small.tick(1000);
  assert.equal(small.images[3].src, '/assets/web/promo-5k.webp');
  small.settle(4, false);
  assert.deepEqual(small.requested(), [1, 2, 3, 4, 5]);
  small.settle(5);
  small.tick(3000);
  small.visible(5);
}

const manual = promo({ saveData: true });
manual.settle(1);
manual.tick(10000);
assert.deepEqual(manual.requested(), [1]);
manual.swipe(80);
assert.deepEqual(manual.requested(), [1, 6]);
manual.click('next');
manual.settle(6); // A superseded request must not reverse the user's choice.
manual.visible(1);
manual.settle(2);
manual.visible(2);
manual.click('next');
manual.settle(3, false);
assert.deepEqual(manual.requested(), [1, 2, 3, 4, 6]);
manual.settle(4);
manual.visible(4);
manual.tick(6000);
manual.visible(4);

const pause = promo({ mobile: true, reduced: true });
pause.settle(1);
pause.tick(6000);
pause.click('toggle');
assert.deepEqual(pause.requested(), [1]);
pause.tick(4000);
assert.deepEqual(pause.requested(), [1, 2]);
pause.click('toggle');
pause.settle(2);
pause.tick(6000);
pause.visible(1);

const stalled = promo({ mobile: true });
stalled.tick(5000);
assert.deepEqual(stalled.requested(), [1, 2]);
stalled.settle(1, false);
assert.deepEqual(stalled.requested(), [1, 2]);
stalled.settle(2);
stalled.tick(9000);
assert.deepEqual(stalled.requested(), [1, 2, 3, 4]);
stalled.settle(3); // Timed out: wait for the fallback already selected.
stalled.visible(2);
stalled.settle(4);
stalled.visible(4);
stalled.tick(4000);
stalled.click('close');
stalled.tick(10000);
assert.deepEqual(stalled.requested(), [1, 2, 3, 4, 5]);

const unavailable = promo({ mobile: true });
unavailable.tick(5000);
for (let n = 2; n <= 6; n++) unavailable.settle(n, false);
assert.equal(unavailable.fallbacks, 0);
unavailable.settle(1, false);
assert.equal(unavailable.fallbacks, 1);

const fast = promo({ mobile: false, downlink: 0, effectiveType: '4g' });
assert.match(fast.images[0].srcset, /896w/);
fast.settle(1);
fast.tick(1000);
assert.deepEqual(fast.requested(), [1, 2, 3]);
console.log('Promo checks passed: mobile, slow networks, pause, swipe, timed fallback, expiry, four-second rotation and CTA routing.');
