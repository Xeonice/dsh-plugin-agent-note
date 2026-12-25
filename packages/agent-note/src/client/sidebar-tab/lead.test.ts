/** What a note tab shows while its address stays the same: it goes with its note. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Lead, leadOf } from './lead.ts'

const opened = { address: 'link', revision: 1 }
const clean = (): boolean => false

test('a tab stays with the note it shows until the user opens its address again', () => {
  const lead = new Lead()
  assert.deepEqual([lead.pathOf('link'), lead.startOf(opened, '/w/plan.md')], [undefined, '/w/plan.md'])
  lead.goOn(opened, '/w/plan.md', '/lib/plan.md', clean)
  // An agent has written another one where that was.
  assert.deepEqual([lead.pathOf('link'), lead.startOf(opened, '/w/plan.md')], ['/lib/plan.md', '/lib/plan.md'])
  // Until it is known what is there now, the tab goes on showing what it has.
  const again = { ...opened, revision: 2 }
  assert.deepEqual([lead.pathOf('link'), lead.startOf(again, '/w/plan.md')], ['/lib/plan.md', '/w/plan.md'])
  lead.goOn(again, '/w/plan.md', '/w/plan.md', clean)
  assert.equal(lead.startOf(again, '/w/plan.md'), '/w/plan.md')
  // The same tab with something else in it.
  assert.deepEqual([lead.pathOf('other'), lead.startOf({ address: 'other', revision: 2 }, '/lib/b.md')], [undefined, '/lib/b.md'])
})

test('each tab has its own way, for as long as it is open', () => {
  const [one, other] = [new AbortController(), new AbortController()]
  leadOf(one.signal).goOn(opened, '/lib/a.md', '/lib/b.md', clean)
  assert.deepEqual([leadOf(one.signal).pathOf('link'), leadOf(other.signal).pathOf('link')], ['/lib/b.md', undefined])
})

test('a deleted note is shown where it is now, unless the user has typed something that is not saved', () => {
  const [from, trashed] = ['/lib/a.md', '/lib/.trash/a.md']
  const shown = (path: string, isDirty: (path: string) => boolean): string | undefined => {
    const lead = new Lead()
    lead.goOn(opened, from, path, clean)
    lead.goOn(opened, path, trashed, isDirty)
    return lead.pathOf('link')
  }
  assert.equal(shown(from, clean), trashed)
  assert.equal(shown(from, path => path === from), from)
  // The address may be from before the note was moved. What counts is where it was shown.
  assert.equal(shown('/lib/Work/a.md', path => path === '/lib/Work/a.md'), '/lib/Work/a.md')
  // Right after the user has come back to a note that another view has open.
  const lead = new Lead()
  lead.goOn(opened, from, trashed, path => path === from)
  assert.equal(lead.pathOf('link'), from)
  // It can be put back, and typing is no reason to stay then.
  lead.goOn(opened, trashed, '/lib/Work/a.md', () => true)
  assert.equal(lead.pathOf('link'), '/lib/Work/a.md')
})
