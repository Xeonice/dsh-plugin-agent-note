/** The copy of the page as dsh gives it out: with its values in place, and the key itself where there is none. */
import { en, zh, type Translate } from '../src/client/locales.ts'

const speaking = (copy: Partial<Record<string, string>>): Translate => (key, params = {}) => (copy[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))

export const speak = { zh: speaking(zh), en: speaking(en) }
