export const measurementConsent = 'bse_measurement_v2';
export const attributionKeys = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
  'gclid', 'gbraid', 'wbraid', 'yclid', 'fbclid',
] as const;

export const attributionFields = [...attributionKeys, 'landing_url', 'referrer'] as const;

export function sanitizeAttribution(fields: Record<string, string>, origin: string, allowed: boolean) {
  const clean: Record<string, string> = {};
  if (!allowed) return clean;

  for (const key of attributionKeys) {
    const value = fields[key]?.trim().slice(0, 255);
    if (!value) continue;
    if (key.startsWith('utm_') || /^[A-Za-z0-9._~-]+$/.test(value)) clean[key] = value;
  }

  for (const key of ['landing_url', 'page_url', 'referrer']) {
    try {
      const url = new URL(fields[key]);
      if (!['http:', 'https:'].includes(url.protocol)) continue;
      if (key === 'referrer') clean[key] = url.origin;
      else if (url.origin === origin) clean[key] = url.origin + url.pathname;
    } catch {
      // Optional attribution must never prevent the lead from being saved.
    }
  }
  return clean;
}

export function measurementService(fields: Record<string, string>, photoCount: number) {
  const service = `${fields.service || ''} ${fields.glass_type || ''}`.toLowerCase();
  if (/юрлиц|автопарк/.test(service)) return 'fleet';
  if (service.includes('скол')) return 'chip_repair';
  if (service.includes('трещин')) return 'crack_repair';
  if (service.includes('лобов')) return 'windshield';
  if (service.includes('боков')) return 'side_glass';
  if (service.includes('задн')) return 'rear_glass';
  return photoCount ? 'photo_estimate' : 'general';
}
