import { ValidationError } from '@arasaka/core';
import { describe, expect, it } from 'vitest';
import { parseDuration } from '../../src/discord/commands/duration';

describe('parseDuration', () => {
  it.each([
    ['30s', 30_000],
    ['10m', 600_000],
    ['2h', 7_200_000],
    ['7d', 604_800_000],
    ['1w', 604_800_000],
    ['1h30m', 5_400_000],
    [' 5M ', 300_000],
  ])('convertit %s', (input, expected) => {
    expect(parseDuration(input)).toBe(expected);
  });

  it.each(['0', '-5m', 'abc', '', '10', '5x', '0m', '1.5h'])('refuse %j', (input) => {
    expect(() => parseDuration(input)).toThrow(ValidationError);
  });
});
