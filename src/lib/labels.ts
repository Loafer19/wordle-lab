import { isUA, NA, NV } from './lang'
import { t } from './i18n'
export const ANSWERS_LABEL = t('Possible answers ({n})', { n: NA })
export const ALLOWED_LABEL = t('All valid guesses ({n})', { n: NV })
export const ANSWERS_HELP = isUA
  ? t('Possible answers: {n} common Ukrainian nouns (nominative singular) that can be the secret word, from the VESUM/Kobza nouns ranked by OpenSubtitles frequency.', { n: NA })
  : `Possible answers: the ${NA} words Wordle can pick as the secret word of the day (common words only).`
export const ALLOWED_HELP = isUA
  ? t('All valid guesses: {n} five-letter Ukrainian word forms from the Kobza dictionary (based on VESUM / brown-uk), without apostrophes. Rarer words can still give more information.', { n: NV })
  : `All valid guesses: all ${NV} words Wordle accepts when you type a guess (includes the ${NA} answers plus 10,657 obscure words like SOARE, SALET, AAHED that are never the answer). Guessing them can still give more information.`
