/** Comments on files as this plugin's Host half keeps them. */
import { HostApi } from 'dsh-plugin-md-editor/client'
import { API } from '../both/contract.ts'
import type { CommentsApi } from './beside-file/commented.ts'

const api = new HostApi(API)

export const commentsApi: CommentsApi = {
  read: ({ session, path }) => api.call('comments', { session, path }),
  change: ({ session, path }, change) => api.call('comments', { session, path }, { method: 'POST', body: JSON.stringify(change) }),
}
