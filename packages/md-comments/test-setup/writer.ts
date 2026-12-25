/** Another dsh for the tests: a process of its own that comments on a file as often as it is told. */
import { Comments } from '../src/host/disk/comments.ts'

const [memory, root, file, name, count] = process.argv.slice(2) as [string, string, string, string, string]
const comments = new Comments(memory, (error) => { throw error })
for (let index = 0; index < Number(count); index += 1) await comments.change(file, root, { kind: 'add', text: `${name} ${index}` })
