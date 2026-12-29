import { Buffer } from 'node:buffer'

import bigInt from 'big-integer'

import { Api } from 'teleproto'
import { describe, expect, it } from 'vitest'

import { convertToCoreMessage } from '../message'

function createBaseMessage(
  overrides: Partial<ConstructorParameters<typeof Api.Message>[0]> = {},
  richMessage?: Api.TypeRichMessage,
) {
  const message = new Api.Message({
    id: 10,
    peerId: new Api.PeerChannel({ channelId: bigInt(42) }),
    fromId: new Api.PeerUser({ userId: bigInt(8) }),
    date: 1_700_000_000,
    message: '',
    ...overrides,
  })
  if (richMessage)
    message.richMessage = richMessage
  return message
}

describe('convertToCoreMessage rich message support', () => {
  it('extracts text and embedded media from Telegram rich messages', () => {
    // Regression: convertToCoreMessage only read message.message, which is empty
    // on Layer 228+ rich messages, dropping both text and embedded attachments.
    const photo = new Api.Photo({
      id: bigInt(501),
      accessHash: bigInt(502),
      fileReference: Buffer.alloc(0),
      date: 1,
      dcId: 1,
      sizes: [new Api.PhotoSize({ type: 'x', w: 100, h: 100, size: 1024 })],
    })
    const doc = new Api.Document({
      id: bigInt(601),
      accessHash: bigInt(602),
      fileReference: Buffer.alloc(0),
      date: 1,
      mimeType: 'text/csv',
      size: bigInt(2048),
      dcId: 1,
      attributes: [new Api.DocumentAttributeFilename({ fileName: 'metrics.csv' })],
    })
    const richMessage = new Api.RichMessage({
      blocks: [
        new Api.PageBlockHeading2({ text: new Api.TextPlain({ text: 'Daily Ops Report' }) }),
        new Api.PageBlockParagraph({
          text: new Api.TextConcat({
            texts: [
              new Api.TextPlain({ text: 'Reply success rate: ' }),
              new Api.TextBold({ text: new Api.TextPlain({ text: '61.2%' }) }),
            ],
          }),
        }),
      ],
      photos: [photo],
      documents: [doc],
    })

    const result = convertToCoreMessage(createBaseMessage({}, richMessage)).unwrap()

    expect(result.content).toContain('Daily Ops Report')
    expect(result.content).toContain('Reply success rate: 61.2%')
    expect(result.media).toEqual([
      { messageUUID: result.uuid, type: 'photo', platformId: '501' },
      { messageUUID: result.uuid, type: 'document', platformId: '601', mimeType: 'text/csv' },
    ])
  })

  it('does not silently store empty content when a rich message has no extractable text or media', () => {
    // Regression: an unextractable rich message silently became an empty string.
    const richMessage = new Api.RichMessage({
      blocks: [new Api.PageBlockUnsupported()],
      photos: [],
      documents: [],
    })

    const result = convertToCoreMessage(createBaseMessage({}, richMessage)).unwrap()

    expect(result.content).toBe('[Rich message — text content could not be extracted]')
  })

  it('extracts quoteRich on reply headers when quoteText is omitted', () => {
    const replyTo = new Api.MessageReplyHeader({
      replyToMsgId: 9,
      quote: true,
      quoteRich: [
        new Api.TextPlain({ text: 'Quoted ' }),
        new Api.TextBold({ text: new Api.TextPlain({ text: 'metric' }) }),
      ],
    })

    const result = convertToCoreMessage(createBaseMessage({ message: 'why?', replyTo })).unwrap()

    expect(result.reply).toEqual({ isReply: true, replyToId: '9', replyToName: undefined })
    expect(result.telegramMetadata?.quote).toEqual({
      text: 'Quoted metric',
      offset: undefined,
      manual: true,
    })
  })

  it('extracts poll questions and options when message text is empty', () => {
    const poll = new Api.Poll({
      id: bigInt(77),
      hash: bigInt(0),
      question: new Api.TextWithEntities({ text: 'Deploy today?', entities: [] }),
      answers: [
        new Api.PollAnswer({
          text: new Api.TextWithEntities({ text: 'Yes', entities: [] }),
          option: Buffer.from('1'),
        }),
        new Api.PollAnswer({
          text: new Api.TextWithEntities({ text: 'No', entities: [] }),
          option: Buffer.from('2'),
        }),
      ],
    })
    const result = convertToCoreMessage(
      createBaseMessage({ media: new Api.MessageMediaPoll({ poll, results: new Api.PollResults({}) }) }),
    ).unwrap()

    expect(result.content).toBe('[Poll] Deploy today?\n- Yes\n- No')
  })

  it('emits an explicit placeholder for unsupported media when text is empty', () => {
    const result = convertToCoreMessage(
      createBaseMessage({ media: new Api.MessageMediaUnsupported() }),
    ).unwrap()

    expect(result.content).toBe('[Unsupported Telegram message — content unavailable]')
  })
})
