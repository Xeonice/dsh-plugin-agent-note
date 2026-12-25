/** Which links open as a note. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseNoteAddress } from './address.ts'

test('a link to a note opens as a note, the agent\'s and the user\'s own', () => {
  const library = '/Users/me/.dsh/data/dsh-plugin-agent-note/notes'
  const linkTo = (path: string): string => `dsh-resource://file/session/s1/${path.split('/').map(encodeURIComponent).join('/')}`
  const at = (path: string, known?: string, libraryLink = library): unknown => {
    const note = parseNoteAddress(linkTo(path), known === undefined ? undefined : { library: known, libraryLink })
    return note && [note.name, note.isMine]
  }
  const list = { library, libraryLink: library }
  assert.deepEqual(parseNoteAddress(linkTo(`${library}/20261224-090000000.md`), list), { sessionId: 's1', path: `${library}/20261224-090000000.md`, name: '20261224-090000000', isMine: true })
  // Right after the page has loaded, nobody knows yet where the library is.
  for (const known of [library, undefined]) {
    assert.deepEqual(at(`${library}/工作/周报 1.md`, known), ['周报 1', true])
    assert.deepEqual(at(`${library}/.trash/工作/a.md`, known), ['a', true])
    assert.deepEqual(at('/w/.dsh/notes/plan.md', known), ['plan', false])
    assert.deepEqual(at('.dsh/notes/plan.md', known), ['plan', false])
    assert.deepEqual(at('/w/.dsh/notes/.trash/plan.md', known), ['plan', false])
    for (const other of ['/w/README.md', `${library}/a.txt`, `${library}/.a.md.json`, `${library}/.hidden.md`, `${library}/.assets/a.md`, `${library}/Work/.trash/a.md`, `${library}/../a.md`, `${library}/.trash/../../a.md`, library, `${library}/.md`, '/w/.dsh/notes/.trash/Old/plan.md']) assert.equal(at(other, known), undefined, other)
  }
  // The user may keep it somewhere else, with a link in its place.
  assert.deepEqual(at('/Volumes/cloud/notes/a.md', '/Volumes/cloud/notes'), ['a', true])
  assert.equal(at('/Volumes/cloud/notes/a.md'), undefined)
  assert.deepEqual(at(`${library}/a.md`, '/Volumes/cloud/notes'), ['a', true])
  // One of another dsh, or a copy of one, is not the user's, and dsh can show it at least.
  const other = '/Volumes/Backup/.dsh/data/dsh-plugin-agent-note/notes/a.md'
  assert.deepEqual([at(other), at(other, library)], [['a', true], undefined])
  assert.equal(at('/w/dsh-plugin-agent-note/notes/a.md', library), undefined)
  assert.equal(parseNoteAddress(`dsh-resource://file/absolute${library}/a.md`, list), undefined)
})
