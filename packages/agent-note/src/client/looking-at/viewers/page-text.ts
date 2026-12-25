/** Words on a page that nothing more is known of: another tab of dsh's, or a viewer that a plugin has brought. */
import { onScreen, type Viewer } from './viewer.ts'

export const pageText: Viewer = {
  // Above a file stands where it is, which is not what is in it.
  root: '[data-textpreview-body], div[data-sidebar-right-tab]:not(:has([data-textpreview-url]))',
  read: (_, { range, text }) => text.trim() === '' ? undefined : { text: text.trim(), ...onScreen([range]) },
}
