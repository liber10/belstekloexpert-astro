import { attributionFields, attributionKeys, measurementConsent, sanitizeAttribution } from '@/lib/measurement';

const attributionStore = 'bse_attribution_v2';
const measuredLeadsStore = 'bse_measured_leads_v2';
const windowSeconds = 90 * 24 * 60 * 60;
const formSelector = 'form[data-lead-form]';
const config = document.querySelector<HTMLElement>('#analytics-config')?.dataset;
const isProduction = location.hostname === config?.productionHost;
const gtmId = isProduction ? config?.productionGtm : config?.gtm;
const ga4Id = gtmId ? undefined : config?.ga4;
const ymId = Number(config?.ym);
const browser = window as Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  ym?: ((...args: unknown[]) => void) & { a?: IArguments[]; l?: number };
};
let started = false;
let attribution: Record<string, string> = {};
const formsStarted = new WeakSet<HTMLFormElement>();
const invalidForms = new WeakSet<HTMLFormElement>();
const busyForms = new WeakSet<HTMLFormElement>();
const measuredLeads = new Set<string>();

function choice() {
  return document.cookie.split('; ').find((cookie) => cookie.startsWith(`${measurementConsent}=`))
    ?.slice(measurementConsent.length + 1);
}

function loadScript(src: string) {
  if ([...document.scripts].some((script) => script.src === src)) return;
  const script = document.createElement('script');
  script.async = true;
  script.src = src;
  const nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
  if (nonce) script.nonce = nonce;
  document.head.append(script);
}

function layer() {
  return browser.dataLayer ??= [];
}

function googleConsent(action: 'default' | 'update', granted: boolean) {
  browser.gtag ??= function () { layer().push(arguments); };
  const state = granted ? 'granted' : 'denied';
  browser.gtag('consent', action, {
    ad_storage: state,
    ad_user_data: state,
    ad_personalization: 'denied',
    analytics_storage: state,
  });
}

function enableTags() {
  if (started) return;
  started = true;
  if (gtmId && /^GTM-[A-Z0-9]+$/.test(gtmId)) {
    // Google GTM bootstrap, started only after the site's Basic Consent Mode gate.
    googleConsent('default', true);
    layer().push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    loadScript(`https://www.googletagmanager.com/gtm.js?id=${gtmId}`);
  } else if (ga4Id && /^G-[A-Z0-9]+$/.test(ga4Id)) {
    googleConsent('default', true);
    browser.gtag?.('js', new Date());
    browser.gtag?.('config', ga4Id);
    loadScript(`https://www.googletagmanager.com/gtag/js?id=${ga4Id}`);
  }
  if (Number.isSafeInteger(ymId) && ymId > 0) {
    browser.ym ??= function () { (browser.ym!.a ??= []).push(arguments); };
    browser.ym.l = Date.now();
    browser.ym(ymId, 'init', { clickmap: true, trackLinks: true, accurateTrackBounce: true, webvisor: true });
    loadScript('https://mc.yandex.ru/metrika/tag.js');
  }
}

function track(event: string, params: Record<string, unknown> = {}) {
  if (choice() !== 'granted') return;
  if (gtmId) layer().push({ event, ...params });
  if (ga4Id) browser.gtag?.('event', event, params);
  if (ymId > 0) browser.ym?.(ymId, 'reachGoal', event, params);
}

function refreshAttribution() {
  const now = Date.now();
  let saved: { expires?: number; fields?: Record<string, string> } = {};
  try { saved = JSON.parse(localStorage.getItem(attributionStore) || '{}') || {}; } catch {}
  const previous = saved.expires && saved.expires > now ? saved.fields ?? {} : attribution;
  const params = new URLSearchParams(location.search);
  const campaign = sanitizeAttribution(Object.fromEntries(
    attributionKeys.map((key) => [key, params.get(key) ?? '']),
  ), location.origin, true);
  const campaignFields = Object.keys(campaign).length ? campaign : previous;
  attribution = sanitizeAttribution({
    ...campaignFields,
    landing_url: previous.landing_url || location.href,
    referrer: campaignFields === previous ? previous.referrer || document.referrer : document.referrer,
  }, location.origin, true);
  try {
    localStorage.setItem(attributionStore, JSON.stringify({
      expires: saved.expires && saved.expires > now ? saved.expires : now + windowSeconds * 1000,
      fields: attribution,
    }));
  } catch {}
}

function measurementPage() {
  const consent = choice();
  const banner = document.querySelector<HTMLElement>('[data-cookie-consent]');
  if (banner) banner.hidden = consent === 'granted' || consent === 'denied';
  const receipt = document.querySelector<HTMLElement>('[data-lead-receipt]');
  const leadId = receipt?.dataset.leadReceipt;
  const serviceType = receipt?.dataset.serviceType;
  receipt?.remove();
  if (consent !== 'granted') {
    attribution = {};
    return;
  }
  refreshAttribution();
  enableTags();
  if (!leadId || !serviceType || !gtmId) return;

  const report = () => {
    if (choice() !== 'granted' || measuredLeads.has(leadId)) return;
    measuredLeads.add(leadId);
    try {
      const ids: string[] = JSON.parse(localStorage.getItem(measuredLeadsStore) || '[]');
      if (ids.includes(leadId)) return;
      localStorage.setItem(measuredLeadsStore, JSON.stringify([...ids.slice(-29), leadId]));
    } catch {}
    layer().push({
      event: 'generate_lead', lead_id: leadId, transaction_id: leadId,
      lead_source: 'website', service_type: serviceType,
    });
  };
  if (navigator.locks) void navigator.locks.request('bse-website-conversion', report).catch(report);
  else report();
}

