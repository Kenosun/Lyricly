export function synchronizeTranslation(
  originalWords: any[],
  translationString: string,
): any[] {
  const translatedWords = translationString.trim().split(/\s+/).filter(Boolean);
  if (translatedWords.length === 0) return [];
  if (originalWords.length === 0) {
    return translatedWords.map((w) => ({ c: w, o: 0 }));
  }

  const origCount = originalWords.length;
  const transCount = translatedWords.length;

  return translatedWords.map((word, idx) => {
    // map translation index directly onto original word index scale
    const targetIdx = (idx / (transCount - 1 || 1)) * (origCount - 1);
    const lowerIdx = Math.floor(targetIdx);
    const upperIdx = Math.ceil(targetIdx);
    const weight = targetIdx - lowerIdx;

    const lowerTime = originalWords[lowerIdx].o;
    const upperTime = originalWords[upperIdx]?.o ?? lowerTime;

    // linear interpolation between closest original start timestamps
    const calculatedOffset = lowerTime + weight * (upperTime - lowerTime);

    return {
      c: word,
      o: Number(calculatedOffset.toFixed(3)),
    };
  });
}
