import { BoundedJsonResult } from './request-context.types';
import { sanitizeSensitiveData } from './sensitive-data-sanitizer';

interface TruncatedValue {
  truncated: true;
  preview: string;
}

function byteLength(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

function buildTruncatedValue(serialized: string, maxBytes: number): {
  text?: string;
  value?: unknown;
} {
  const characters = Array.from(serialized);
  let low = 0;
  let high = characters.length;
  let best: { text: string; value: TruncatedValue } | undefined;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const value: TruncatedValue = {
      truncated: true,
      preview: characters.slice(0, middle).join(''),
    };
    const text = JSON.stringify(value);

    if (byteLength(text) <= maxBytes) {
      best = { text, value };
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  if (best) {
    return best;
  }
  if (maxBytes >= byteLength('null')) {
    return { text: 'null', value: null };
  }
  return {};
}

export function boundedJson(value: unknown, maxBytes: number): BoundedJsonResult {
  if (!Number.isInteger(maxBytes) || maxBytes <= 0) {
    throw new RangeError('maxBytes must be a positive integer');
  }

  const safeValue = sanitizeSensitiveData(value);
  const serialized = JSON.stringify(safeValue);
  if (serialized === undefined) {
    return {
      value: safeValue,
      truncated: false,
      originalBytes: 0,
    };
  }

  const originalBytes = byteLength(serialized);
  if (originalBytes <= maxBytes) {
    return {
      text: serialized,
      value: safeValue,
      truncated: false,
      originalBytes,
    };
  }

  return {
    ...buildTruncatedValue(serialized, maxBytes),
    truncated: true,
    originalBytes,
  };
}
