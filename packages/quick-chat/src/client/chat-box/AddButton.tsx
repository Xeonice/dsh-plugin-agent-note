/** Adds something to the message: pictures of the user's at once, or whatever they choose when there is more to add. */
import { useState } from 'react'
import { IconPlusOutlineRegular, IconUploadOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Offer } from '../../shared-with-plugins/client/setting.ts'
import type { ChatTranslate } from './words.ts'

const PICTURES = 'pictures'

export function AddButton({ offers, onPick, onPictures, t }: {
  offers: readonly Offer[]
  onPick: (offer: Offer) => void
  onPictures: () => void
  t: ChatTranslate
}) {
  const [open, setOpen] = useState(false)
  if (offers.length === 0) return <button type="button" className="agent-note-icon" title={t('box.picture')} aria-label={t('box.picture')} onClick={onPictures}><IconPlusOutlineRegular size={16} /></button>
  return (
    <Menu
      open={open}
      portal
      side="top"
      listClassName="agent-note-targets"
      anchor={<button type="button" className="agent-note-icon" title={t('box.add')} aria-label={t('box.add')} aria-haspopup="menu" aria-expanded={open} onClick={() => { setOpen(!open) }}><IconPlusOutlineRegular size={16} /></button>}
      items={[
        ...offers.map(({ id, icon, label }) => ({ id: `offer:${id}`, icon, label: <span className="agent-note-conversation"><span>{label}</span></span> })),
        { id: PICTURES, icon: <IconUploadOutlineRegular size={16} />, label: t('box.fromComputer') },
      ]}
      onSelect={(id) => {
        setOpen(false)
        const offer = offers.find(offer => id === `offer:${offer.id}`)
        if (offer === undefined) onPictures()
        else onPick(offer)
      }}
      onClose={() => { setOpen(false) }}
    />
  )
}
