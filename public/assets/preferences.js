(() => {
  'use strict';
  const choice = 'pl-preferences-v1';
  const promo = 'pl-promo-until';
  const holder = document.querySelector('.pl-visitor, #pl-cookie-options');
  if (!holder) return;
  const onPolicy = holder.id === 'pl-cookie-options';
  let saved;
  try { saved = localStorage.getItem(choice); } catch {}
  if (saved && !onPolicy) return;
  const box = document.createElement('div');
  box.className = 'pl-prefs';
  box.innerHTML = '<p>Kuki sesi diperlukan untuk pemesanan. Boleh kami mengingat agar promo tidak muncul lagi selama 24 jam di perangkat ini?</p>' +
    '<button type="button" value="essential">Hanya yang perlu</button><button type="button" value="allow">Izinkan preferensi</button><div role="status"></div>';
  holder.appendChild(box);
  const buttons = box.querySelectorAll('button');
  const mark = value => buttons.forEach(b => b.setAttribute('aria-pressed', String(b.value === value)));
  mark(saved);
  buttons.forEach(button => button.addEventListener('click', () => {
    const status = box.querySelector('[role="status"]');
    try {
      localStorage.setItem(choice, button.value);
      if (button.value === 'allow') localStorage.setItem(promo, String(Date.now() + 86400000));
      else localStorage.removeItem(promo);
      mark(button.value);
      status.textContent = 'Pilihan disimpan. Anda dapat mengubahnya di Pengaturan Kuki.';
      if (!onPolicy) box.hidden = true;
    } catch { status.textContent = 'Browser tidak mengizinkan penyimpanan. Anda tetap dapat memesan.'; }
  }));
})();
