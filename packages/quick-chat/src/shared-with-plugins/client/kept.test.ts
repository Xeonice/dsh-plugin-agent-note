/** What the user has begun goes with a message about anything, and is gone once a conversation has that. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dsh } from '../../../test-setup/dsh.ts'
import type { AddedFile, Picture } from './outgoing.ts'
import { deliver } from '../../client/sending/deliver.ts'
import { FileStore, PictureStore, withKept, type Kept } from './kept.ts'
import type { Subject } from './subject.ts'

const t = (key: string): string => key
const picture = (id: string): Picture => ({ id, name: `${id}.png`, mediaType: 'image/png', data: '' })
const fileOf = (id: string): AddedFile => ({ id, name: `${id}.csv`, file: new Blob([id]) })

function keptWith(id: string, text: string, ...pictures: readonly Picture[]): Kept {
  const typed = new Map([[id, text]])
  const store = new PictureStore()
  store.add(id, pictures)
  return { typed: { get: id => typed.get(id), keep: (id, text) => { typed.set(id, text) }, delete: id => typed.delete(id) }, pictures: store, files: new FileStore() }
}

test('the box can be over things that are no files of ours', async () => {
  const bare = { root: undefined, last: undefined, askers: [], enclosures: [], invite: '', withoutTools: undefined, onSession: undefined }
  const subjects: readonly Subject[] = [
    { ...bare, id: 'pdf:/work/paper.pdf', pack: async text => ({ text: `@/work/paper.pdf\n\n> We find that…\n> — p. 3\n\n${text}`, name: text }) },
    { ...bare, id: 'web:https://example.com/', pack: async (text, where) => ({ text: `${where().replace('web:', '')} ${text}`, name: text }) },
    { ...bare, id: 'picture:/work/a.png', pack: async text => ({ text, name: 'a.png', pictures: [picture('a')] }) },
  ]
  const { talk, done } = dsh([])
  for (const { id, pack } of subjects) {
    const kept = keptWith(id, 'Why?', picture('mine'))
    await deliver(talk, id, { workspace: 'w' }, async where => withKept(await pack('Why?', where), kept, where, () => {}), t)
    assert.deepEqual([talk.sends.of(id), kept.typed.get(id), kept.pictures.of(id)], [undefined, undefined, []])
  }
  // Pictures of its own come first, and those of the user are not lost over them.
  assert.deepEqual(done.filter(step => step.startsWith('queue')), [
    'queue new0: [mine.png] @/work/paper.pdf\n\n> We find that…\n> — p. 3\n\nWhy?', 'queue new1: [mine.png] https://example.com/ Why?', 'queue new2: [a.png] [mine.png] Why?',
  ])
})

test('all of it goes in one step, and what was added since stays', async () => {
  let where = '/a'
  const kept = keptWith('/a', 'x', picture('p'))
  kept.files.add('/a', [fileOf('t')])
  const seen: unknown[] = []
  const see = (who: string): void => { seen.push([who, kept.typed.get(where), [...kept.pictures.of(where), ...kept.files.of(where)].map(({ id }) => id)]) }
  const { onSent, files } = withKept({ text: '', name: '', onSent: async (session) => { see(session) } }, kept, () => where, (session) => { see(`box ${session}`) })
  // It has gone elsewhere on the way, with what is kept for it, and the user has added another one.
  where = '/b'
  kept.typed.keep('/b', 'x')
  for (const store of [kept.pictures, kept.files]) store.move(() => '/b')
  kept.pictures.add('/b', [picture('q')])
  kept.files.add('/b', [fileOf('u')])
  void onSent!('s')
  assert.deepEqual([files?.map(({ id }) => id), seen], [['t'], [['box s', undefined, ['q', 'u']], ['s', undefined, ['q', 'u']]]])
})
