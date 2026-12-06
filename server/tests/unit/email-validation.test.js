import { describe, expect, it } from 'vitest';

import { isValidEmailFormat } from '../../services/email-validation.js';

describe('email format validation', () => {
  it.each([
    'user@example.com',
    'first.last@example.co.uk',
    'a@..b',
    'a@b..c',
    '.@...',
    'a@b..',
    'é@例.测试',
  ])('accepts previously valid email %j', (email) => {
    expect(isValidEmailFormat(email)).toBe(true);
  });

  it.each([
    '',
    '@example.com',
    'user@example',
    'user@.com',
    'user@example.',
    'user@@example.com',
    'user@ex ample.com',
    'user@example.\ncom',
    'user@example.\u00a0com',
    'user@' + '.'.repeat(10000) + '@',
  ])('rejects invalid email %j', (email) => {
    expect(isValidEmailFormat(email)).toBe(false);
  });
});
