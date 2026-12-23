/** Addresses as people type them, and which of them can be opened from here. */

/** `example.com/a` is a site, not a file beside the document. */
export function typedAddress(typed: string): string {
  const address = typed.trim()
  return /^(?:[\w-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i.test(address) && !/^[^/?#]*\.md(?:[?#]|$)/i.test(address) ? `https://${address}` : address
}

/** Whether a link leads out of dsh. A relative address would open below dsh's own, where the file is not. */
export const canOpen = (href: string | null | undefined): href is string => /^(?:https?|mailto):/i.test(href ?? '')

export function openAddress(href: string): void {
  window.open(href, '_blank', 'noopener,noreferrer')
}
