export const QUALITY_LABELS = Object.freeze({
  best: 'Bester Zug',
  good: 'Gut',
  inaccuracy: 'Ungenauigkeit',
  mistake: 'Fehler',
  blunder: 'Grober Fehler'
});

export function classifyLoss(lossCentipawns, thresholds) {
  const loss = Math.max(0, Number(lossCentipawns) || 0);
  const inaccuracy = Number(thresholds?.inaccuracy) || 50;
  const mistake = Number(thresholds?.mistake) || 100;
  const blunder = Number(thresholds?.blunder) || 250;
  if (loss >= blunder) return 'blunder';
  if (loss >= mistake) return 'mistake';
  if (loss >= inaccuracy) return 'inaccuracy';
  return loss <= 10 ? 'best' : 'good';
}

export function explainMove({ san, bestSan, loss, quality, playedIsEngineBest }) {
  if (quality === 'best' || playedIsEngineBest) {
    return `${san} ist der beste Zug der Engine.`;
  }
  const lossPawns = (Math.max(0, Number(loss) || 0) / 100).toFixed(2);
  const alternative = bestSan ? ` Die Engine empfiehlt ${bestSan}.` : '';
  switch (quality) {
    case 'inaccuracy':
      return `${san} ist eine Ungenauigkeit und verliert ${lossPawns} Bauern.${alternative}`;
    case 'mistake':
      return `${san} ist ein Fehler mit ${lossPawns} Bauern Bewertungsverlust.${alternative}`;
    case 'blunder':
      return `${san} ist ein grober Fehler mit ${lossPawns} Bauern Bewertungsverlust.${alternative}`;
    default:
      return `${san} ist spielbar, verliert aber ${lossPawns} Bauern gegenüber der Engine.${alternative}`;
  }
}

export function moveLossForMover({ beforeWhiteScore, afterWhiteScore, moverColor, whiteScoreToCentipawns }) {
  const before = whiteScoreToCentipawns(beforeWhiteScore);
  const after = whiteScoreToCentipawns(afterWhiteScore);
  if (moverColor === 'b') return Math.max(0, after - before);
  return Math.max(0, before - after);
}
