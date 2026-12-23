(function () {
  'use strict';
  var dialog = document.getElementById('pl-homepage-promo');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  var stage = dialog.querySelector('.pl-promo-stage');
  var cta = dialog.querySelector('.pl-promo-cta');
  var orderLinks = [stage, cta];
  var slides = Array.from(stage.querySelectorAll('img'));
  var image = slides[0];
  var dailyUntil = Number(document.getElementById('pl-promo-early')?.dataset.dailyUntil);
  var close = dialog.querySelector('.pl-promo-close');
  var status = dialog.querySelector('.pl-promo-status');
  var toggle = dialog.querySelector('.pl-promo-toggle');
  var reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  var connection = navigator.connection;
  var compact = window.matchMedia?.('(max-width: 767px)')?.matches || connection?.saveData ||
    /^(slow-2g|2g|3g)$/.test(connection?.effectiveType) || (connection?.downlink > 0 && connection.downlink <= 2);
  var autoplay = !reducedMotion?.matches && !connection?.saveData;
  var rotationTimer;
  var loadingTimer;
  var hovered = false;
  var key = 'posloker-homepage-promo-seen-v2';
  var attempted = false;
  var awaitingFirst = false;
  var active = 0;
  var pending = null;
  var gesture = null;
  var lastSwipe = 0;

  // The Worker supplies the campaign and expiry together. Recheck on wake/BFCache:
  // a paused or backgrounded tab must not keep an expired offer or CTA.
  function expirePromotion() {
    if (image.dataset.dailyPromo === undefined || dailyUntil > Date.now()) return;
    var expired = slides.shift();
    expired.remove();
    image = slides[0];
    active = Math.max(active - 1, 0);
    document.dispatchEvent(new Event('posloker:promo-ended'));
    if (!dialog.open) {
      if (awaitingFirst) loadSlide(image);
      return;
    }
    cancelPending();
    var current = ready(slides[active]) ? active : slides.findIndex(ready);
    if (current === -1) { dialog.close(); return; }
    showSlide(current);
    queueRotation();
  }
  if (image.dataset.dailyPromo !== undefined) {
    function checkDeadline() {
      if (dailyUntil > Date.now()) setTimeout(checkDeadline, Math.min(2147483647, dailyUntil - Date.now()));
      else expirePromotion();
    }
    checkDeadline();
    document.addEventListener('visibilitychange', expirePromotion);
    window.addEventListener('pageshow', expirePromotion);
  }

  function loadSlide(slide) {
    if (slide.hasAttribute('src')) return;
    var preload = slide === image && document.getElementById('pl-promo-preload');
    var hasSizes = slide.dataset.dailyPromo !== undefined || slide.dataset.service === 'les-privat' || slide.dataset.src.endsWith('promo-story-6k.webp');
    if (compact && hasSizes) {
      slide.src = slide.dataset.src.slice(0, -5) + '-640.webp';
      return;
    }
    if (preload && preload.imageSrcset && preload.getAttribute('href') === slide.dataset.src) {
      slide.sizes = preload.imageSizes;
      slide.srcset = preload.imageSrcset;
    } else if (hasSizes) {
      var base = slide.dataset.src.slice(0, -5);
      slide.sizes = 'min(calc(94vw - 24px), 48.8vh, 454px)';
      slide.srcset = base + '-640.webp 640w, ' + base + '-720.webp 720w, ' + slide.dataset.src + ' 896w';
    }
    slide.src = slide.dataset.src;
  }

  function ready(slide) {
    return slide.complete && slide.naturalWidth > 0;
  }

  // Skip broken and pending posters, without removing slow ones from later turns.
  function nextReady(step) {
    for (var offset = 1; offset < slides.length; offset++) {
      var index = (active + step * offset + slides.length) % slides.length;
      if (ready(slides[index])) return index;
    }
    return -1;
  }

  function showSlide(index) {
    slides[active].hidden = true;
    active = index;
    slides[active].hidden = false;
    // The wizard uses data-order-service; new tabs use the actual href.
    var tutoring = slides[active].dataset.service === 'les-privat';
    var daily = slides[active].dataset.dailyPromo !== undefined;
    orderLinks.forEach(function (link) {
      if (daily) {
        delete link.dataset.orderService;
        link.href = '/?pilih-layanan#pilih-paket';
      } else {
        link.dataset.orderService = tutoring ? 'les-privat' : 'loker';
        link.href = tutoring ? '/?service=les-privat#pilih-paket' : '/#pilih-paket';
      }
    });
    cta.textContent = tutoring ? 'Lihat Paket Promosi Les Privat →' : 'Lihat Paket Kota →';
    status.textContent = (active + 1) + ' / ' + slides.length;
  }

  function stopRotation() {
    clearTimeout(rotationTimer);
    clearTimeout(loadingTimer);
    rotationTimer = undefined;
    if (!pending?.manual) cancelPending();
  }

  function canRotate() {
    return dialog.open && autoplay && !document.hidden && !gesture && !hovered && !pending?.manual;
  }

  function prefetch() {
    if (!canRotate()) return;
    var available = 0;
    for (var step = 1; step < slides.length && available < (compact ? 1 : 2); step++) {
      var upcoming = slides[(active + step) % slides.length];
      if (upcoming.hasAttribute('src') && upcoming.complete && !ready(upcoming)) continue;
      upcoming.fetchPriority = 'low';
      loadSlide(upcoming);
      available++;
    }
  }

  function queueRotation() {
    stopRotation();
    if (!canRotate()) return;
    loadingTimer = setTimeout(prefetch, 1000);
    rotationTimer = setTimeout(function () {
      rotationTimer = undefined;
      if (!canRotate()) return;
      var next = compact ? -1 : nextReady(1);
      if (next === -1) return advance(1, false, 1);
      showSlide(next);
      queueRotation();
    }, 4000);
  }

  function renderToggle() {
    toggle.textContent = autoplay ? 'Jeda' : 'Putar';
    toggle.setAttribute('aria-label', autoplay ? 'Jeda slide otomatis' : 'Putar slide otomatis');
    status.setAttribute('aria-live', autoplay ? 'off' : 'polite');
  }

  function cancelPending() {
    if (pending) clearTimeout(pending.timer);
    pending = null;
  }

  // Once a transition is due, keep the current poster and CTA until its exact
  // replacement loads. A failure or stall tries one more in the same direction.
  function advance(step, manual, offset) {
    cancelPending();
    if (!dialog.open || (!manual && !canRotate())) return;
    for (; offset < slides.length; offset++) {
      var index = (active + step * offset + slides.length) % slides.length;
      var slide = slides[index];
      if (ready(slide)) {
        showSlide(index);
        queueRotation();
        return;
      }
      if (slide.hasAttribute('src') && slide.complete) continue;
      slide.fetchPriority = manual ? 'high' : 'low';
      pending = { slide: slide, manual: manual, step: step, offset: offset,
        timer: setTimeout(function () { advance(step, manual, offset + 1); }, 5000) };
      loadSlide(slide);
      return;
    }
    // All alternatives failed or timed out. A delayed load can restart autoplay.
  }

  function navigate(step) {
    stopRotation();
    advance(step, true, 1);
  }

  toggle.addEventListener('click', function () {
    autoplay = !autoplay;
    renderToggle();
    queueRotation();
  });
  reducedMotion?.addEventListener?.('change', function (event) {
    if (!event.matches) return;
    autoplay = false;
    renderToggle();
    stopRotation();
  });
  slides.forEach(function (slide) {
    slide.addEventListener('load', function () {
      if (!dialog.open) return;
      if (pending?.slide === slide) {
        cancelPending();
        showSlide(slides.indexOf(slide));
        queueRotation();
      } else if (!pending && rotationTimer === undefined) queueRotation();
    });
    slide.addEventListener('error', function () {
      if (!dialog.open) return;
      if (pending?.slide === slide) advance(pending.step, pending.manual, pending.offset + 1);
      else if (!pending && rotationTimer !== undefined) prefetch();
    });
  });
  document.addEventListener('visibilitychange', queueRotation);
  dialog.addEventListener('close', function () { stopRotation(); cancelPending(); });
  close.addEventListener('click', function () { dialog.close(); });
  dialog.querySelector('.pl-promo-prev').addEventListener('click', function () { navigate(-1); });
  dialog.querySelector('.pl-promo-next').addEventListener('click', function () { navigate(1); });
  dialog.addEventListener('keydown', function (event) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    navigate(event.key === 'ArrowLeft' ? -1 : 1);
  });
  stage.addEventListener('pointerenter', function (event) {
    if (event.pointerType !== 'mouse' || !window.matchMedia?.('(hover: hover)').matches) return;
    hovered = true;
    stopRotation();
  });
  stage.addEventListener('pointerleave', function (event) {
    if (event.pointerType !== 'mouse') return;
    hovered = false;
    queueRotation();
  });
  stage.addEventListener('pointerdown', function (event) {
    if (event.isPrimary && event.pointerType !== 'mouse') {
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
      stopRotation();
    }
  });
  stage.addEventListener('pointercancel', function () {
    gesture = null;
    queueRotation();
  });
  stage.addEventListener('pointerup', function (event) {
    if (!gesture || gesture.id !== event.pointerId) return;
    var dx = event.clientX - gesture.x;
    var dy = event.clientY - gesture.y;
    gesture = null;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      lastSwipe = Date.now();
      navigate(dx < 0 ? 1 : -1);
    } else {
      queueRotation();
    }
  });
  stage.addEventListener('dragstart', function (event) { event.preventDefault(); });

  // Close before the event bubbles to the existing order wizard handler.
  orderLinks.forEach(function (link) {
    link.addEventListener('click', function (event) {
      if (link === stage && event.detail && Date.now() - lastSwipe < 300) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      dialog.close();
    });
  });

  window.poslokerShowHomepagePromo = function (fallback) {
    if (attempted || location.hash === '#pilih-paket') return false;
    try {
      if (sessionStorage.getItem(key)) return false;
      if (localStorage.getItem('pl-preferences-v1') === 'allow' && Number(localStorage.getItem('pl-promo-until')) > Date.now()) return false;
    } catch (error) {}
    attempted = true;
    awaitingFirst = true;
    function finish(index) {
      if (!awaitingFirst) return;
      awaitingFirst = false;
      clearTimeout(timer);
      slides.forEach(function (slide) {
        slide.removeEventListener('load', tryOpen);
        slide.removeEventListener('error', tryOpen);
      });
      // Never interrupt another modal, a checkout deep link, or data entry.
      if (location.hash === '#pilih-paket' || document.querySelector('dialog[open]') ||
          document.activeElement?.matches('input,select,textarea,[contenteditable="true"]')) return;
      if (index === -1) { fallback(); return; }
      showSlide(index);
      try { dialog.showModal(); } catch (error) { fallback(); return; }
      close.focus({ preventScroll: true });
      try {
        sessionStorage.setItem(key, '1');
        if (localStorage.getItem('pl-preferences-v1') === 'allow') localStorage.setItem('pl-promo-until', String(Date.now() + 86400000));
      } catch (error) {}
      renderToggle();
      queueRotation();
    }
    // Start one fallback per failure or timeout. Late posters are still eligible.
    var candidate = image;
    function tryOpen(event) {
      if (!awaitingFirst) return;
      var index = slides.findIndex(ready);
      if (index !== -1) return finish(index);
      var next = slides.find(function (slide) { return !slide.hasAttribute('src'); });
      if (!next) {
        if (slides.every(function (slide) { return slide.complete; })) finish(-1);
        return;
      }
      if (event && event.target !== candidate && slides.includes(candidate)) return;
      candidate = next;
      clearTimeout(timer);
      timer = setTimeout(tryOpen, 5000);
      loadSlide(candidate);
    }
    var timer = setTimeout(tryOpen, 5000);
    slides.forEach(function (slide) {
      slide.addEventListener('load', tryOpen);
      slide.addEventListener('error', tryOpen);
    });
    loadSlide(image);
    if (image.complete) tryOpen();
    return true;
  };
}());
