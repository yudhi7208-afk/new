import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';

const script = new Script(await readFile(new URL('../public/assets/promo/homepage.js', import.meta.url), 'utf8'));

// Only requested images emit events. The clock is virtual; no browser or network.
function promo() {
  const timers = new Set();
  let now = 0;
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
  const images = Array.from({ length: 6 }, (_, i) => node({
    dataset: { src: '/poster-' + i, service: i === 0 ? 'les-privat' : undefined },
    hidden: i !== 0, complete: false, naturalWidth: 0,
    hasAttribute(name) { return name in this; },
  }));
  const link = () => node({ href: '/?service=les-privat#pilih-paket', dataset: { orderService: 'les-privat' } });
  const stage = link();
  stage.querySelectorAll = () => images;
  const cta = link();
  const controls = { stage, cta, prev: node(), next: node(), close: node(), status: node(), toggle: node() };
  const dialog = node({
    open: false, showModal() { this.open = true; },
    querySelector: selector => controls[selector.replace('.pl-promo-', '')],
  });
  const document = node({
    getElementById: id => id === 'pl-homepage-promo' ? dialog : null,
    querySelector: () => dialog.open ? dialog : null,
  });
  const window = {};
  const storage = { getItem() {}, setItem() {} };
  script.runInNewContext({
    window, document, navigator: {}, location: { hash: '' }, sessionStorage: storage, localStorage: storage,
    setTimeout(fn, ms) { const timer = { fn, at: now + ms }; timers.add(timer); return timer; },
    clearTimeout: timer => timers.delete(timer),
  });
  window.poslokerShowHomepagePromo(() => {});
  return {
    dialog, tick,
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
      for (const link of [stage, cta]) {
        assert.equal(link.dataset.orderService, number === 1 ? 'les-privat' : 'loker');
        assert.equal(link.href, number === 1 ? '/?service=les-privat#pilih-paket' : '/#pilih-paket');
      }
    },
  };
}

const p = promo();
for (let n = 1; n <= 6; n++) p.settle(n, n !== 6);
p.tick(3999);
p.visible(1);
p.tick(1);
p.visible(2);
p.tick(4 * 4000);
p.visible(1);
p.click('prev');
p.visible(5);
p.click('next');
p.visible(1);

// A pending poster is skipped, but can return once loaded without resetting the timer.
const late = promo();
late.settle(1);
late.settle(3);
late.tick(4000);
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
console.log('Promo resilience checks passed: skip, rotation, first-image fallback, routing and all unavailable.');
