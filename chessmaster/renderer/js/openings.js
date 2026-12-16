let cachedOpenings = null;

export async function loadOpenings() {
  if (cachedOpenings) return cachedOpenings;
  try {
    const response = await fetch('./data/openings.json');
    if (!response.ok) return [];
    const data = await response.json();
    cachedOpenings = Array.isArray(data) ? data : [];
    return cachedOpenings;
  } catch {
    return [];
  }
}

export function findOpening(moveList, openings) {
  if (!Array.isArray(moveList) || moveList.length === 0 || !Array.isArray(openings)) return null;
  let best = null;
  for (const opening of openings) {
    const line = Array.isArray(opening.moves) ? opening.moves : [];
    let matched = 0;
    while (matched < line.length && matched < moveList.length &&
           line[matched] === moveList[matched]) {
      matched += 1;
    }
    if (matched > 0 && (!best || matched > best.matched)) {
      best = { opening, matched, nextMove: line[matched] || null };
    }
  }
  return best;
}
