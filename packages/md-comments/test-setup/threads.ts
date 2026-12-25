/** Comments on a file that are sent to an agent, for tests. */
import type { Thread } from '../src/shared-with-plugins/both/threads.ts'

export const path = '/w/docs/plan.md'

export const threads: Thread[] = [
  { id: 'k3f1', passage: { exact: '两周', prefix: '', suffix: '', at: 3, heading: '步骤' }, messages: [{ by: 'user', at: 1, text: '两周够吗？\n\n账单是月结的' }] },
  {
    id: 'b2c4', sent: { session: 's', messages: 2 },
    messages: [{ by: 'user', at: 1, text: '谁来决定' }, { by: 'agent', at: 2, text: '写谁？', outcome: 'question', options: ['甲', '乙'] }, { by: 'user', at: 3, text: '甲' }],
  },
]
