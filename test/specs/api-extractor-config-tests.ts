import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('API Extractor config', () => {
  it('can be read by strict JSON parsers', () => {
    const config = readFileSync('api-extractor.json', 'utf8');

    expect(() => JSON.parse(config)).not.toThrow();
  });
});
