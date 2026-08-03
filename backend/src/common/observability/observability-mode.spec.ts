import {
  getObservabilityMode,
  isFullObservabilityMode,
  parseObservabilityMode,
} from './observability-mode';

describe('observability mode', () => {
  it('defaults to basic', () => {
    expect(parseObservabilityMode(undefined)).toBe('basic');
    expect(getObservabilityMode({})).toBe('basic');
  });

  it.each(['basic', 'full'] as const)('accepts %s', (mode) => {
    expect(parseObservabilityMode(mode)).toBe(mode);
  });

  it('rejects unsupported values', () => {
    expect(() => parseObservabilityMode('enabled')).toThrow(/OBSERVABILITY_MODE/);
  });

  it('reports full mode from an explicit environment', () => {
    expect(isFullObservabilityMode({ OBSERVABILITY_MODE: 'full' })).toBe(true);
    expect(isFullObservabilityMode({ OBSERVABILITY_MODE: 'basic' })).toBe(false);
  });
});
