import { describe, expect, it } from 'vitest';
import { checkQty, evaluate, toDecimal, isExpression, isCountable } from '../../src/core/qty';

const val = (e: string) => toDecimal(evaluate(e));

describe('AK-4 calculator (KAL-1)', () => {
  it('evaluates exactly', () => {
    expect(val('12*24+7')).toBe('295');
    expect(val('0,1+0,2')).toBe('0.3');
    expect(val('1/3*3')).toBe('1');
    expect(val('(3+2)*1,5')).toBe('7.5');
    expect(val('12×24+7')).toBe('295');
    expect(val('10÷4')).toBe('2.5');
    expect(val('2*(3+(4−1))')).toBe('12');
  });
  it('7/2 szt. in an exact method is an error', () => {
    expect(checkQty('7/2', 'szt')).toEqual({ error: 'Ułamek przy sztukach' });
    expect(checkQty('7/2', 'kg')).toEqual({ value: '3.5', needsConfirm: false });
  });
  it('errors without eval', () => {
    expect(checkQty('1/0', 'szt').error).toBe('Dzielenie przez zero');
    expect(checkQty('2*', 'szt').error).toBeTruthy();
    expect(checkQty('alert(1)', 'szt').error).toBeTruthy();
    expect(checkQty('(1+2', 'szt').error).toBe('Brak nawiasu zamykającego');
    expect(checkQty('', 'szt').error).toBe('Wpisz ilość');
    expect(checkQty('10/3', 'kg').error).toMatch(/skończonego/);
    expect(checkQty('1-2', 'szt').error).toBe('Ilość ujemna');
  });
  it('SKN-3: more than 1 000 000 needs confirmation', () => {
    expect(checkQty('1000000', 'szt')).toEqual({ value: '1000000', needsConfirm: false });
    expect(checkQty('5901234123457', 'szt')).toEqual({ value: '5901234123457', needsConfirm: true });
  });
  it('helpers', () => {
    expect(isExpression('12')).toBe(false);
    expect(isExpression('12*2')).toBe(true);
    expect(isCountable('szt.')).toBe(true);
    expect(isCountable('kg')).toBe(false);
    expect(val('0,125+0,875')).toBe('1');
  });
});
