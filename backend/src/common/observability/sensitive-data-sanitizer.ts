import { Injectable } from '@nestjs/common';

const REDACTED = '[REDACTED]';
const CIRCULAR = '[Circular]';
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/g;

const SENSITIVE_FIELD_MARKERS = [
  'password',
  'passwd',
  'pwd',
  'token',
  'secret',
  'credential',
  'apikey',
  'accesskey',
  'privatekey',
  'certificate',
  'authorization',
  'cookie',
  'setcookie',
  'signature',
  'signedurl',
  'bankaccount',
  'bankcard',
  'cardnumber',
  'creditcard',
  'idcard',
  'identitynumber',
  'passportnumber',
  'socialsecuritynumber',
  'filecontent',
  'binarycontent',
] as const;

function normalizeFieldName(fieldName: string): string {
  return fieldName.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function configuredSensitiveFields(): string[] {
  return (process.env.LOG_SENSITIVE_FIELDS || '')
    .split(',')
    .map((field) => normalizeFieldName(field.trim()))
    .filter(Boolean);
}

function isSensitiveField(fieldName: string): boolean {
  const normalized = normalizeFieldName(fieldName);
  const markers: readonly string[] = [
    ...SENSITIVE_FIELD_MARKERS,
    ...configuredSensitiveFields(),
  ];

  return markers.some((marker) => normalized.includes(marker));
}

function sanitizeString(value: string): string {
  return value.replace(CONTROL_CHARACTERS, '');
}

function sanitizeValue(value: unknown, ancestors: WeakSet<object>): unknown {
  if (value === null || value === undefined || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    return sanitizeString(value);
  }
  if (typeof value === 'bigint') {
    return value.toString(10);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : value.toString();
  }
  if (typeof value === 'symbol') {
    return value.toString();
  }
  if (typeof value === 'function') {
    return `[Function${value.name ? `: ${value.name}` : ''}]`;
  }
  if (Buffer.isBuffer(value)) {
    return { type: 'Buffer', length: value.length };
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  }
  if (value instanceof RegExp) {
    return value.toString();
  }
  if (ArrayBuffer.isView(value)) {
    return { type: value.constructor.name, length: value.byteLength };
  }
  if (value instanceof ArrayBuffer) {
    return { type: 'ArrayBuffer', length: value.byteLength };
  }
  if (ancestors.has(value)) {
    return CIRCULAR;
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeValue(item, ancestors));
    }
    if (value instanceof Set) {
      return Array.from(value, (item) => sanitizeValue(item, ancestors));
    }
    if (value instanceof Map) {
      const result: Record<string, unknown> = {};
      for (const [key, item] of value.entries()) {
        const fieldName = String(key);
        const safeFieldName = sanitizeString(fieldName);
        result[safeFieldName] = isSensitiveField(fieldName)
          ? REDACTED
          : sanitizeValue(item, ancestors);
      }
      return result;
    }

    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(source)) {
      const safeKey = sanitizeString(key);
      if (isSensitiveField(key)) {
        result[safeKey] = REDACTED;
        continue;
      }

      try {
        result[safeKey] = sanitizeValue(source[key], ancestors);
      } catch {
        result[safeKey] = '[Unserializable]';
      }
    }

    if (value instanceof Error) {
      result.name = sanitizeString(value.name);
      result.message = sanitizeString(value.message);
      if (value.stack) {
        result.stack = sanitizeString(value.stack);
      }
    }

    return result;
  } finally {
    ancestors.delete(value);
  }
}

export function sanitizeSensitiveData(value: unknown): unknown {
  return sanitizeValue(value, new WeakSet<object>());
}

@Injectable()
export class SensitiveDataSanitizer {
  sanitize(value: unknown): unknown {
    return sanitizeSensitiveData(value);
  }
}