function saveChoice(granted: boolean) {
  document.cookie = `${measurementConsent}=${granted ? 'granted' : 'denied'}; Path=/; SameSite=Lax; Max-Age=${windowSeconds}${location.protocol === 'https:' ? '; Secure' : ''}`;
  if (!granted) {
    try { localStorage.removeItem(attributionStore); } catch {}
    if (started) {
      if (browser.gtag) googleConsent('update', false);
      location.reload();
      return;
    }
  }
  measurementPage();
}

// Earlier consent covered analytics only. Preserve refusals and request fresh permission for Ads.
try {
  if (!choice() && JSON.parse(localStorage.getItem('bse_cookie_consent_v1') || 'null')?.analytics === false) {
    saveChoice(false);
  }
  localStorage.removeItem('bse_cookie_consent_v1');
  localStorage.removeItem('belstekloexpert_utm');
} catch {}

measurementPage();
document.addEventListener('astro:page-load', measurementPage);
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  if (started && choice() !== 'granted') location.reload();
  else measurementPage();
});
function formOf(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLFormElement>(formSelector) : null;
}

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  if (event.target.closest('[data-cookie-accept], [data-cookie-reject]')) {
    saveChoice(Boolean(event.target.closest('[data-cookie-accept]')));
    return;
  }
  const target = event.target.closest<HTMLElement>('a, [data-event]');
  if (!target) return;
  const href = target.getAttribute('href') ?? '';
  const name = href.startsWith('tel:') ? 'click_phone'
    : /^(https:\/\/t\.me\/|tg:)/i.test(href) ? 'click_telegram'
    : /^(viber:|https:\/\/(?:www\.)?viber\.com\/)/i.test(href) ? 'click_viber'
    : target.dataset.event;
  if (name && name !== 'generate_lead') track(name);
});
window.addEventListener('bse:cookie-settings', () => {
  const banner = document.querySelector<HTMLElement>('[data-cookie-consent]');
  if (banner) banner.hidden = false;
});
document.addEventListener('input', (event) => {
  const form = formOf(event.target);
  if (!form || formsStarted.has(form) || choice() !== 'granted') return;
  formsStarted.add(form);
  track('form_start');
});
document.addEventListener('invalid', (event) => {
  const form = formOf(event.target);
  if (!form || invalidForms.has(form)) return;
  invalidForms.add(form);
  setTimeout(() => invalidForms.delete(form), 0);
  track('form_error', { error_type: 'validation' });
}, true);
document.addEventListener('bse:form-error', () => track('form_error', { error_type: 'submission' }));
document.addEventListener('change', (event) => {
  if (event.target instanceof HTMLInputElement && event.target.type === 'file' && event.target.files?.length) {
    track('photo_select', { photo_count: event.target.files.length });
  }
});

document.addEventListener('submit', async (event) => {
  const form = formOf(event.target);
  if (!form || event.defaultPrevented) return;
  if (busyForms.has(form)) {
    event.preventDefault();
    return;
  }
  const id = form.querySelector<HTMLInputElement>('[data-submission-id]');
  if (id && !id.value) id.value = crypto.randomUUID?.() ?? `web_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const allowed = choice() === 'granted';
  for (const key of [...attributionFields, 'page_url']) {
    const field = form.elements.namedItem(key);
    if (field instanceof HTMLInputElement) {
      field.value = allowed ? key === 'page_url' ? location.origin + location.pathname : attribution[key] ?? '' : '';
    }
  }

  const phone = form.querySelector<HTMLInputElement>('[name="phone"]');
  const status = form.querySelector<HTMLElement>('[data-form-status]');
  if ((phone?.value.replace(/\D/g, '').length ?? 0) < 9) {
    event.preventDefault();
    if (status) status.textContent = 'Укажите телефон, чтобы мастер смог связаться с вами.';
    phone?.focus();
    track('form_error', { error_type: 'validation' });
    return;
  }

  const submitEvent = form.dataset.submitEvent;
  if (submitEvent) track(submitEvent);
  if (form.matches('[data-photo-compress-form]')) return;

  event.preventDefault();
  busyForms.add(form);
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button) button.disabled = true;
  let navigating = false;
  try {
    const response = await fetch(form.action, {
      method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok !== true) throw new Error('Lead submission failed');
    if (id) id.value = '';
    navigating = true;
    location.assign('/spasibo/');
  } catch {
    if (status) status.textContent = 'Не удалось отправить заявку. Попробуйте ещё раз или позвоните нам.';
    track('form_error', { error_type: 'submission' });
  } finally {
    if (!navigating) {
      busyForms.delete(form);
      if (button) button.disabled = false;
    }
  }
}, true);

window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  document.querySelectorAll<HTMLFormElement>(formSelector).forEach((form) => {
    busyForms.delete(form);
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (button) button.disabled = false;
  });
});
