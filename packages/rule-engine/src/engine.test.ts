import { describe, expect, it } from 'vitest';
import { suggest } from './engine';

describe('suggest', () => {
  it('replaces whole table names only', () => {
    expect(suggest('SELECT * FROM vbuk INTO TABLE lt.', { VBUK: 'VBAK' })).toBe(
      'SELECT * FROM vbak INTO TABLE lt.',
    );
    expect(suggest('SELECT * FROM zvbuk.', { VBUK: 'VBAK' })).toBeUndefined();
    expect(suggest('SELECT * FROM vbuk_x.', { VBUK: 'VBAK' })).toBeUndefined();
    expect(suggest('/sap/vbuk', { VBUK: 'VBAK' })).toBeUndefined();
  });

  it('keeps upper case when the source is upper case', () => {
    expect(suggest('FROM VBUK', { VBUK: 'VBAK' })).toBe('FROM VBAK');
  });

  it('matches patterns that start with punctuation right after a word', () => {
    expect(suggest('lv_matnr = iv_matnr+0(18).', { '+0(18)': '' })).toBe('lv_matnr = iv_matnr.');
    expect(suggest('WRITE lv_matnr(18).', { '(18)': '' })).toBe('WRITE lv_matnr.');
  });

  it('applies longer patterns before their parts, whatever the order in the rule', () => {
    expect(suggest('lv_matnr = iv_matnr+0(18).', { '(18)': '', '+0(18)': '' })).toBe('lv_matnr = iv_matnr.');
  });

  it('returns undefined when nothing changes or a pattern is empty', () => {
    expect(suggest('lv_x = 1.', { VBUK: 'VBAK' })).toBeUndefined();
    expect(suggest('lv_x = 1.', { '': 'X' })).toBeUndefined();
  });
});
