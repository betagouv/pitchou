const CUT_MARK = "(...)";

/** Largest count in [0, max] accepted by `fits`, which must accept every count below it. */
function largestFitting(max: number, fits: (count: number) => boolean): number {
  let low = 0;
  let high = max;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * « Project name 001 » when it fits, otherwise « Project (...) 001 » with as many whole words as
 * possible. A first word too long to fit is cut between two characters.
 */
export function truncateTitle(
  name: string,
  number: string,
  fits: (text: string) => boolean,
): string {
  const full = `${name} ${number}`;
  if (fits(full)) return full;

  // The non-breaking space keeps the number on the same line as the cut mark.
  const cut = (start: string) => `${start ? `${start} ` : ""}${CUT_MARK}\u00A0${number}`;

  const wordEnds = [...name.matchAll(/\S+/gu)].map(({ index, 0: word }) => index + word.length);
  const words = (count: number) => cut(name.slice(0, wordEnds[count - 1] ?? 0));
  const wordCount = largestFitting(wordEnds.length, (count) => fits(words(count)));
  if (wordCount > 0) return words(wordCount);

  const characters = Array.from(name.trimStart());
  const start = (count: number) => cut(characters.slice(0, count).join(""));
  return start(largestFitting(characters.length, (count) => fits(start(count))));
}
