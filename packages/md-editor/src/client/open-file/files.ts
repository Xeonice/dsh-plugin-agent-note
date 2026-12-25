/** The files of a workspace as the editor gets them: their text from this plugin's Host half, pictures from dsh. */
import { fileMediaUrl, isAbsoluteWorkspacePath, parseFileAddress, pathPartsOf } from '@deepseek-ai/dsh-util-workspace-path'
import { API } from '../../both/contract.ts'
import { HostApi } from '../api.ts'
import type { DocumentIo } from './document.ts'
import type { Pictures } from '../editor/pictures.ts'

const api = new HostApi(API)

/** @param address - what dsh calls the file in a tab. */
export function fileIo(address: string): DocumentIo {
  const file = parseFileAddress(address)
  return api.documentIo('file', { session: file?.scope === 'session' ? file.sessionId : '', path: file?.path ?? '' })
}

/** Where a file is by what dsh calls it in a tab. Not known when that is a path within the workspace. */
export const pathOf = (address: string): string | undefined => parseFileAddress(address)?.path

export interface FilePictures extends Pictures {
  /** Load them again. */
  refresh(): void
}

/** Browsers load the same address only once for a page, so every look at the pictures gets its own. */
let editions = 0

/** The pictures that the Markdown file at `path` shows. They can be seen; adding any would need a place to keep them. */
export function filePictures(path: string | undefined): FilePictures {
  const followers = new Set<() => void>()
  // Nobody hears about changes while a file is not in view.
  let edition = ++editions
  return {
    urlOf(address) {
      if (/^https?:\/\//i.test(address)) return address
      const url = pictureUrl(document.baseURI, path, address)
      return url === undefined ? url : `${url}&edition=${edition}`
    },
    follow(_address, changed) {
      followers.add(changed)
      return () => { followers.delete(changed) }
    },
    refresh() {
      edition = ++editions
      for (const changed of followers) changed()
    },
  }
}

/** Where dsh serves the picture at an address in a file, or undefined when the address leads to no file. */
export function pictureUrl(base: string, path: string | undefined, address: string): string | undefined {
  let name: string
  try {
    name = decodeURIComponent(address.replace(/[?#].*$/s, ''))
  } catch {
    return undefined
  }
  if (isAbsoluteWorkspacePath(name)) return fileMediaUrl(base, name)
  return name === '' || path === undefined || /^[a-z][a-z\d+.-]*:/i.test(name) ? undefined : fileMediaUrl(base, pathPartsOf(path).directory + name)
}
