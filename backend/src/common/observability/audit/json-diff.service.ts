import { Injectable } from '@nestjs/common';
import { boundedJson } from '../bounded-json';
import { SensitiveDataSanitizer } from '../sensitive-data-sanitizer';
import { AUDIT_VALUE_MAX_BYTES } from './audit.types';

export type AuditDiff = Record<string, { before: unknown; after: unknown }>;

@Injectable()
export class JsonDiffService {
  constructor(private readonly sanitizer: SensitiveDataSanitizer) {}

  diff(beforeValue: unknown, afterValue: unknown, excludePaths: string[] = []): AuditDiff {
    const before = this.sanitizer.sanitize(beforeValue);
    const after = this.sanitizer.sanitize(afterValue);
    const excluded = new Set(excludePaths.filter((path) => typeof path === 'string' && path));
    const result: AuditDiff = {};
    this.collect(before, after, '', excluded, result);

    const bounded = boundedJson(result, AUDIT_VALUE_MAX_BYTES);
    if (!bounded.truncated) {
      return (bounded.value || {}) as AuditDiff;
    }

    return {
      $truncated: {
        before: null,
        after: `[TRUNCATED DIFF ${bounded.originalBytes} BYTES]`,
      },
    };
  }

  private collect(
    before: unknown,
    after: unknown,
    path: string,
    excluded: Set<string>,
    result: AuditDiff,
  ): void {
    if (this.isExcluded(path, excluded) || this.equal(before, after)) {
      return;
    }

    if (this.isContainer(before) || this.isContainer(after)) {
      const keys = new Set([
        ...this.keys(before),
        ...this.keys(after),
      ]);
      for (const key of keys) {
        const childPath = this.childPath(path, key, Array.isArray(before) || Array.isArray(after));
        this.collect(this.read(before, key), this.read(after, key), childPath, excluded, result);
      }
      return;
    }

    result[path || '$'] = { before, after };
  }

  private isExcluded(path: string, excluded: Set<string>): boolean {
    if (!path) {
      return false;
    }
    return Array.from(excluded).some(
      (excludedPath) => path === excludedPath
        || path.startsWith(`${excludedPath}.`)
        || path.startsWith(`${excludedPath}[`),
    );
  }

  private equal(before: unknown, after: unknown): boolean {
    return Object.is(before, after);
  }

  private isContainer(value: unknown): value is Record<string, unknown> | unknown[] {
    return typeof value === 'object' && value !== null && !(value instanceof Date);
  }

  private keys(value: unknown): string[] {
    if (Array.isArray(value)) {
      return value.map((_item, index) => String(index));
    }
    return this.isContainer(value) ? Object.keys(value) : [];
  }

  private read(value: unknown, key: string): unknown {
    if (!this.isContainer(value)) {
      return undefined;
    }
    return value[key as keyof typeof value];
  }

  private childPath(parent: string, key: string, array: boolean): string {
    if (array && /^\d+$/.test(key)) {
      return `${parent}[${key}]`;
    }
    return parent ? `${parent}.${key}` : key;
  }
}
