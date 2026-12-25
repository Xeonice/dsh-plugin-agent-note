/** The page's API. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { rm, symlink, writeFile } from 'node:fs/promises'
import { describe, it } from 'node:test'
import { prepared } from '../../test-setup/host.ts'
import { PLAN, QUOTE, texts } from '../../test-setup/world.ts'
import { passageIn } from '../shared-with-plugins/host/thread-changes.ts'
import { recordOf } from './disk/record.ts'

describe('the page', () => {
  it('reads and changes the comments on a file, by the path its tab has', async () => {
    const { at, read, change } = await prepared()
    const record = recordOf(at('docs/plan.md'))
    assert.deepEqual(await read('docs/plan.md'), { threads: [], record })
    const added = await change('docs/plan.md', { kind: 'add', text: 'Why first?', passage: passageIn(PLAN, QUOTE) })
    assert.deepEqual([added.record, added.threads.map(({ id, passage }) => [id, passage?.exact])], [record, [[added.id, QUOTE]]])
    assert.deepEqual(await read(at('docs/plan.md')), { threads: added.threads, record })
    assert.equal('id' in await change('docs/plan.md', { kind: 'resolve', id: added.id, resolved: true }), false)
    assert.equal((await read('docs/plan.md')).threads[0]!.resolved, true)
  })

  it('gets the comments on what a link leads to, kept beside that', async () => {
    const { at, read, add } = await prepared()
    await symlink(at('docs/plan.md'), at('link.md'))
    await add('link.md', 'through the link')
    const { threads, record } = await read('docs/plan.md')
    assert.deepEqual([texts({ threads }), record, existsSync(at('.link.md.comments'))], [['through the link'], recordOf(at('docs/plan.md')), false])
  })

  it('cannot make anything else happen', async () => {
    const { peer, request, read } = await prepared()
    const refusal = async (...args: Parameters<typeof request>) => {
      const { status, body } = await request(...args)
      return [status, body.code]
    }
    for (const body of ['{', '[]x', '"add"', '{}', '{"kind":"explode"}', '{"kind":"add"}', '{"kind":"add","text":"x","passage":{}}', '{"kind":"attach"}', '{"kind":"refuse","from":{}}']) {
      assert.deepEqual(await refusal('POST', 'docs/plan.md', { body }), [400, 'BAD_REQUEST'], body)
    }
    assert.deepEqual(await refusal('POST', 'docs/plan.md', { body: { kind: 'add', text: ' ' } }), [400, 'EMPTY_COMMENT'])
    assert.deepEqual(await refusal('POST', 'docs/plan.md', { body: { kind: 'attach', from: '/etc/x.md' } }), [403, 'OUTSIDE'])
    assert.deepEqual(await refusal('DELETE', 'docs/plan.md'), [404, 'NO_ENDPOINT'])
    assert.deepEqual(await refusal('GET', 'docs/plan.md', { endpoint: 'other' }), [404, 'NO_ENDPOINT'])
    peer.principal.kind = 'viewer'
    assert.deepEqual(await refusal('GET', 'docs/plan.md'), [403, 'FORBIDDEN'])
    peer.principal.kind = 'owner'
    assert.deepEqual((await read('docs/plan.md')).threads, [])
  })

  it('is asked about comments that may belong to a file, and its answer counts', async () => {
    const { at, read, change, add } = await prepared()
    await add('docs/plan.md', 'on the plan', QUOTE)
    await writeFile(at('docs/release.md'), PLAN)
    await rm(at('docs/plan.md'))
    const stray = { from: at('docs/plan.md'), name: 'docs/plan.md', count: 1, isGone: true }
    assert.deepEqual((await read('docs/release.md')).stray, stray)
    const { threads, ...rest } = await change('docs/release.md', { kind: 'attach', from: stray.from })
    assert.deepEqual([texts({ threads }), rest], [['on the plan'], { record: recordOf(at('docs/release.md')) }])
  })
})
