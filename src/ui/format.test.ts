import { describe, expect, it } from 'vitest';
import { getBoard } from '../boards';
import { money } from './format';

describe('dinero', () => {
  const B = getBoard('oro-negro');
  it('lleva siempre separador de miles, también en las cifras de cuatro', () => {
    expect(money(B, 1500, 'es')).toBe('$1.500');
    expect(money(B, 1500, 'en')).toBe('$1,500');
    expect(money(B, 1500, 'de')).toBe('$1.500');
    expect(money(B, 1500, 'pt')).toMatch(/^\$1\s500$/);
    expect(money(B, 1234567, 'es')).toBe('$1.234.567');
    expect(money(B, 500, 'es')).toBe('$500');
    expect(money(B, -2000, 'es')).toBe('$-2.000');
  });
});
