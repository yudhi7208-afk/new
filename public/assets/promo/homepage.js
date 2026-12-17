(function () {
  'use strict';
  var dialog = document.getElementById('pl-homepage-promo');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  var stage = dialog.querySelector('.pl-promo-stage');
  var cta = dialog.querySelector('.pl-promo-cta');
  var orderLinks = [stage, cta];
  var slides = Array.from(stage.querySelectorAll('img'));
  var image = slides[0];
  var close = dialog.querySelector('.pl-promo-close');
  var status = dialog.querySelector('.pl-promo-status');
  var toggle = dialog.querySelector('.pl-promo-toggle');
  var reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  var saveData = navigator.connection?.saveData;
  var autoplay = !reducedMotion?.matches && !saveData;
  var rotationTimer;
  var hovered = false;
  var key = 'posloker-homepage-promo-seen-v2';
  var attempted = false;
  var active = 0;
  var pendingStep = 0;
  var gesture = null;
  var lastSwipe = 0;

  function loadSlide(slide) {
    if (slide.hasAttribute('src')) return;
    var preload = slide === image && document.getElementById('pl-promo-preload');
    if (preload && preload.imageSrcset && preload.getAttribute('href') === slide.dataset.src) {
      slide.sizes = preload.imageSizes;
      slide.srcset = preload.imageSrcset;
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
    orderLinks.forEach(function (link) {
      link.dataset.orderService = tutoring ? 'les-privat' : 'loker';
      link.href = tutoring ? '/?service=les-privat#pilih-paket' : '/#pilih-paket';
    });
    cta.textContent = tutoring ? 'Lihat Paket Promosi Les Privat →' : 'Lihat Paket Kota →';
    status.textContent = (active + 1) + ' / ' + slides.length;
  }

  function stopRotation() {
    clearTimeout(rotationTimer);
    rotationTimer = undefined;
  }

  function canRotate() {
    return dialog.open && autoplay && !document.hidden && !gesture && !hovered &&
      nextReady(1) !== -1;
  }

  function queueRotation() {
    stopRotation();
    if (!canRotate()) return;
    rotationTimer = setTimeout(function () {
      rotationTimer = undefined;
      if (!canRotate()) return;
      showSlide(nextReady(1));
      queueRotation();
    }, 4000);
  }

  function renderToggle() {
    toggle.textContent = autoplay ? 'Jeda' : 'Putar';
    toggle.setAttribute('aria-label', autoplay ? 'Jeda slide otomatis' : 'Putar slide otomatis');
    status.setAttribute('aria-live', autoplay ? 'off' : 'polite');
  }

  function navigate(step) {
    // With autoplay disabled, start loading alternatives on the first manual action.
    slides.forEach(loadSlide);
    var index = nextReady(step);
    pendingStep = index === -1 ? step : 0;
    if (index !== -1) showSlide(index);
    queueRotation();
  }

  toggle.addEventListener('click', function () {
    autoplay = !autoplay;
    if (autoplay) slides.forEach(loadSlide);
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
      if (pendingStep) navigate(pendingStep);
      else if (rotationTimer === undefined) queueRotation();
    });
  });
  document.addEventListener('visibilitychange', queueRotation);
  dialog.addEventListener('close', stopRotation);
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
    var settled = false;
    function finish(index) {
      if (settled) return;
      settled = true;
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
      if (autoplay) slides.forEach(loadSlide);
      queueRotation();
    }
    // Give the lead poster priority. After a failure or 5s, race all remaining
    // posters; a late lead poster can still join subsequent rotations.
    function tryOpen() {
      if (settled) return;
      if (ready(image)) return finish(0);
      slides.forEach(loadSlide);
      var index = slides.findIndex(ready);
      if (index !== -1 || slides.every(function (slide) { return slide.complete; })) finish(index);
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
