(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const state = { catalog: null, selection: null, payment: null, csrfToken: '', preview: true, canSubmit: false, quote: null, quoteTicket: 0, quoteExpired: false, submitting: false, uncertain: false, attempt: null, idempotencyKey: crypto.randomUUID(), receiptId: null, receiptKey: '', step: 1 };
  const initial = new URLSearchParams(location.search);
  const services = initial.getAll('service');
  const service = services.length > 1 ? null : (services[0] ?? 'loker');
  const tutoring = service === 'les-privat';
  const tutoringPrefix = 'Promosi Les Privat · ';
  let quoteTimer;
  let paymentDialogShown = false, paymentDialogReturnFocus = null;
  const money = value => Number.isSafeInteger(Number(value)) ? new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value)) : '—';
  const text = (id, value, fallback = '—') => { $(id).textContent = value === undefined || value === null || value === '' ? fallback : String(value); };
  function message(id, value) { $(id).textContent = value || ''; $(id).hidden = !value; }
  function element(tag, className, value) { const node = document.createElement(tag); if (className) node.className = className; if (value !== undefined) node.textContent = String(value); return node; }
  function size(value) { const n = Number(value); return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 })} KB` : `${(n / 1048576).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`; }
  function slug(value) { return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  function expiry(value) { const time = typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : new Date(value).getTime(); return Number.isFinite(time) ? time : 0; }
  function notice(messageText) { text('toast', messageText); $('toast').hidden = false; setTimeout(() => { $('toast').hidden = true; }, 5000); }

  async function api(path, { method = 'GET', body, upload = false, pdf = false } = {}) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), upload ? 60000 : 20000);
    const headers = { Accept: pdf ? 'application/pdf' : 'application/json' };
    if (method !== 'GET' && state.csrfToken) headers['X-CSRF-Token'] = state.csrfToken;
    if (body !== undefined && !upload) headers['Content-Type'] = 'application/json';
    try {
      const response = await fetch(path, { method, body: body === undefined ? undefined : upload ? body : JSON.stringify(body), headers, credentials: 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer', signal: controller.signal });
      if (pdf && response.ok) {
        if (response.headers.get('Content-Type') !== 'application/pdf') throw new Error('Invoice belum tersedia. Silakan coba lagi.');
        return await response.blob();
      }
      let result;
      try { result = await response.json(); } catch { throw Object.assign(new Error('Respons server belum dapat dibaca. Silakan coba kembali.'), { status: response.status, uncertain: upload }); }
      if (!response.ok) {
        const detail = typeof result?.error === 'string' ? result.error : typeof result?.message === 'string' ? result.message : 'Permintaan belum berhasil. Silakan coba kembali.';
        throw Object.assign(new Error(detail), { status: response.status, code: result?.code, uncertain: upload && (response.status >= 500 || response.status === 408 || response.status === 409) });
      }
      return result;
    } catch (error) {
      if (error.name === 'AbortError') throw Object.assign(new Error(upload ? 'Waktu tunggu pengiriman habis. Hasilnya belum dapat dipastikan.' : 'Waktu tunggu habis. Periksa koneksi lalu coba lagi.'), { uncertain: upload });
      if (error instanceof TypeError) throw Object.assign(new Error('Koneksi terputus. Periksa jaringan Anda.'), { uncertain: upload });
      throw error;
    } finally { clearTimeout(timer); }
  }

  function selectedCity() { return state.selection?.city; }
  function selectedPackage() { return state.selection?.item; }
  function postingSchedule(quantity) {
    return '1× posting per hari selama ' + quantity + ' hari.';
  }
  function resolveSelection() {
    if (!tutoring && service !== 'loker') return null;
    const requestedCity = (initial.get('city') || '').trim(), requestedPackage = (initial.get('package') || '').trim();
    const quantities = initial.getAll('quantity');
    if (!requestedCity || !requestedPackage || quantities.length > 1 || (quantities.length && !/^[123]$/.test(quantities[0]))) return null;
    const quantity = Number(quantities[0] ?? 1);
    if (quantity > 1 && /^story-\d+x$/.test(requestedPackage)) return null;
    const city = state.catalog.cities.find(candidate => candidate.name === requestedCity || slug(candidate.name) === slug(requestedCity));
    if (!city) return null;
    const packages = state.catalog.pricing[city.pricingKey] || state.catalog.pricing.default;
    const item = Array.isArray(packages) ? packages.find(candidate => candidate.id === requestedPackage) : null;
    if (!item) return null;
    // A fixed Story tier counts as one package. Other packages multiply the
    // adjusted unit price. The total must also match the server's quote below.
    const surcharge = tutoring ? state.payment.tutoringSurcharge : 0;
    if (!Number.isSafeInteger(surcharge) || surcharge < 0) return null;
    const price = item.price + surcharge;
    const name = (tutoring ? tutoringPrefix : '') + item.name + (quantity === 1 ? '' : ' · ' + quantity + '×');
    return { city, quantity, item: { ...item, price, name } };
  }
  function pickerUrl(isTutoring, city) {
    const params = new URLSearchParams();
    if (city) params.set('kota', city);
    if (isTutoring) params.set('service', 'les-privat');
    const query = params.toString();
    return '/' + (query ? '?' + query : '') + '#pilih-paket';
  }
  function renderSelection() {
    const requested = state.catalog?.cities.find(c => slug(c.name) === slug(initial.get('city') || ''));
    $('choosePackage').href = pickerUrl(tutoring, requested?.name);
    if (requested) text('choosePackage', 'Pilih paket ' + requested.name + ' →');
    $('orderSelectionNotice').hidden = Boolean(state.selection);
    const item = selectedPackage();
    message('storySchedule', item?.id.startsWith('story-') ? item.features.join(' ') : '');
    const quantity = state.selection?.quantity;
    message('quantityBreakdown', quantity > 1 ? postingSchedule(quantity) + ' Harga normal: ' + quantity + ' × ' + money(item.price) + ' = ' + money(quantity * item.price) : '');
    text('summaryCity', selectedCity()?.name); text('summaryPackage', selectedPackage()?.name);
    updateButtons();
  }
  function validLimits() {
    const limits = state.payment?.limits;
    return limits && ['proofMaxBytes', 'materialsMaxBytes', 'materialsMaxFiles', 'videoMaxBytes'].every(key => Number.isSafeInteger(limits[key]) && limits[key] > 0);
  }
  function closePaymentDialog({ restoreFocus = true } = {}) {
    const dialog = $('paymentDialog');
    if (!dialog.open) return;
    const target = paymentDialogReturnFocus;
    paymentDialogReturnFocus = null;
    dialog.close();
    document.documentElement.classList.remove('payment-dialog-open');
    if (restoreFocus && target?.isConnected && !target.disabled && !target.closest('[hidden]')) target.focus({ preventScroll: true });
  }
  function openPaymentDialog() {
    const dialog = $('paymentDialog');
    if ($('showPaymentInstructionsButton').hidden || dialog.open || typeof dialog.showModal !== 'function') return;
    paymentDialogReturnFocus = document.activeElement !== document.body ? document.activeElement : $('packageTitle');
    document.documentElement.classList.add('payment-dialog-open');
    try {
      dialog.showModal(); paymentDialogShown = true; dialog.scrollTop = 0;
      $('paymentDialogTitle').focus({ preventScroll: true });
    } catch {
      document.documentElement.classList.remove('payment-dialog-open');
      paymentDialogReturnFocus = null;
    }
  }
  function renderPaymentGuidance() {
    const quote = state.quote;
    const current = Boolean(quote && !state.quoteExpired && expiry(quote.expiresAt) > Date.now());
    const paid = Boolean(current && quote.baseAmount > 0);
    const showSection = state.canSubmit && paid && state.step === 1 && !state.submitting && !state.uncertain && !$('checkoutLayout').hidden;
    const showReminder = !state.preview && showSection;
    const discounted = current && quote.discountAmount > 0;
    const saving = discounted ? 'Diskon ' + quote.discountPercent + '% · Hemat ' + money(quote.discountAmount) : '';
    message('paymentReminderSaving', showReminder ? saving : '');
    message('dailySaving', showSection && discounted
      ? saving + '. Harga normal ' + money(quote.originalAmount) + ' menjadi ' + money(quote.baseAmount) + ' sebelum kode unik.' : '');
    $('summaryOriginalRow').hidden = $('summaryDiscountRow').hidden = !discounted;
    text('summaryBaseLabel', discounted ? 'Setelah diskon' : 'Harga paket');
    text('summaryOriginal', discounted ? money(quote.originalAmount) : '');
    text('summaryDiscountLabel', discounted ? 'Diskon ' + quote.discountPercent + '%' : '');
    text('summaryDiscount', discounted ? '−' + money(quote.discountAmount) : '');
    $('qrisSection').hidden = !showSection;
    $('qrisWarning').hidden = !state.preview;
    $('qrisCard').hidden = !showReminder;
    const qr = $('qrisImage'), download = $('downloadQris');
    text('qrisAmount', showReminder ? money(quote.amount) : '—');
    if (showReminder) {
      if (!qr.hasAttribute('src')) qr.src = qr.dataset.src;
      if (!download.hasAttribute('href')) download.href = qr.dataset.src;
    } else if (download.hasAttribute('href')) {
      download.removeAttribute('href');
    }
    $('paymentReminder').hidden = !showReminder;
    const multiple = state.selection?.quantity > 1;
    message('paymentReminderPackage', showReminder && (tutoring || multiple)
      ? quote.city + ' · ' + quote.packageName + (multiple ? ' — ' + postingSchedule(state.selection.quantity) : '') : '');
    text('paymentReminderAmount', showReminder ? money(quote.amount) : '—');
    const dialogEligible = showReminder && $('quoteLoading').hidden && $('bootStatus').hidden && $('pageError').hidden && $('quoteError').hidden;
    $('showPaymentInstructionsButton').hidden = !dialogEligible || typeof $('paymentDialog').showModal !== 'function';
    if (!dialogEligible) closePaymentDialog({ restoreFocus: false });
    else if (!paymentDialogShown) openPaymentDialog();
    $('copyAmountButton').hidden = state.preview || !paid || state.step === 3 || state.submitting || state.uncertain;
    if (state.preview) text('summaryAmountHint', 'Jangan melakukan pembayaran pada halaman simulasi.');
    else if (!quote) text('summaryAmountHint', 'Periksa penawaran terbaru sebelum membayar.');
    else if (!current) text('summaryAmountHint', 'Penawaran berakhir. Jangan bayar dengan nominal lama. Jika sudah membayar, jangan bayar ulang; hubungi pengelola.');
    else if (quote.baseAmount === 0) text('summaryAmountHint', 'Paket gratis: tidak perlu pembayaran atau kode unik.');
    else text('summaryAmountHint', 'Nominal harus sama, termasuk kode unik untuk verifikasi.');
    if (!state.preview) text('modeNotice', quote?.baseAmount === 0 ? 'Paket gratis tidak memerlukan pembayaran. Periksa kembali data dan materi sebelum dikirim.' : 'Periksa kembali data dan materi sebelum dikirim. Konfirmasi pembayaran akan diperiksa secara manual.');
  }
  function renderServiceHeading(isTutoring) {
    document.title = (state.preview ? 'Simulasi Pemesanan' : 'Pemesanan') + (isTutoring ? ' Promosi Les Privat' : '') + ' — PosLoker';
    text('serviceLabel', isTutoring ? 'PROMOSI LES PRIVAT' : 'PEMESANAN POSLOKER');
    text('orderIntro', isTutoring
      ? 'Periksa paket promosi les privat dan total pembayaran sebelum mengirim materi iklan.'
      : 'Cek ringkasan order dan informasi pembayaran, lalu lengkapi konfirmasi serta materi lowongan.');
    const home = isTutoring ? '/?service=les-privat' : '/';
    $('checkoutHome').href = home;
    $('footerHome').href = home;
  }
  function renderMode() {
    $('promoEmailField').hidden = state.preview;
    if (state.preview) $('promoEmail').checked = false;
    const support = state.payment?.whatsapp;
    if (/^62\d{8,13}$/.test(support)) $('paidHelpLink').href = 'https://wa.me/' + support;
    $('summaryTestBadge').hidden = !state.preview; $('receiptTestBadge').hidden = !state.preview;
    $('receiptWarning').hidden = !state.preview; $('accessNotice').hidden = !state.preview || state.canSubmit;
    renderServiceHeading(tutoring);
    text('freeDescription', state.preview ? 'Materi tetap akan diperiksa oleh pengelola. Di halaman ini, semua pesanan merupakan simulasi.' : 'Materi akan diperiksa oleh tim PosLoker sebelum dipublikasikan.');
    text('confirmationDescription', state.preview ? 'Gunakan data dan berkas contoh untuk simulasi.' : 'Lengkapi data pemesan dan unggah materi lowongan Anda.');
    if (tutoring) {
      text('confirmationTitle', 'Posting Khusus Promosi Jasa Les Privat');
      if (!state.preview) text('confirmationDescription', 'Lengkapi data pemesan dan unggah poster. Informasi di poster tidak perlu diketik ulang.');
      text('reminderUploads', 'Lengkapi data pemesan, lalu unggah bukti pembayaran yang jelas dan poster les privat.');
      text('materialsLabel', 'Poster les privat (gambar/PDF)');
      text('materialsChoice', 'Pilih poster les privat');
      text('materialsAdvice', 'JPG, PNG, WebP, atau PDF. Jika poster sudah lengkap, kosongkan kolom materi teks.');
      text('adTextAdvice', 'Belum punya poster? Tuliskan teks promosi untuk dibuatkan desain.');
      text('adTextLabel', 'Teks promosi les privat');
      $('adText').placeholder = 'Tulis isi iklan les privat di sini…';
      $('caption').placeholder = 'Caption untuk posting promosi les privat…';
    }
    text('modeNotice', state.preview ? 'Pesanan dari halaman ini diberi label Simulasi dan hanya tersimpan di Cloudflare. Tidak ada publikasi atau pesan WhatsApp otomatis.' : 'Periksa kembali data dan materi sebelum dikirim. Konfirmasi pembayaran akan diperiksa secara manual.');
    text('proofTitle', state.preview ? 'Contoh bukti pembayaran *' : 'Bukti pembayaran *');
    text('proofChoiceLabel', state.preview ? 'Pilih contoh bukti pembayaran' : 'Pilih bukti pembayaran');
    text('proofChoiceHint', state.preview ? 'Gunakan berkas contoh tanpa data pribadi sebenarnya.' : 'Pastikan nominal, tanggal, dan nama penerima terbaca.');
    text('consentText', state.preview ? 'Saya sudah memeriksa data dan memahami bahwa ini hanya simulasi, tanpa melakukan pembayaran.' : 'Saya memastikan data dan materi yang dikirim sudah benar.');
    text('summaryAmountLabel', state.preview ? 'Nominal referensi' : 'Total pembayaran');
    text('summaryAmountHint', state.preview ? 'Jangan melakukan pembayaran pada halaman simulasi.' : 'Nominal harus sama, termasuk kode unik untuk verifikasi.');
    text('receiptAmountLabel', state.preview ? 'Nominal referensi' : 'Total pembayaran');
    text('receiptTitle', state.preview ? 'Simulasi pesanan berhasil.' : 'Pesanan berhasil dikirim.');
    text('receiptDescription', state.preview ? 'Data telah diterima di Cloudflare dan dapat diperiksa melalui panel pengelola.' : 'Materi dan konfirmasi Anda akan diperiksa oleh tim PosLoker.');
    text('newOrderButton', state.preview ? 'Mulai simulasi baru →' : 'Buat pesanan baru →');
    text('whatsappButton', state.preview ? 'Buka WhatsApp secara manual ↗' : 'Konfirmasi lewat WhatsApp ↗');
    $('customerName').placeholder = state.preview ? 'Nama untuk simulasi' : 'Nama lengkap Anda';
    updateButtons();
  }
  function setStep(step) {
    state.step = step;
    document.body.classList.toggle('order-form-stage', step === 2 || step === 3);
    for (let n = 1; n <= 3; n++) {
      const item = $('stepItem' + n); item.classList.toggle('is-current', n === step); item.classList.toggle('is-done', n < step);
      if (n === step) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
    }
    $('checkoutLayout').hidden = step === 3; $('packageStep').hidden = step !== 1; $('confirmationStep').hidden = step !== 2; $('receiptStep').hidden = step !== 3;
    renderPaymentGuidance();
  }
  function clearAttempt() { state.attempt = null; state.uncertain = false; state.idempotencyKey = crypto.randomUUID(); $('uncertainNotice').hidden = true; $('expiredNotice').hidden = true; }
  function updateButtons() {
    const valid = Boolean(state.selection && state.canSubmit && state.quote && !state.quoteExpired && !state.submitting && !state.uncertain);
    $('continueButton').disabled = !valid; $('submitButton').disabled = !valid;
    $('continueButton').hidden = !state.selection; $('orderSummary').hidden = !state.selection;
    $('checkoutLayout').classList.toggle('is-unselected', !state.selection);
    $('orderFields').disabled = !state.canSubmit || state.submitting || state.uncertain;
    $('backToPackageButton').disabled = state.submitting || state.uncertain;
    $('retrySubmitButton').disabled = !state.canSubmit || state.submitting; $('renewSessionButton').disabled = state.submitting;
    $('refreshQuoteButton').disabled = !state.canSubmit || state.submitting; $('checkAccessButton').disabled = state.submitting;
    text('submitButton', state.submitting ? (state.preview ? 'Mengirim simulasi…' : 'Mengirim pesanan…') : (state.preview ? 'Simulasikan pesanan →' : 'Kirim konfirmasi & materi →'));
    renderPaymentGuidance();
  }
  function updateExpiry() {
    if (!state.quote) { text('quoteExpiry', '', ''); return; }
    state.quoteExpired = state.quoteExpired || expiry(state.quote.expiresAt) <= Date.now();
    $('paidHelp').hidden = state.preview || !state.quoteExpired || !state.quote.baseAmount;
    $('quoteExpiry').classList.toggle('expired', state.quoteExpired);
    if (state.quoteExpired) {
      text('quoteExpiry', 'Penawaran berakhir. Perbarui sebelum melanjutkan.');
      if (!state.uncertain && !state.submitting) { $('refreshQuoteButton').hidden = false; if (state.step === 2) $('expiredNotice').hidden = false; }
    } else text('quoteExpiry', 'Berlaku hingga ' + new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(new Date(expiry(state.quote.expiresAt))) + ' WIB');
    updateButtons();
  }
  function configureUploads() {
    const limits = state.payment.limits, plus = state.quote.packageId === 'komplit-plus', free = state.quote.baseAmount === 0;
    $('proofSection').hidden = free; $('proofInput').required = !free; $('proofInput').disabled = free;
    if (free) { $('proofInput').value = ''; renderChosen('proofInput', 'proofFiles', 'clearProofButton'); }
    $('videoSection').hidden = !plus; $('videoInput').disabled = !plus;
    if (!plus) { $('videoInput').value = ''; renderChosen('videoInput', 'videoFiles', 'clearVideoButton'); }
    text('proofHint', 'JPG, PNG, WebP, atau PDF; maksimal ' + size(limits.proofMaxBytes) + '.' + (state.preview ? ' Gunakan contoh bukti untuk simulasi.' : ''));
    text('materialsHint', 'Maksimal ' + limits.materialsMaxFiles + ' berkas gambar/PDF' + (plus ? ' dan video' : '') + ' dengan total ukuran ' + size(limits.materialsMaxBytes) + '.');
    text('videoHint', 'Satu video MP4; maksimal ' + size(limits.videoMaxBytes) + '. Jumlah dan ukuran video termasuk dalam batas seluruh materi.');
  }
  function renderQuote() {
    const quote = state.quote;
    for (const [id, key] of [['summaryCity', 'city'], ['summaryPackage', 'packageName']]) text(id, quote[key]);
    text('summaryBase', money(quote.baseAmount));
    text('summaryCode', quote.baseAmount === 0 ? 'Tidak ada · gratis' : quote.discountAmount ? '+' + money(quote.uniqueCode) : String(quote.uniqueCode).padStart(2, '0'));
    text('summaryAmount', money(quote.amount));
    $('freeSection').hidden = quote.baseAmount !== 0;
    configureUploads(); updateExpiry(); clearInterval(quoteTimer); quoteTimer = setInterval(updateExpiry, 1000);
  }
  function quoteKey() {
    const key = 'pl-quote:' + [state.preview, selectedCity().name, selectedPackage().id].join(':') + (tutoring ? ':service=les-privat' : '');
    return state.selection.quantity === 1 ? key : key + ':quantity=' + state.selection.quantity;
  }
  function forgetQuote() {
    try { sessionStorage.removeItem(quoteKey()); } catch {}
  }
  async function requestQuote({ resetAttempt = true } = {}) {
    const city = selectedCity(), item = selectedPackage();
    if (!city || !item) { renderSelection(); return; }
    if (state.submitting || state.uncertain) return;
    if (!state.canSubmit) { state.quote = null; text('summaryCity', city.name); text('summaryPackage', item.name); for (const id of ['summaryBase', 'summaryCode', 'summaryAmount']) text(id, '—'); updateButtons(); return; }
    const ticket = ++state.quoteTicket;
    state.quote = null; state.quoteExpired = false; clearInterval(quoteTimer); if (resetAttempt) clearAttempt();
    message('quoteError', ''); message('submissionError', ''); $('quoteLoading').hidden = false; $('freeSection').hidden = true; $('refreshQuoteButton').hidden = true;
    for (const id of ['summaryBase', 'summaryCode', 'summaryAmount']) text(id, '—'); text('summaryCity', city.name); text('summaryPackage', item.name); text('quoteExpiry', '', ''); updateButtons();
    try {
      const body = { city: city.name, packageId: item.id };
      if (tutoring) body.service = service;
      if (state.selection.quantity > 1) body.quantity = state.selection.quantity;
      try {
        const saved = sessionStorage.getItem(quoteKey());
        if (saved && /^quote_[a-f0-9]{32}$/.test(saved)) body.resumeId = saved;
      } catch {}
      const result = await api('/api/checkout/quote', { method: 'POST', body });
      if (ticket !== state.quoteTicket) return;
      const quote = result.quote;
      if (result.preview !== state.preview || !quote || quote.city !== city.name || quote.packageId !== item.id || !quote.id || !expiry(quote.expiresAt) || ![quote.baseAmount, quote.uniqueCode, quote.amount].every(Number.isSafeInteger)) throw new Error('Penawaran dari server belum dapat digunakan. Muat ulang halaman.');
      const gross = item.price * state.selection.quantity;
      if (quote.packageName !== item.name || quote.originalAmount !== gross ||
          !Number.isInteger(quote.discountPercent) || quote.discountPercent < 0 || quote.discountPercent > 5 ||
          quote.discountAmount !== Math.round(gross * quote.discountPercent / 100) ||
          quote.baseAmount !== gross - quote.discountAmount ||
          quote.amount !== quote.baseAmount + quote.uniqueCode || (quote.baseAmount === 0 ? quote.uniqueCode !== 0 : quote.uniqueCode < 1 || quote.uniqueCode > 99)) {
        throw new Error('Jumlah atau harga paket berubah. Perbarui penawaran sebelum membayar.');
      }
      if (quote.baseAmount > 0) {
        try { sessionStorage.setItem(quoteKey(), quote.id); } catch {}
      }
      state.quote = quote; renderQuote();
    } catch (error) {
      if (ticket !== state.quoteTicket) return;
      $('paidHelp').hidden = state.preview;
      message('quoteError', error.message); $('refreshQuoteButton').hidden = false;
      if ([401, 403].includes(error.status)) { $('expiredNotice').hidden = false; if (state.preview) { state.canSubmit = false; $('accessNotice').hidden = false; text('quoteError', 'Akses simulasi belum tersedia. Masuk ke admin lalu pilih “Periksa akses kembali”.'); } }
    } finally { if (ticket === state.quoteTicket) { $('quoteLoading').hidden = true; updateButtons(); } }
  }

  async function loadSession() {
    // A session/catalog refresh must not leave an earlier amount inviting a
    // payment while its replacement request is pending or has failed.
    ++state.quoteTicket; state.quote = null; state.quoteExpired = false; state.selection = null; clearInterval(quoteTimer);
    $('orderSelectionNotice').hidden = true; text('summaryCity', '—'); text('summaryPackage', '—');
    message('storySchedule', '');
    message('quantityBreakdown', '');
    for (const id of ['summaryBase', 'summaryCode', 'summaryAmount']) text(id, '—');
    text('quoteExpiry', '', ''); $('quoteLoading').hidden = true; $('freeSection').hidden = true; updateButtons();
    const result = await api('/api/checkout/session');
    if (typeof result.preview !== 'boolean' || typeof result.canSubmit !== 'boolean') throw new Error('Status akses pemesanan belum tersedia. Silakan coba kembali.');
    if ((result.canSubmit && (typeof result.csrfToken !== 'string' || !/^[a-f0-9]{64}$/.test(result.csrfToken))) || !Array.isArray(result.catalog?.cities) || !result.catalog.cities.length || !result.catalog.pricing || !result.payment) throw new Error('Daftar kota dan paket belum tersedia. Silakan coba kembali.');
    state.csrfToken = result.canSubmit ? result.csrfToken : ''; state.catalog = result.catalog; state.payment = result.payment; state.preview = result.preview; state.canSubmit = result.canSubmit;
    if (!validLimits()) throw new Error('Aturan unggah belum tersedia. Silakan coba kembali setelah pengaturan selesai.');
    // Revalidate the original Checkout selection after every catalog/session
    // refresh; never substitute another city or package when it is unavailable.
    state.selection = resolveSelection(); renderSelection();
    renderMode();
  }
  async function boot() {
    message('pageError', ''); $('bootStatus').hidden = false; $('retryBootButton').hidden = true; $('checkoutLayout').hidden = true; $('receiptStep').hidden = true;
    renderPaymentGuidance();
    try {
      const requestedOrder = initial.get('order');
      const fragment = new URLSearchParams(location.hash.slice(1));
      if (fragment.has('key')) {
        const key = fragment.get('key');
        if (!/^cf_[a-f0-9]{32}$/.test(requestedOrder || '') || !/^[a-f0-9]{64}$/.test(key || '')) throw new Error('Tautan ringkasan pesanan tidak lengkap atau tidak valid.');
        state.receiptKey = key;
        // A durable receipt must not allocate or depend on a checkout session.
        await loadReceipt(requestedOrder);
      } else {
        state.receiptKey = '';
        await loadSession();
        if (requestedOrder) { if (!/^cf_[a-f0-9]{32}$/.test(requestedOrder)) throw new Error('Nomor referensi pesanan tidak valid.'); await loadReceipt(requestedOrder); }
        else { setStep(1); await requestQuote(); }
      }
    } catch (error) { message('pageError', error.message); $('retryBootButton').hidden = false; if (state.receiptKey && error.status === 401) $('accessNotice').hidden = false; }
    finally { $('bootStatus').hidden = true; renderPaymentGuidance(); }
  }

  function renderChosen(inputId, listId, clearId) {
    const files = Array.from($(inputId).files || []); $(listId).replaceChildren();
    for (const file of files) { const row = element('div', 'chosen-file'); row.append(element('span', '', file.name), element('span', '', size(file.size))); $(listId).append(row); }
    $(clearId).hidden = !files.length;
  }
  function validFile(file, extensions, types, max, label) {
    const extension = file.name.toLowerCase().split('.').pop();
    if (!extensions.includes(extension) || (file.type && !types.includes(file.type))) throw new Error(label + ' memiliki jenis berkas yang tidak didukung.');
    if (file.size <= 0) throw new Error(label + ' kosong. Pilih berkas lain.');
    if (file.size > max) throw new Error(label + ' melewati batas ' + size(max) + '.');
  }
  function validateFiles() {
    const limits = state.payment.limits, plus = state.quote?.packageId === 'komplit-plus', proof = $('proofInput').files?.[0], images = Array.from($('materialsInput').files || []), video = plus ? $('videoInput').files?.[0] : null;
    if (state.quote.baseAmount > 0 && !proof) throw new Error(state.preview ? 'Pilih contoh bukti pembayaran untuk simulasi.' : 'Pilih bukti pembayaran untuk paket berbayar.');
    if (proof && !$('proofInput').disabled) validFile(proof, ['jpg', 'jpeg', 'png', 'webp', 'pdf'], ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], limits.proofMaxBytes, 'Bukti pembayaran');
    if (images.length + (video ? 1 : 0) > limits.materialsMaxFiles) throw new Error('Jumlah materi dan video maksimal ' + limits.materialsMaxFiles + ' berkas.');
    for (const file of images) validFile(file, ['jpg', 'jpeg', 'png', 'webp', 'pdf'], ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], limits.materialsMaxBytes, 'Materi gambar/PDF');
    if (video) validFile(video, ['mp4'], ['video/mp4'], limits.videoMaxBytes, 'Video Reel');
    if (images.reduce((total, file) => total + file.size, video?.size || 0) > limits.materialsMaxBytes) throw new Error('Total ukuran materi dan video maksimal ' + size(limits.materialsMaxBytes) + '.');
    return { proof: $('proofInput').disabled ? null : proof, images, video };
  }
  function buildAttempt() {
    if (!state.canSubmit) throw new Error('Masuk ke admin lalu periksa akses kembali untuk mencoba simulasi.');
    if (!state.quote || state.quoteExpired) throw new Error('Penawaran berakhir. Perbarui sesi dan penawaran sebelum mengirim.');
    if (!$('customerName').value.trim()) throw new Error('Isi nama pemesan terlebih dahulu.');
    if ($('customerWhatsapp').value.replace(/\D/g, '').length < 10) throw new Error('Periksa nomor WhatsApp; gunakan nomor yang lengkap.');
    if (!$('consent').checked) throw new Error('Centang pernyataan setelah memeriksa data dan materi.');
    if (!state.preview && $('promoEmail').checked && !$('customerEmail').value.trim()) throw new Error('Isi email atau hapus centang promosi untuk melanjutkan.');
    const files = validateFiles(), form = new FormData();
    form.append('quoteId', state.quote.id); form.append('csrfToken', state.csrfToken); form.append('idempotencyKey', state.idempotencyKey);
    for (const [key, id] of [['customerName', 'customerName'], ['whatsapp', 'customerWhatsapp'], ['email', 'customerEmail'], ['adText', 'adText'], ['caption', 'caption'], ['notes', 'notes'], ['website', 'website']]) form.append(key, $(id).value.trim());
    if (!state.preview && $('promoEmail').checked) form.append('promoEmail', $('promoEmail').value);
    form.append('consent', '1'); if (files.proof) form.append('proof', files.proof); for (const file of files.images) form.append('materials', file); if (files.video) form.append('video', files.video);
    return form;
  }
  async function submitOrder(retry = false) {
    if (state.submitting || !state.canSubmit) return; message('submissionError', '');
    if (!retry) {
      updateExpiry();
      try { state.attempt = buildAttempt(); } catch (error) { message('submissionError', error.message); return; }
    }
    if (!state.attempt) return;
    state.submitting = true; updateButtons();
    try {
      const result = await api('/api/checkout/submit', { method: 'POST', body: state.attempt, upload: true });
      renderReceipt(result);
    } catch (error) {
      message('submissionError', error.message);
      if (error.uncertain) { state.uncertain = true; $('uncertainNotice').hidden = false; $('expiredNotice').hidden = true; }
      else if ([401, 403, 410].includes(error.status) || error.code === 'quote_expired') { state.attempt = null; state.quoteExpired = true; $('expiredNotice').hidden = false; if (state.preview && [401, 403].includes(error.status)) { state.canSubmit = false; $('accessNotice').hidden = false; } }
      // Keep the same idempotency key on every failed attempt; never retry automatically.
    } finally { state.submitting = false; updateButtons(); }
  }
  function safeWhatsapp(value) {
    if (typeof value !== 'string' || !value) return null;
    try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === 'wa.me' && /^\/\d+$/.test(url.pathname) && !url.username && !url.password ? url.href : null; } catch { return null; }
  }
  function renderReceipt(result) {
    const order = result?.order;
    if (!order || !order.id || order.isTest !== state.preview) throw Object.assign(new Error('Hasil pesanan belum dapat dipastikan. Hubungi pengelola sebelum mencoba lagi.'), { uncertain: true });
    if (typeof order.id !== 'string' || !/^cf_[a-f0-9]{32}$/.test(order.id) || (result.receiptKey !== undefined && (typeof result.receiptKey !== 'string' || !/^[a-f0-9]{64}$/.test(result.receiptKey)))) throw Object.assign(new Error('Tautan ringkasan belum dapat dipastikan. Hubungi pengelola sebelum mencoba lagi.'), { uncertain: true });
    if (state.quote) forgetQuote();
    // Bookmarked receipts have only an order ID and a private fragment.
    // Use the saved package instead of trusting any service in the URL.
    state.receiptTutoring = order.packageName?.startsWith(tutoringPrefix) === true;
    renderServiceHeading(state.receiptTutoring);
    text('orderIntro', 'Berikut ringkasan dan status pesanan Anda.');
    if (result.receiptKey) state.receiptKey = result.receiptKey;
    else if (state.receiptId && state.receiptId !== order.id) state.receiptKey = '';
    if (state.receiptKey) text('receiptDescription', (state.preview ? 'Data telah diterima di Cloudflare dan dapat diperiksa melalui panel pengelola.' : 'Materi dan konfirmasi Anda akan diperiksa oleh tim PosLoker.') + ' Simpan tautan halaman ini untuk memeriksa status nanti. Tautan ini bersifat pribadi.');
    state.receiptId = order.id; clearInterval(quoteTimer); state.attempt = null; state.uncertain = false; state.quote = null; state.idempotencyKey = crypto.randomUUID();
    $('orderForm').reset(); for (const values of [['proofInput', 'proofFiles', 'clearProofButton'], ['materialsInput', 'materialFiles', 'clearMaterialsButton'], ['videoInput', 'videoFiles', 'clearVideoButton']]) renderChosen(...values);
    text('captionCount', '0 / 500 karakter'); text('receiptNumber', order.orderNumber); text('receiptCity', order.city); text('receiptPackage', order.packageName); text('receiptAmount', money(order.amount));
    text('receiptStatus', ({ pending: 'Menunggu verifikasi', approved: 'Lunas', rejected: 'Ditolak' })[order.status] || 'Menunggu verifikasi');
    message('invoiceError', '');
    const whatsapp = safeWhatsapp(result.whatsappUrl); $('whatsappButton').hidden = !whatsapp; $('whatsappHint').hidden = !whatsapp;
    if (whatsapp) $('whatsappButton').href = whatsapp; else $('whatsappButton').removeAttribute('href');
    // The capability is a fragment only: never a server query, storage value,
    // WhatsApp message or external link. Keeping it supports later bookmarks.
    history.replaceState(null, '', '/pembayaran/?order=' + encodeURIComponent(order.id) + (state.receiptKey ? '#key=' + state.receiptKey : ''));
    message('pageError', ''); message('submissionError', ''); $('bootStatus').hidden = true; $('retryBootButton').hidden = true;
    setStep(3); $('receiptTitle').focus({ preventScroll: true });
    if (matchMedia('(max-width: 760px)').matches) $('receiptStep').scrollIntoView({ behavior: 'auto', block: 'start' });
  }
  function fetchReceipt(id, pdf = false) {
    return state.receiptKey
      ? api('/api/checkout/receipt', { method: 'POST', body: { orderId: id, key: state.receiptKey }, pdf })
      : api('/api/checkout/orders/' + encodeURIComponent(id), { pdf });
  }
  async function downloadInvoice() {
    const button = $('invoiceButton'), id = state.receiptId;
    if (!id || button.disabled) return;
    button.disabled = true;
    text('invoiceLabel', 'Menyiapkan invoice…');
    message('invoiceError', '');
    try {
      const file = await fetchReceipt(id, true);
      if (state.receiptId !== id) return;
      const link = document.createElement('a');
      link.download = 'Invoice-PosLoker-' + $('receiptNumber').textContent + '.pdf';
      // Keep the PDF bytes and filename, but don't hand the blob to an inline PDF viewer.
      link.href = URL.createObjectURL(file.slice(0, file.size, 'application/octet-stream'));
      link.target = '_self';
      document.body.append(link);
      try { link.click(); } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      }
    } catch (error) {
      message('invoiceError', 'Invoice belum dapat diunduh. ' + error.message);
    } finally {
      button.disabled = false;
      text('invoiceLabel', 'Unduh Invoice PDF');
    }
  }
  async function loadReceipt(id) {
    const result = await fetchReceipt(id);
    if (typeof result?.order?.isTest !== 'boolean') throw new Error('Ringkasan pesanan belum dapat dibaca.');
    state.preview = result.order.isTest; state.canSubmit = true; renderMode(); renderReceipt(result);
  }
  async function renewSession() {
    if (state.submitting || state.uncertain) return; $('renewSessionButton').disabled = true;
    forgetQuote();
    try { await loadSession(); clearAttempt(); setStep(1); await requestQuote(); if (state.quote) notice('Sesi diperbarui. Periksa ringkasan order dan nominal sebelum melanjutkan.'); }
    catch (error) { message('submissionError', error.message); }
    finally { $('renewSessionButton').disabled = false; updateButtons(); }
  }

  $('showPaymentInstructionsButton').addEventListener('click', openPaymentDialog);
  $('closePaymentDialogButton').addEventListener('click', () => closePaymentDialog());
  $('acknowledgePaymentButton').addEventListener('click', () => closePaymentDialog());
  $('paymentDialog').addEventListener('cancel', event => { event.preventDefault(); closePaymentDialog(); });
  $('refreshQuoteButton').addEventListener('click', async () => { try { forgetQuote(); await loadSession(); await requestQuote(); } catch (error) { message('quoteError', error.message); } });
  $('continueButton').addEventListener('click', () => { updateExpiry(); if (!state.quote || state.quoteExpired) return; setStep(2); $('confirmationTitle').focus({ preventScroll: true }); $('confirmationStep').scrollIntoView({ behavior: 'auto', block: 'start' }); });
  $('backToPackageButton').addEventListener('click', () => { if (!state.submitting && !state.uncertain) { setStep(1); $('packageTitle').focus({ preventScroll: true }); $('packageStep').scrollIntoView({ behavior: 'auto', block: 'start' }); } });
  $('orderForm').addEventListener('submit', event => { event.preventDefault(); submitOrder(); });
  $('retrySubmitButton').addEventListener('click', () => submitOrder(true));
  $('renewSessionButton').addEventListener('click', renewSession);
  $('checkAccessButton').addEventListener('click', async () => { $('checkAccessButton').disabled = true; try { const receiptId = state.receiptId || initial.get('order'); if (state.receiptKey && receiptId) await loadReceipt(receiptId); else { await loadSession(); if (state.canSubmit && !state.uncertain) { if (receiptId) await loadReceipt(receiptId); else await requestQuote(); } } } catch (error) { message('pageError', error.message); } finally { $('checkAccessButton').disabled = false; } });
  $('retryBootButton').addEventListener('click', boot);
  $('caption').addEventListener('input', () => text('captionCount', $('caption').value.length + ' / 500 karakter'));
  for (const [input, list, clear] of [['proofInput', 'proofFiles', 'clearProofButton'], ['materialsInput', 'materialFiles', 'clearMaterialsButton'], ['videoInput', 'videoFiles', 'clearVideoButton']]) {
    $(input).addEventListener('change', () => { renderChosen(input, list, clear); message('submissionError', ''); });
    $(clear).addEventListener('click', () => { $(input).value = ''; renderChosen(input, list, clear); });
  }
  $('refreshReceiptButton').addEventListener('click', async () => { if (!state.receiptId) return; $('refreshReceiptButton').disabled = true; try { await loadReceipt(state.receiptId); notice('Status pesanan diperbarui.'); } catch (error) { message('pageError', error.message); } finally { $('refreshReceiptButton').disabled = false; } });
  $('invoiceButton').addEventListener('click', downloadInvoice);
  $('newOrderButton').addEventListener('click', () => { location.assign(pickerUrl(state.receiptTutoring)); });
  $('qrisImage').addEventListener('error', () => { $('qrisImageError').hidden = false; });
  $('qrisImage').addEventListener('load', () => { $('qrisImageError').hidden = true; });
  async function copyAmount() {
    const quote = state.quote;
    if (state.preview || !quote || quote.baseAmount <= 0 || expiry(quote.expiresAt) <= Date.now() || state.submitting || state.uncertain || state.step === 3) return;
    try { await navigator.clipboard.writeText(String(quote.amount)); notice('Total pembayaran disalin.'); }
    catch { notice('Pilih total pembayaran lalu salin secara manual.'); }
  }
  $('copyAmountButton').addEventListener('click', copyAmount);
  $('copyQrisAmountButton').addEventListener('click', copyAmount);
  addEventListener('pagehide', () => { clearInterval(quoteTimer); state.attempt = null; state.csrfToken = ''; state.receiptKey = ''; $('orderForm').reset(); });
  addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  boot();
})();
