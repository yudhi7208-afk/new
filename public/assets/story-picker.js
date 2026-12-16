(() => {
  'use strict';
  // Use the actual offers (not a per-post multiplier). Keep the other packages in order.
  function storyCount(id) {
    return Number(/^story-(\d+)x$/.exec(id)?.[1] || 0);
  }

  function stepper(offers, select, initialId) {
    const controls = document.createElement('div');
    controls.className = 'pl-story-steps';
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', 'Jumlah posting IG Story');
    controls.innerHTML = '<button type="button" aria-label="Kurangi jumlah Story">−</button>' +
      '<span aria-live="polite" aria-atomic="true"></span>' +
      '<button type="button" aria-label="Tambah jumlah Story">+</button>';
    const [minus, plus] = controls.querySelectorAll('button');
    const count = controls.querySelector('span');
    let index = 0;
    function move(next) {
      if (next < 0 || next >= offers.length) return;
      index = next;
      count.textContent = storyCount(offers[index].id) + '×';
      minus.disabled = index === 0;
      plus.disabled = index === offers.length - 1;
      select(offers[index]);
    }
    minus.onclick = () => move(index - 1);
    plus.onclick = () => move(index + 1);
    move(Math.max(0, offers.findIndex(offer => offer.id === initialId)));
    return controls;
  }

  const byCount = (a, b) => storyCount(a.id) - storyCount(b.id);
  const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });

  // The two home-page selectors use different radio groups and checkout handlers.
  window.poslokerStoryChoice = (items, radioName, initialId) => {
    const offers = items.filter(item => storyCount(item.id)).sort(byCount);
    if (!offers.length) return null;
    const card = document.createElement('div');
    card.className = 'pl-story-choice';
    card.innerHTML = '<label><input type="radio" checked><strong></strong><span></span></label><ul></ul>';
    const radio = card.querySelector('input');
    const name = card.querySelector('strong');
    const price = card.querySelector('span');
    const details = card.querySelector('ul');
    radio.name = radioName;
    const controls = stepper(offers, item => {
      radio.value = item.id;
      name.textContent = item.name;
      price.textContent = rupiah.format(item.price);
      details.replaceChildren(...item.features.map(feature => {
        const li = document.createElement('li');
        li.textContent = feature;
        return li;
      }));
      radio.checked = true;
      if (radio.isConnected) radio.dispatchEvent(new Event('change', { bubbles: true }));
    }, initialId);
    details.before(controls);
    return { card, remaining: items.filter(item => !storyCount(item.id)) };
  };

  // City pages still offer all four normal order links when JavaScript is unavailable.
  const grid = document.querySelector('.city-package-grid');
  if (!grid) return;
  const cards = Array.from(grid.querySelectorAll('[data-package-id]'))
    .map(card => ({ id: card.dataset.packageId, card }))
    .filter(offer => storyCount(offer.id)).sort(byCount);
  if (!cards.length) return;
  const story = document.createElement('article');
  story.className = 'city-package-card pl-story-city';
  const controls = stepper(cards, ({ id, card }) => {
    story.dataset.packageId = id;
    for (const child of [...story.children]) {
      if (!child.classList.contains('pl-story-steps')) child.remove();
    }
    const content = card.cloneNode(true);
    story.prepend(...content.querySelectorAll('small, h3, strong'));
    story.append(...content.querySelectorAll('ul, a'));
  });
  story.querySelector('strong').after(controls);
  for (const { card } of cards) card.remove();
  grid.prepend(story);
})();
