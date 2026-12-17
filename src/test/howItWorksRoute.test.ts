import { describe, expect, it } from 'vitest';
import { parseRoute } from '../ui/lib/route';

// Base spec Failure 29: a screen name in the wrong case is not a route, so "#/HOW" is not found.

describe('How it works route', () => {
  it('reads "#/HOW" as not found', () => {
    expect(parseRoute('#/HOW')).toEqual({ name: 'notFound' });
  });
});
