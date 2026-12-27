/** Files from the user's computer: which go as pictures, and how they get to dsh's own field. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { added, fileOf, pathOf } from './added.ts'

class Reader {
  result: string | undefined
  onload: (() => void) | undefined
  readAsDataURL(file: File): void {
    void file.arrayBuffer().then((bytes) => {
      this.result = `data:${file.type};base64,${Buffer.from(bytes).toString('base64')}`
      this.onload!()
    })
  }
}
Object.assign(globalThis, { FileReader: Reader })

const picture = new File([Uint8Array.of(0, 200, 255)], 'a.png', { type: 'image/png' })
const table = new File(['a,b'], 'b.csv', { type: 'text/csv' })
const drawing = new File(['<svg/>'], 'c.svg', { type: 'image/svg+xml' })

test('pictures an agent can see go as such, and all else as files, each with a name of its own', async () => {
  const { pictures, files } = await added([table, picture, drawing, table])
  assert.deepEqual([pictures.map(({ name }) => name), files.map(({ name }) => name)], [['a.png'], ['b.csv', 'c.svg', 'b.csv']])
  assert.equal(new Set([...pictures, ...files].map(({ id }) => id)).size, 4)
})

test('they come out of the box as they went in', async () => {
  const { pictures, files } = await added([picture, table])
  for (const [one, before] of [[fileOf(pictures[0]!), picture], [fileOf(files[0]!), table]] as const) {
    assert.deepEqual([one.name, one.type, Buffer.from(await one.arrayBuffer())], [before.name, before.type, Buffer.from(await before.arrayBuffer())])
  }
})

test('only the desktop app says where a file is', () => {
  assert.equal(pathOf(table), undefined)
  Object.assign(globalThis, { __DSH_HOST_PATHS__: { pathFor: ({ name }: File) => name === 'b.csv' ? '/home/b.csv' : '' } })
  assert.deepEqual([pathOf(table), pathOf(picture)], ['/home/b.csv', undefined])
  Reflect.deleteProperty(globalThis, '__DSH_HOST_PATHS__')
})
