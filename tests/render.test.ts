import { describe, expect, it } from 'vitest';
import { repeatedTitle } from '../lib/render';

describe('repeated titles after a page link', () => {
  const title = 'Corca: Collaborative Math Editor';

  it('measures a title the model wrote again after the link', () => {
    expect(repeatedTitle(' Corca: Collaborative Math Editor — a math editor', title)).toBe(1 + title.length);
    expect(repeatedTitle(': corca: collaborative math editor.', title)).toBe(2 + title.length);
  });

  it('leaves other text alone', () => {
    expect(repeatedTitle(' — a math editor', title)).toBe(0);
    expect(repeatedTitle(' Corca is a math editor', title)).toBe(0);
    expect(repeatedTitle(' Doc and more', 'Doc')).toBe(0); // too short to judge
  });
});
