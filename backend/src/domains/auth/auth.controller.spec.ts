import { PATH_METADATA } from '@nestjs/common/constants';
import { AuthController } from './auth.controller';

describe('AuthController public routes', () => {
  it('does not expose tenant self-registration', () => {
    const prototype = AuthController.prototype as unknown as Record<string, unknown>;
    const paths = Object.getOwnPropertyNames(prototype)
      .filter((name) => name !== 'constructor' && typeof prototype[name] === 'function')
      .map((name) => Reflect.getMetadata(PATH_METADATA, prototype[name] as object))
      .filter((path): path is string => typeof path === 'string');

    expect(paths).not.toContain('register');
    expect(paths).toEqual(expect.arrayContaining(['public-key', 'login', 'refresh', 'logout', 'me']));
  });
});
