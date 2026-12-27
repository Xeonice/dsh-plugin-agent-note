/** Comments in a message the user has sent: how many, and which when the user wants to know. */
import { useId, useState } from 'react'
import { COMMENT } from './icons.tsx'
import type { Told } from '../both/message.ts'

export function SentChip({ label, comments, interactive, isAlone = false }: {
  /** How many there are, and on what. */
  label: string
  comments: readonly Told[]
  interactive: boolean
  /** The message says nothing else. */
  isAlone?: boolean | undefined
}) {
  const [open, setOpen] = useState(false)
  const list = useId()
  return (
    <span className="md-comments-sent" data-alone={isAlone || undefined}>
      <button type="button" disabled={!interactive} aria-expanded={open} aria-controls={list} onClick={() => { setOpen(!open) }}>
        {COMMENT}
        <span>{label}</span>
      </button>
      {open && interactive && (
        <span id={list} role="list">
          {comments.map(({ id, place, passage, text }) => (
            <span key={id} role="listitem">
              <q>{passage ?? place}</q>
              <span>{text}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  )
}
