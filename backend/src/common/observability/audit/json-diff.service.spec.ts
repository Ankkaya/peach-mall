import { SensitiveDataSanitizer } from '../sensitive-data-sanitizer';
import { JsonDiffService } from './json-diff.service';

describe('JsonDiffService', () => {
  const service = new JsonDiffService(new SensitiveDataSanitizer());

  it('emits changed leaf paths, excludes configured paths and sanitizes first', () => {
    const diff = service.diff(
      { profile: { name: 'Before', password: 'old' }, roles: ['user'], updatedAt: 'a' },
      { profile: { name: 'After', password: 'new' }, roles: ['admin'], updatedAt: 'b' },
      ['updatedAt'],
    );

    expect(diff).toEqual({
      'profile.name': { before: 'Before', after: 'After' },
      'roles[0]': { before: 'user', after: 'admin' },
    });
    expect(JSON.stringify(diff)).not.toContain('old');
    expect(JSON.stringify(diff)).not.toContain('new');
  });

  it('returns an explicit marker when the diff exceeds 16 KiB', () => {
    const diff = service.diff(
      { value: 'a'.repeat(20_000) },
      { value: 'b'.repeat(20_000) },
    );

    expect(diff).toHaveProperty('$truncated');
    expect(Buffer.byteLength(JSON.stringify(diff), 'utf8')).toBeLessThanOrEqual(16 * 1024);
  });
});
