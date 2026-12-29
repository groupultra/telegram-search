import type { CoreMessageMedia } from '../types/media'

import { Api, Rich } from 'teleproto'

import { parseMediaId } from './media'

function textWithEntitiesToString(value: unknown): string {
  if (typeof value === 'string')
    return value.trim()
  if (value && typeof value === 'object' && 'text' in value && typeof value.text === 'string')
    return value.text.trim()
  return ''
}

/**
 * Render a Telegram Layer 228+ `Api.RichMessage` into readable plain text.
 * Returns `undefined` when the rich message is absent or yields no text.
 */
export function extractRichMessageText(richMessage: Api.TypeRichMessage | undefined): string | undefined {
  if (!(richMessage instanceof Api.RichMessage))
    return undefined
  const rendered = Rich.toPlainText(richMessage).trim()
  return rendered || undefined
}

/**
 * Collect the link targets (`Api.TextUrl`) of a Telegram Layer 228+ `Api.RichMessage`,
 * in document order. The block tree has dozens of block and text types that nest
 * rich text in different fields, so walk every nested TL value instead of
 * listing the fields of each type.
 */
export function extractRichMessageUrls(richMessage: Api.TypeRichMessage | undefined): string[] {
  if (!(richMessage instanceof Api.RichMessage))
    return []

  const urls: string[] = []
  const visited = new Set<object>()
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object' || visited.has(value))
      return
    visited.add(value)
    if (value instanceof Api.TextUrl)
      urls.push(value.url)
    for (const child of Array.isArray(value) ? value : Object.values(value))
      visit(child)
  }
  // Photos and documents hold file metadata, not text.
  visit(richMessage.blocks)
  return urls
}

/**
 * Render a Telegram Layer 228+ `quoteRich` array from `Api.MessageReplyHeader`
 * into plain text when `quoteText` is omitted.
 */
export function extractRichQuoteText(quoteRich: Api.TypeRichText[] | undefined): string | undefined {
  if (!Array.isArray(quoteRich) || quoteRich.length === 0)
    return undefined
  const rendered = quoteRich
    .map(item => Rich.renderRichText(item, 'text'))
    .join('')
    .trim()
  return rendered || undefined
}

/**
 * Summarize a Telegram poll (`Api.MessageMediaPoll`) into searchable text when
 * the message body itself is empty.
 */
export function extractPollText(media: Api.TypeMessageMedia | undefined): string | undefined {
  if (!(media instanceof Api.MessageMediaPoll) || !(media.poll instanceof Api.Poll))
    return undefined
  const question = textWithEntitiesToString(media.poll.question)
  const options = (media.poll.answers ?? [])
    .map(answer => textWithEntitiesToString(answer.text))
    .filter(Boolean)
  if (!question && options.length === 0)
    return undefined
  const header = question ? `[Poll] ${question}` : '[Poll]'
  return options.length > 0
    ? `${header}\n${options.map(option => `- ${option}`).join('\n')}`
    : header
}

/**
 * Collect photos and documents embedded inside `Api.RichMessage`, deduplicated
 * against any media IDs already extracted from `message.media`.
 */
export function extractRichMessageMedia(
  richMessage: Api.TypeRichMessage | undefined,
  messageUUID: string,
  seenIds: Set<string>,
): CoreMessageMedia[] {
  if (!(richMessage instanceof Api.RichMessage))
    return []

  const results: CoreMessageMedia[] = []

  for (const photo of richMessage.photos ?? []) {
    if (!(photo instanceof Api.Photo))
      continue
    const platformId = photo.id.toString()
    if (!platformId || seenIds.has(platformId))
      continue
    seenIds.add(platformId)
    results.push({
      messageUUID,
      type: 'photo',
      platformId,
    })
  }

  for (const doc of richMessage.documents ?? []) {
    if (!(doc instanceof Api.Document))
      continue
    const platformId = doc.id.toString()
    if (!platformId || seenIds.has(platformId))
      continue
    seenIds.add(platformId)
    const isSticker = doc.attributes?.some(attr => attr instanceof Api.DocumentAttributeSticker)
    results.push({
      messageUUID,
      type: isSticker ? 'sticker' : 'document',
      platformId,
      mimeType: doc.mimeType || undefined,
    })
  }

  return results
}

/**
 * Return every downloadable `Api.TypeMessageMedia` target on a Telegram message
 * in the exact index order used by `convertToCoreMessage`: top-level `message.media`
 * first, followed by deduplicated `richMessage.photos` and `richMessage.documents`.
 */
export function extractMessageMediaTargets(message: Api.Message): Api.TypeMessageMedia[] {
  const targets: Api.TypeMessageMedia[] = []
  const seenIds = new Set<string>()

  if (message.media) {
    targets.push(message.media)
    const id = parseMediaId(message.media)
    if (id)
      seenIds.add(id)
  }

  if (message.richMessage instanceof Api.RichMessage) {
    for (const photo of message.richMessage.photos ?? []) {
      if (!(photo instanceof Api.Photo))
        continue
      const id = photo.id.toString()
      if (!id || seenIds.has(id))
        continue
      seenIds.add(id)
      targets.push(new Api.MessageMediaPhoto({ photo }))
    }

    for (const doc of message.richMessage.documents ?? []) {
      if (!(doc instanceof Api.Document))
        continue
      const id = doc.id.toString()
      if (!id || seenIds.has(id))
        continue
      seenIds.add(id)
      targets.push(new Api.MessageMediaDocument({ document: doc }))
    }
  }

  return targets
}

/**
 * Extract searchable text content from an MTProto `Api.Message`.
 *
 * Rich messages (Layer 228+) carry their structured body in `message.richMessage`
 * while `message.message` is often empty; polls carry text in `message.media`.
 * When a rich or unsupported message yields neither text nor media, emit an
 * explicit placeholder instead of silently storing an empty string.
 */
export function extractMessageContent(message: Api.Message, hasMedia: boolean): string {
  if (message.richMessage) {
    const richText = extractRichMessageText(message.richMessage)
    if (richText)
      return richText
    if (message.message)
      return message.message
    if (!hasMedia)
      return '[Rich message — text content could not be extracted]'
    return ''
  }

  if (message.message)
    return message.message

  if (message.media instanceof Api.MessageMediaPoll)
    return extractPollText(message.media) ?? ''

  if (message.media instanceof Api.MessageMediaUnsupported)
    return '[Unsupported Telegram message — content unavailable]'

  return message.message ?? ''
}
