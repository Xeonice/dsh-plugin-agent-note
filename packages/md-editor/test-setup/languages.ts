/** Languages as dsh names them, for tests. */
import { Languages } from '../src/client/code-blocks/languages.ts'

export const LANGUAGES = new Languages(['js', 'jsx', 'py', 'sh', 'bash', 'cpp', 'cs', 'yaml'], path =>
  ({ js: 'javascript', jsx: 'javascript', py: 'python', sh: 'shellscript', bash: 'shellscript', cpp: 'cpp', cs: 'csharp', yaml: 'yaml' })[path.split('.').at(-1)!])
