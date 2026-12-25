/** The languages of code blocks: what dsh can colour, how people call it, and how a fence says it. */
import { languageOf } from '../markdown/fences.ts'

export interface Language {
  /** dsh's name for it, which its highlighter takes. */
  readonly id: string
  /** For people. */
  readonly name: string
  /** What the menu writes behind the fence. */
  readonly word: string
  /** Everything that means it behind a fence, in lower case. The first ones are its file extensions. */
  readonly words: readonly string[]
}

/** Names that are more than the id with a capital letter. */
const NAMES: Partial<Record<string, string>> = {
  asciidoc: 'AsciiDoc', bat: 'Batch', bibtex: 'BibTeX', cmake: 'CMake', cpp: 'C++', csharp: 'C#', css: 'CSS', csv: 'CSV', dotenv: '.env', fsharp: 'F#',
  graphql: 'GraphQL', hcl: 'Terraform (HCL)', html: 'HTML', http: 'HTTP', ini: 'INI', javascript: 'JavaScript', json: 'JSON', latex: 'LaTeX', make: 'Makefile', mdx: 'MDX',
  php: 'PHP', powershell: 'PowerShell', proto: 'Protocol Buffers', rst: 'reStructuredText', scss: 'SCSS', shellscript: 'Shell', sql: 'SQL', 'system-verilog': 'SystemVerilog',
  toml: 'TOML', typescript: 'TypeScript', vb: 'Visual Basic', xml: 'XML', yaml: 'YAML',
}

/** Where the id is dsh's own word, the one that others, such as GitHub, know as well. */
const WORDS: Partial<Record<string, string>> = { shellscript: 'bash', 'system-verilog': 'systemverilog', vb: 'vbnet' }

/** What people write besides ids and file extensions. */
const ALSO: Partial<Record<string, readonly string[]>> = {
  bat: ['batch', 'dos'], cpp: ['c++'], csharp: ['c#'], fsharp: ['f#'], go: ['golang'], hcl: ['terraform'], javascript: ['node', 'nodejs'], json: ['json5'],
  powershell: ['ps', 'posh', 'pwsh'], proto: ['protobuf'], python: ['py3', 'python3'], rst: ['restructuredtext'],
  shellscript: ['shell', 'console', 'shell-session', 'terminal'], sql: ['mysql', 'pgsql', 'postgres', 'postgresql'],
}

/** Behind a fence, these say that there is nothing to colour. */
const PLAIN = new Set(['', 'none', 'plain', 'plaintext', 'text', 'txt'])

/** @param extensions what dsh can colour by the ending of a file name, and `languageOf` what each of them is. */
export class Languages {
  /** By name. */
  readonly all: readonly Language[]
  readonly #byWord = new Map<string, Language>()

  constructor(extensions: readonly string[], languageOf: (path: string) => string | undefined) {
    const endings = Map.groupBy(extensions, extension => languageOf(`file.${extension}`) ?? '')
    endings.delete('')
    this.all = [...endings].map(([id, own]): Language => {
      const word = WORDS[id] ?? id
      return { id, name: NAMES[id] ?? id[0]!.toUpperCase() + id.slice(1), word, words: [...new Set([...own, word, id, ...ALSO[id] ?? []])] }
    }).sort((a, b) => a.name.localeCompare(b.name, 'en'))
    for (const language of this.all) for (const word of language.words) this.#byWord.set(word, language)
  }

  /** What the info string of a block says: a language, `plain`, or undefined for one dsh cannot colour. */
  of(info: string | null | undefined): Language | 'plain' | undefined {
    const word = languageOf(info ?? '').toLowerCase()
    return PLAIN.has(word) ? 'plain' : this.#byWord.get(word)
  }

  /** Those that go by a name that starts with `query`, and then those that only have it somewhere. */
  find(query: string): readonly Language[] {
    const asked = query.trim().toLowerCase()
    const rank = ({ name, words }: Language): number => {
      const names = [name.toLowerCase(), ...words]
      return names.includes(asked) ? 0 : names.some(word => word.startsWith(asked)) ? 1 : names.some(word => word.includes(asked)) ? 2 : 3
    }
    return this.all.filter(language => rank(language) < 3).sort((a, b) => rank(a) - rank(b))
  }
}
