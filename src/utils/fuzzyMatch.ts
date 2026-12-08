const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;
// Syllables per initial consonant: 21 medial vowels x 28 finals.
const SYLLABLES_PER_INITIAL = 588;
const INITIALS = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";

export interface FuzzyMatch {
  score: number;
  /** UTF-16 indices into the original text, ascending, for highlighting. */
  indices: number[];
}

function initialOf(ch: string): string | null {
  const code = ch.charCodeAt(0);
  if (code < HANGUL_FIRST || code > HANGUL_LAST) return null;
  return INITIALS[Math.floor((code - HANGUL_FIRST) / SYLLABLES_PER_INITIAL)];
}

// Lowercase one code point at a time so indices stay aligned with the original
// text: `toLowerCase` on the whole string can change its length (`İ` → `i̇`).
function fold(text: string): string {
  let out = "";
  for (const ch of text) {
    const lower = ch.toLowerCase();
    out += lower.length === ch.length ? lower : ch;
  }
  return out;
}

function isWordStart(text: string, index: number): boolean {
  if (index === 0) return true;
  const prev = text[index - 1];
  return /[\s\-_/.,:;()[\]{}'"#]/.test(prev);
}

function charMatches(queryChar: string, textChar: string): boolean {
  if (queryChar === textChar) return true;
  // A bare initial consonant (`ㅎ`) matches any syllable that begins with it,
  // so `ㅎㅇ` finds 회의 the way Korean users search by 초성.
  return INITIALS.includes(queryChar) && initialOf(textChar) === queryChar;
}

/**
 * Scores `text` against `query` as a case-insensitive subsequence. A
 * contiguous substring always outranks a scattered match, and a prefix
 * outranks a later substring. Whitespace in the query is ignored. Returns
 * null when some query character cannot be matched in order.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  // Only the query is normalized: the text keeps its own code units so the
  // indices point into it. Titles typed on Windows are already composed.
  const q = fold(query.normalize("NFC")).replace(/\s+/g, "");
  if (!q) return { score: 0, indices: [] };
  const t = fold(text);

  const substring = t.indexOf(q);
  if (substring >= 0) {
    const indices = Array.from({ length: q.length }, (_, i) => substring + i);
    let score = 2000 - Math.min(substring, 500);
    if (substring === 0) score += 500;
    else if (isWordStart(t, substring)) score += 200;
    if (q.length === t.length) score += 500;
    return { score, indices };
  }

  const indices: number[] = [];
  let score = 0;
  let ti = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const qc = q[qi];
    let found = -1;
    for (; ti < t.length; ti++) {
      if (charMatches(qc, t[ti])) {
        found = ti;
        break;
      }
    }
    if (found < 0) return null;
    const prev = indices.length > 0 ? indices[indices.length - 1] : -1;
    score += 10;
    if (prev >= 0 && found === prev + 1) score += 15;
    if (isWordStart(t, found)) score += 10;
    if (prev >= 0) score -= Math.min(found - prev - 1, 20);
    else score -= Math.min(found, 20);
    indices.push(found);
    ti = found + 1;
  }
  return { score, indices };
}
