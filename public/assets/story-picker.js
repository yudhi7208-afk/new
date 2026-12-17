(() => {
  'use strict';
  const promoNote = document.querySelector('.pl-daily-note');
  if (promoNote) {
    const hideAfterEnd = () => {
      const left = Number(promoNote.dataset.until) - Date.now();
      if (left <= 0) promoNote.remove();
      else setTimeout(hideAfterEnd, left);
    };
    hideAfterEnd();
  }
  // Use the actual offers (not a per-post multiplier). Keep the other packages in order.
  function storyCount(id) {
    return Number(/^story-(\d+)x$/.exec(id)?.[1] || 0);
  }

  function stepper(offers, select, initialId, label = 'Story') {
    const controls = document.createElement('div');
    controls.className = 'pl-story-steps';
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', 'Jumlah ' + label);
    controls.innerHTML = '<button type="button">−</button>' +
      '<span aria-live="polite" aria-atomic="true"></span>' +
      '<button type="button">+</button>';
    const [minus, plus] = controls.querySelectorAll('button');
    minus.setAttribute('aria-label', 'Kurangi jumlah ' + label);
    plus.setAttribute('aria-label', 'Tambah jumlah ' + label);
    const count = controls.querySelector('span');
    let index = 0;
    function move(next) {
      if (next < 0 || next >= offers.length) return;
      index = next;
      count.textContent = (offers[index].quantity || storyCount(offers[index].id)) + '×';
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

  // Ordinary packages use the published unit price, unlike the fixed Story tiers.
  function multiplier(name, unitPrice, initialQuantity, select) {
    const row = document.createElement('div');
    row.className = 'pl-quantity-row';
    const breakdown = document.createElement('span');
    breakdown.className = 'pl-quantity-breakdown';
    const schedule = document.createElement('span');
    schedule.className = 'pl-quantity-schedule';
    schedule.setAttribute('aria-live', 'polite');
    const options = [1, 2, 3].map(quantity => ({ id: quantity, quantity }));
    const controls = stepper(options, ({ quantity }) => {
      breakdown.textContent = quantity + ' × ' + rupiah.format(unitPrice);
      schedule.hidden = quantity === 1;
      schedule.textContent = quantity > 1 ? '1× posting per hari selama ' + quantity + ' hari.' : '';
      select(quantity, rupiah.format(quantity * unitPrice));
    }, initialQuantity, name);
    row.append(controls, breakdown, schedule);
    return row;
  }

  window.poslokerQuantityChoice = (item, radioName, initialQuantity, checked) => {
    const card = document.createElement('div');
    card.className = 'pl-story-choice pl-quantity-choice';
    card.innerHTML = '<label><input type="radio"><strong></strong><span class="pl-quantity-price"></span></label><ul></ul>';
    const radio = card.querySelector('input');
    const price = card.querySelector('.pl-quantity-price');
    const details = card.querySelector('ul');
    radio.name = radioName;
    radio.value = item.id;
    radio.checked = checked;
    card.querySelector('strong').textContent = item.name;
    if (item.badge && radioName === 'city-package') {
      const badge = document.createElement('small');
      badge.className = 'pl-quantity-badge';
      badge.textContent = item.badge;
      price.before(badge);
    }
    for (const feature of item.features || []) {
      const li = document.createElement('li');
      li.textContent = feature;
      details.append(li);
    }
    const controls = multiplier(item.name, item.price, initialQuantity, (quantity, total) => {
      price.textContent = total;
      radio.dataset.quantity = quantity;
      if (!radio.isConnected) return;
      radio.checked = true;
      radio.dispatchEvent(new Event('change', { bubbles: true }));
    });
    details.before(controls);
    card.addEventListener('click', event => {
      if (!event.target.closest('label, button')) radio.click();
    });
    return card;
  };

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
  const allCards = Array.from(grid.querySelectorAll('[data-package-id]'));
  const cards = [];
  for (const card of allCards) {
    const id = card.dataset.packageId;
    if (storyCount(id)) {
      cards.push({ id, card });
      continue;
    }
    const price = card.querySelector('strong');
    const link = card.querySelector('a.button');
    const unit = Number(card.dataset.unitPrice);
    if (!link || !price || !Number.isSafeInteger(unit)) continue;
    const controls = multiplier(card.querySelector('h3').textContent, unit, 1, (quantity, total) => {
      price.textContent = total;
      const url = new URL(link.href);
      if (quantity > 1) url.searchParams.set('quantity', quantity);
      else url.searchParams.delete('quantity');
      link.href = url.href;
    });
    price.after(controls);
  }
  cards.sort(byCount);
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
