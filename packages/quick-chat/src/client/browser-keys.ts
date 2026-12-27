/**
 * The names under which the browser keeps what the user has begun. They are from when this box came with the notes, up to
 * 0.4.0: under any other name, all of that would be gone after the update. Notes keep theirs under names that start the same.
 */
export const KEYS = {
  /** Where the user wants messages to go, by what they are about. */
  chosen: 'agent-notes.chosen',
  /** The conversations they still wait for, by the same. */
  followed: 'agent-notes.followed',
  /** What they have written in the box over the window, */
  begun: 'agent-notes.window.begun',
  /** the pictures they have added to it, */
  pictures: 'agent-notes.window.pictures',
  /** the files and pieces of text, */
  gathered: 'agent-notes.gathered',
  /** and where they have put it. */
  place: 'agent-notes.window.box',
  /** The empty conversations that wait for a first message, by workspace. */
  blanks: 'quick-chat.blanks',
} as const
