(function () {
  'use strict';
  const config = window.IGNITE_REGISTRATION;
  const form = document.getElementById('ignite-form');
  if (!form || !config) return;
  const steps = Array.from(form.querySelectorAll('[data-step]'));
  const next = document.getElementById('reg-next');
  const back = document.getElementById('reg-back');
  const error = document.getElementById('reg-error');
  const labels = { name: '성명', company: '회사', email: '회사 이메일', phone: '전화번호', job: '직무', position: '직급' };
  let step = 0;
  let busy = false;
  let captchaReady;
  const startedAt = Date.now();
  const requestId = crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2);

  // Attribution: UTM/gclid from the landing URL. Kept 7 days in this browser so a visitor who
  // clicks an ad and comes back later (without UTM) is still credited to that ad.
  const TRACK_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid'];
  const TRACK_STORE = 'ignite_attribution';
  const TRACK_TTL = 7 * 24 * 60 * 60 * 1000;
  function externalReferrer() {
    try {
      const ref = document.referrer ? new URL(document.referrer) : null;
      return ref && ref.host !== location.host ? ref.origin + ref.pathname : '';
    } catch (e) { return ''; }
  }
  function readAttribution() {
    const params = new URLSearchParams(location.search);
    const fromUrl = {};
    TRACK_KEYS.forEach(key => { const value = (params.get(key) || '').trim(); if (value) fromUrl[key] = value.slice(0, 300); });
    if (Object.keys(fromUrl).length) {
      const fresh = Object.assign(fromUrl, { referrer: externalReferrer(), savedAt: Date.now() });
      try { localStorage.setItem(TRACK_STORE, JSON.stringify(fresh)); } catch (e) {}
      return fresh;
    }
    try {
      const stored = JSON.parse(localStorage.getItem(TRACK_STORE) || 'null');
      if (stored && Date.now() - stored.savedAt < TRACK_TTL) return stored;
    } catch (e) {}
    return { referrer: externalReferrer() };
  }
  const attribution = readAttribution();
  function gaClientId() {
    const match = document.cookie.match(/(?:^|;\s*)_ga=GA\d\.\d\.(\d+\.\d+)/);
    return match ? match[1] : '';
  }

  function showStep(value) {
    step = value;
    steps.forEach((item, index) => { item.hidden = index !== step; });
    back.hidden = step === 0;
    next.textContent = step === 2 ? '참여 신청하기' : '다음 →';
    error.textContent = '';
    document.querySelector('.reg-progress').textContent = (step + 1) + ' / 3 · ' + ['기본 정보', '담당 업무', '신청 확인'][step];
    document.getElementById('reg-progress').value = step + 1;
    if (step === 2) {
      const review = document.getElementById('reg-review');
      review.replaceChildren();
      Object.entries(labels).forEach(([key, label]) => {
        const row = document.createElement('div');
        const dt = document.createElement('dt');
        const dd = document.createElement('dd');
        dt.textContent = label;
        dd.textContent = form.elements[key].value.trim();
        row.append(dt, dd);
        review.append(row);
      });
    }
    steps[step].querySelector('legend').focus({ preventScroll: true });
  }
  function validStep() {
    const inputs = steps[step].querySelectorAll('input,select');
    for (const input of inputs) {
      input.setCustomValidity('');
      if (input.type !== 'checkbox') input.value = input.value.trim();
      if (input.name === 'phone' && !/^01[016789]\d{7,8}$/.test(input.value.replace(/\D/g, ''))) {
        input.setCustomValidity('휴대폰 번호를 확인해 주세요. (예: 010-1234-5678)');
      }
      if (!input.checkValidity()) {
        error.textContent = input.validationMessage;
        input.reportValidity();
        return false;
      }
    }
    return true;
  }
  // Phone: digits only, max 11 digits (010-1234-5678), hyphens added automatically.
  function formatPhone(value) {
    let d = value.replace(/\D/g, '');
    if (/^8210/.test(d)) d = '0' + d.slice(2); // browser autofill "+82 10-…"
    d = d.slice(0, 11);
    if (d.length < 4) return d;
    if (d.length < 8) return d.slice(0, 3) + '-' + d.slice(3);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
  }
  form.addEventListener('input', e => {
    if (e.target.name === 'phone') e.target.value = formatPhone(e.target.value);
    if (e.target.setCustomValidity) e.target.setCustomValidity('');
    error.textContent = '';
  });
  back.addEventListener('click', () => { if (!busy && step > 0) showStep(step - 1); });

  // reCAPTCHA: preload early, never stay stuck after a timeout, retry once automatically.
  const CAPTCHA_TIMEOUT = 20000;
  function withTimeout(promise, ms) {
    let timer;
    return Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms); })
    ]).finally(() => clearTimeout(timer));
  }
  function loadCaptcha() {
    if (window.grecaptcha && typeof window.grecaptcha.execute === 'function') {
      return new Promise(resolve => window.grecaptcha.ready(resolve));
    }
    if (!captchaReady) {
      captchaReady = new Promise((resolve, reject) => {
        const old = document.getElementById('ignite-recaptcha');
        if (old) old.remove();
        const script = document.createElement('script');
        script.id = 'ignite-recaptcha';
        script.src = 'https://www.google.com/recaptcha/api.js?render=' + encodeURIComponent(config.siteKey);
        script.async = true;
        script.onload = () => window.grecaptcha ? window.grecaptcha.ready(resolve) : reject(new Error('load'));
        script.onerror = () => reject(new Error('load'));
        document.head.append(script);
      });
      captchaReady.catch(() => { captchaReady = null; });
    }
    return captchaReady;
  }
  async function getToken() {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await withTimeout(loadCaptcha(), CAPTCHA_TIMEOUT);
        const token = await withTimeout(window.grecaptcha.execute(config.siteKey, { action: 'ignite_register' }), CAPTCHA_TIMEOUT);
        if (token) return token;
      } catch (e) {
        // Drop the stuck promise so the next attempt (or the next click) starts fresh.
        captchaReady = null;
      }
    }
    throw new Error('보안 확인이 지연되고 있습니다. 잠시 후 [참여 신청하기]를 다시 눌러 주세요. 광고 차단 프로그램을 사용 중이면 잠시 꺼 주세요.');
  }
  // Start loading reCAPTCHA as soon as the visitor begins the form, so it is ready by submit.
  form.addEventListener('focusin', () => { loadCaptcha().catch(() => {}); }, { once: true });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy || !validStep()) return;
    if (step < 2) { showStep(step + 1); return; }
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(config.endpoint)) {
      error.textContent = '신청 접수 준비 중입니다. 잠시 후 다시 방문해 주세요.';
      return;
    }
    busy = true;
    next.disabled = back.disabled = true;
    next.textContent = '신청하는 중…';
    let timer;
    try {
      const payload = Object.fromEntries(new FormData(form));
      payload.consent = form.elements.consent.checked;
      payload.eventId = config.eventId;
      payload.consentVersion = config.consentVersion;
      payload.startedAt = startedAt;
      payload.requestId = requestId;
      TRACK_KEYS.forEach(key => { payload[key] = attribution[key] || ''; });
      payload.referrer = attribution.referrer || '';
      payload.gaClientId = gaClientId();
      payload.recaptchaToken = await getToken();
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 30000);
      const response = await fetch(config.endpoint, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload), signal: controller.signal, credentials: 'omit', redirect: 'follow'
      });
      if (!response.ok) throw new Error('접수 서버에 연결하지 못했습니다. 다시 시도해 주세요.');
      const result = await response.json();
      if (!result.ok || result.requestId !== requestId) throw new Error(result.message || '신청을 저장하지 못했습니다. 다시 시도해 주세요.');
      form.hidden = true;
      document.querySelector('.reg-progress').textContent = '신청 완료';
      const success = document.getElementById('reg-success');
      success.hidden = false;
      success.focus();
      // GA4: one event_register per successful registration. Every event sign-up form on
      // selectstar.ai / event.selectstar.ai uses this same name; reports tell them apart by page path.
      // Kept separate from generate_lead, which the selectstar.ai homepage uses for inquiries.
      // Don't also add a GTM tag on 'ignite_registration_complete', or it will count twice.
      if (typeof window.gtag === 'function') {
        window.gtag('event', 'event_register', { form_id: 'ignite-form' });
      }
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ event: 'ignite_registration_complete', event_id: config.eventId });
    } catch (err) {
      error.textContent = err.name === 'AbortError' ? '접수 결과를 확인하지 못했습니다. 다시 신청하면 중복 저장 없이 확인합니다.' : (err instanceof TypeError ? '연결을 확인하고 다시 시도해 주세요. 입력 내용은 유지됩니다.' : err.message);
    } finally {
      clearTimeout(timer);
      busy = false;
      next.disabled = back.disabled = false;
      next.textContent = '참여 신청하기';
    }
  });

  // GTM may insert or remove the fixed ribbon after page load.
  const header = document.querySelector('body > nav');
  let ribbon;
  let frame;
  const observer = new ResizeObserver(schedule);
  if (header) observer.observe(header);
  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      const current = document.getElementById('qe-top');
      if (current !== ribbon) {
        if (ribbon) observer.unobserve(ribbon);
        ribbon = current;
        if (ribbon) observer.observe(ribbon);
      }
      const height = ribbon ? Math.max(0, ribbon.getBoundingClientRect().bottom) : 0;
      document.documentElement.style.setProperty('--ribbon-height', height + 'px');
      document.documentElement.style.setProperty('--ignite-header-height', (header ? header.getBoundingClientRect().height : 0) + 'px');
    });
  }
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', schedule);
  schedule();

  // Landing: open the page at the webinar section (#webinar) unless the URL already has another #anchor.
  const landing = document.getElementById('webinar');
  if (landing && !location.hash) {
    let userMoved = false;
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(type =>
      window.addEventListener(type, () => { userMoved = true; }, { once: true, passive: true }));
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    const jump = () => { if (!userMoved) landing.scrollIntoView({ block: 'start', behavior: 'instant' }); };
    requestAnimationFrame(() => requestAnimationFrame(jump));
    // Re-align once images/fonts/ribbon have settled, only if the visitor hasn't scrolled yet.
    window.addEventListener('load', () => setTimeout(jump, 50), { once: true });
  }
})();
