import { describe, expect, it } from 'vitest';
import { validatePercentile } from '../lib/scoring';

describe('percentile validation', () => {
  it('accepts percentile targets with up to two decimal places', () => {
    expect(validatePercentile(99.99)).toBeNull();
    expect(validatePercentile(95.5)).toBeNull();
    expect(validatePercentile(100)).toBeNull();
  });

  it('rejects values with more than two decimal places instead of rounding them', () => {
    expect(validatePercentile(99.999)).toBe('Percentile must use no more than two decimal places.');
    expect(validatePercentile(0.001)).toBe('Percentile must use no more than two decimal places.');
  });
});
