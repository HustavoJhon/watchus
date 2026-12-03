/**
 * Text matching for the local catalog search (and for ranking TMDB results).
 *
 * Goals, in order:
 *   1. Case, accents and punctuation never matter: «la casa de papel»,
 *      «LA CASA DE PAPEL» and «La Casa de Papél» are the same query.
 *   2. Small typos are tolerated («interstelar», «stranger thigs»), but only
 *      on words long enough for a typo to be unambiguous. Short words must
 *      match exactly or as a prefix, so «casa» does not drag in «Cast Away».
 *   3. Every word of the query has to match something; a single loose word
 *      never makes a title relevant on its own.
 *
 * Pure and synchronous: it runs in memory over the cached catalog, with no
 * network request per keystroke.
 */

/** Lowercase, accent-free, punctuation collapsed to single spaces. */
export function normalizeText(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function tokensOf(normalized: string): string[] {
  return normalized ? normalized.split(' ') : []
}

/**
 * How many typos a query word may contain. Short words get none: with three or
 * four letters a single edit already turns one common word into another.
 */
export function allowedTypos(length: number): number {
  if (length <= 4) return 0
  if (length <= 8) return 1
  return 2
}

/**
 * Optimal string alignment distance (Levenshtein plus adjacent transpositions,
 * the most common typo when typing fast). Stops early once `max` is exceeded.
 */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > max) return max + 1
  const rows = a.length + 1
  const cols = b.length + 1
  let prevPrev: number[] = []
  let prev = Array.from({ length: cols }, (_, j) => j)
  for (let i = 1; i < rows; i++) {
    const current = [i]
    let rowMin = i
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let value = Math.min(prev[j] + 1, current[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, prevPrev[j - 2] + 1)
      }
      current.push(value)
      rowMin = Math.min(rowMin, value)
    }
    if (rowMin > max) return max + 1
    prevPrev = prev
    prev = current
  }
  return prev[cols - 1]
}

/**
 * Quality of a single query word against a single title word:
 * 4 exact, 3 prefix, 2 inner substring, 1 typo-tolerant, 0 no match.
 */
function wordQuality(queryWord: string, titleWord: string): number {
  if (queryWord === titleWord) return 4
  if (titleWord.startsWith(queryWord)) return 3
  if (queryWord.length >= 3 && titleWord.includes(queryWord)) return 2
  const typos = allowedTypos(queryWord.length)
  if (typos === 0) return 0
  if (editDistance(queryWord, titleWord, typos) <= typos) return 1
  // Typo while still typing: compare against the title word's prefix too.
  if (titleWord.length > queryWord.length) {
    for (const extra of [0, 1]) {
      const prefix = titleWord.slice(0, queryWord.length + extra)
      if (editDistance(queryWord, prefix, typos) <= typos) return 1
    }
  }
  return 0
}

/** A query normalized once and reused against every title in the catalog. */
export interface PreparedQuery {
  normalized: string
  compact: string
  words: string[]
}

export function prepareQuery(query: string): PreparedQuery {
  const normalized = normalizeText(query)
  return {
    normalized,
    compact: normalized.replace(/ /g, ''),
    words: tokensOf(normalized),
  }
}

/**
 * Relevance of one name for a query: 0 means "not a match". Higher is better:
 *   100 exact name · 90 name starts with the query · 80 the query appears as a
 *   phrase (also ignoring spaces: «spiderman» ~ «Spider-Man») · 40–70 every
 *   word matches, scaled by how cleanly.
 */
export function scoreName(prepared: PreparedQuery, name: string): number {
  if (!prepared.normalized) return 0
  const normalized = normalizeText(name)
  if (!normalized) return 0
  if (normalized === prepared.normalized) return 100
  if (normalized.startsWith(prepared.normalized)) return 90
  if (normalized.includes(prepared.normalized)) return 80
  if (
    prepared.compact.length >= 4 &&
    normalized.replace(/ /g, '').includes(prepared.compact)
  ) {
    return 80
  }

  const titleWords = tokensOf(normalized)
  let total = 0
  for (const queryWord of prepared.words) {
    let best = 0
    for (const titleWord of titleWords) {
      best = Math.max(best, wordQuality(queryWord, titleWord))
      if (best === 4) break
    }
    if (best === 0) return 0
    total += best
  }
  // 40 when every word only matched with a typo, 70 when all were exact.
  return Math.round(40 + (total / prepared.words.length - 1) * 10)
}

/** Best score across a title's names (translated, original…). */
export function scoreNames(
  prepared: PreparedQuery,
  names: Array<string | null | undefined>,
): number {
  let best = 0
  for (const name of names) {
    if (!name) continue
    best = Math.max(best, scoreName(prepared, name))
    if (best === 100) break
  }
  return best
}

/** Convenience for one-off checks; an empty query matches everything. */
export function matchesText(
  query: string,
  names: Array<string | null | undefined>,
): boolean {
  const prepared = prepareQuery(query)
  if (!prepared.normalized) return true
  return scoreNames(prepared, names) > 0
}
