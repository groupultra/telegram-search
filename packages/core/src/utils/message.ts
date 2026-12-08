import type { Result } from '@unbird/result'

import type { CoreMessageMedia } from '../types/media'
import type { CoreMessage, CoreMessageForward, CoreMessageReply } from '../types/message'

import bigInt from 'big-integer'

import { Err, Ok } from '@unbird/result'
import { Api } from 'teleproto'
import { v4 as uuidv4 } from 'uuid'

import { parseMediaId, parseMediaType } from './media'
import { extractMessageContent, extractRichMessageMedia, extractRichQuoteText } from './rich-message'

/**
 * Chat ID used by `CoreMessage.chatId` for a Telegram peer.
 */
export function getPeerChatId(peerId: Api.TypePeer | undefined): string {
  if (peerId instanceof Api.PeerUser) {
    return String(peerId.userId.toJSNumber())
  }
  if (peerId instanceof Api.PeerChat) {
    return String(peerId.chatId.toJSNumber())
  }
  if (peerId instanceof Api.PeerChannel) {
    return String(peerId.channelId.toJSNumber())
  }

  return ''
}

export function convertToCoreMessage(message: Api.Message): Result<CoreMessage> {
  const messageUUID = uuidv4()

  const sender = message.sender
  const senderId = typeof message.senderId === 'string' ? bigInt(message.senderId) : message.senderId

  if ((!sender && !senderId) || (sender instanceof Api.UserEmpty) || (sender instanceof Api.ChatEmpty)) {
    return Err(new Error(`Message ${message.id} has no sender or sender is empty`))
  }

  let fromName = ''
  if (sender instanceof Api.User) {
    if ([sender.firstName, sender.lastName].some(Boolean)) {
      fromName = [sender.firstName, sender.lastName].filter(Boolean).join(' ').trim()
    }
    else {
      fromName = sender.username ?? String(sender.id)
    }
  }
  else {
    fromName = sender?.title ?? String(senderId)
  }

  const chatId = getPeerChatId(message.peerId)

  const messageId = String(message.id)
  const fromId = String(senderId?.toJSNumber())

  // Get forward info
  const forward: CoreMessageForward = {
    isForward: !!message.fwdFrom,
    forwardFromChatId: message.fwdFrom?.fromId instanceof Api.PeerChannel
      ? message.fwdFrom.fromId.channelId.toString()
      : undefined,
    forwardFromChatName: undefined, // Needs async channel lookup
    forwardFromMessageId: message.fwdFrom?.channelPost?.toString(),
    fromSenderId: message.fwdFrom?.fromId instanceof Api.PeerUser ? message.fwdFrom.fromId.userId.toString() : undefined,
    fromName: message.fwdFrom?.fromName,
    date: message.fwdFrom?.date,
    postAuthor: message.fwdFrom?.postAuthor,
  }

  const rawReplyTo: unknown = message.replyTo
  const replyHeader = rawReplyTo instanceof Api.MessageReplyHeader ? rawReplyTo : undefined
  const replyStoryHeader = rawReplyTo instanceof Api.MessageReplyStoryHeader ? rawReplyTo : undefined

  // Get reply info
  const reply: CoreMessageReply = {
    isReply: !!message.replyTo,
    replyToId: replyHeader?.replyToMsgId?.toString(),
    replyToName: undefined, // Needs async user lookup
  }

  // Waiting for media resolver to fetch media (no raw Telegram types attached)
  const media: CoreMessageMedia[] = []
  const seenMediaIds = new Set<string>()
  if (message.media) {
    const platformId = parseMediaId(message.media)
    if (platformId)
      seenMediaIds.add(platformId)
    media.push({
      messageUUID,
      type: parseMediaType(message.media),
      platformId,
    } as CoreMessageMedia)
  }
  media.push(...extractRichMessageMedia(message.richMessage, messageUUID, seenMediaIds))

  const content = extractMessageContent(message, media.length > 0)
  const quoteText = replyHeader?.quoteText ?? extractRichQuoteText(replyHeader?.quoteRich)
  const replyPeer = replyHeader?.replyToPeerId ?? replyStoryHeader?.peer

  return Ok(
    {
      uuid: messageUUID,
      platform: 'telegram',
      platformMessageId: messageId,
      chatId,
      fromId,
      fromName,
      content,
      media,
      reply,
      telegramMetadata: {
        replyToChatId: replyPeer instanceof Api.PeerChannel
          ? replyPeer.channelId.toString()
          : replyPeer instanceof Api.PeerChat
            ? replyPeer.chatId.toString()
            : replyPeer instanceof Api.PeerUser
              ? replyPeer.userId.toString()
              : undefined,
        replyToTopId: replyHeader?.replyToTopId?.toString(),
        forumTopic: replyHeader?.forumTopic,
        quote: quoteText === undefined
          ? undefined
          : {
              text: quoteText,
              offset: replyHeader?.quoteOffset,
              manual: replyHeader?.quote,
            },
        groupedId: message.groupedId?.toString(),
        editedAt: message.editDate,
      },
      forward,
      platformTimestamp: message.date,
    } satisfies CoreMessage,
  )
}
