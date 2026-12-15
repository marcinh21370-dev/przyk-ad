/** GS1 mod-10 check digit for `body` (all digits except the check digit). */
export function gs1Check(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const d = body.charCodeAt(body.length - 1 - i) - 48;
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10;
}

export function mod10Ok(code: string): boolean {
  return /^\d{2,}$/.test(code) && gs1Check(code.slice(0, -1)) === code.charCodeAt(code.length - 1) - 48;
}

/** UPC-E (8 digits: number system, 6 data, check) → UPC-A, or null. */
export function upcEToA(e: string): string | null {
  if (!/^[01]\d{7}$/.test(e)) return null;
  const [ns, a, b, c, d, f, x, chk] = e;
  let body: string;
  if (x <= '2') body = a + b + x + '0000' + c + d + f;
  else if (x === '3') body = a + b + c + '00000' + d + f;
  else if (x === '4') body = a + b + c + d + '00000' + f;
  else body = a + b + c + d + f + '0000' + x;
  return ns + body + chk;
}

/** 8/12/13/14-digit GTIN with a valid check digit → 14-digit form (D1), else null. */
export function toGtin14(code: string): string | null {
  return /^(\d{8}|\d{12,14})$/.test(code) && mod10Ok(code) ? code.padStart(14, '0') : null;
}

/** Key used for every code lookup (D1, D9). */
export function lookupKey(code: string): string {
  const c = code.trim();
  return toGtin14(c) ?? c.toUpperCase();
}
