/** Comments on files as this plugin's Host half keeps them. */
import { HostApi } from 'dsh-plugin-md-editor/client'
import { API } from '../shared.ts'
import type { CommentsApi } from './commented.ts'

const api = new HostApi(API)

export const commentsApi: CommentsApi = {
  read: ({ session, path }) => api.call('comments', { session, path }),
  change: ({ session, path }, change) => api.call('comments', { session, path }, { method: 'POST', body: JSON.stringify(change) }),
}
