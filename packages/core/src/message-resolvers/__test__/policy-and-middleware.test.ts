import type { Models } from '../../models'
import type { AccountSettings, CapabilityPolicy } from '../../types/account-settings'
import type { CoreMessage } from '../../types/message'
import type { MessageResolver, ResolverMiddleware } from '../index'

import bigInt from 'big-integer'

import { useLogger } from '@guiiai/logg'
import { Ok } from '@unbird/result'
import { Api } from 'teleproto'
import { describe, expect, it, vi } from 'vitest'

import { getMockEmptyDB } from '../../../mock'
import { createCoreContext } from '../../context'
import { chatMessageModels } from '../../models/chat-message'
import { chatModels } from '../../models/chats'
import { createMessageResolverService } from '../../services/message-resolver'
import { generateDefaultAccountSettings } from '../../utils/account-settings'
import { useMessageResolverRegistry } from '../index'
import { filterPairedMessages, shouldRunForMessage } from '../policy'

const logger = useLogger()

function makeTelegramMessage(id: number, chatId: number, text: string): Api.Message {
  return new Api.Message({
    id,
    peerId: new Api.PeerChannel({ channelId: bigInt(chatId) }),
    fromId: new Api.PeerUser({ userId: bigInt(100) }),
    message: text,
    date: Math.floor(Date.now() / 1000),
  })
}

function makeCoreMessage(id: string, chatId: string, content: string): CoreMessage {
  return {
    uuid: `uuid-${id}`,
    platform: 'telegram',
    platformMessageId: id,
    chatId,
    fromId: '100',
    fromName: 'Alice',
    content,
    reply: { isReply: false },
    forward: { isForward: false },
    platformTimestamp: 1700000000,
  }
}

describe('message-resolvers policy', () => {
  it('evaluates off, all, allowlist, denylist, sources, and bypassPolicy correctly', () => {
    const offPolicy: CapabilityPolicy = { mode: 'off', chatIds: [], folderIds: [], chatTypes: [] }
    expect(shouldRunForMessage(offPolicy, { chatId: '1' }, 'realtime')).toBe(false)
    expect(shouldRunForMessage(offPolicy, { chatId: '1' }, 'reprocess', { bypassPolicy: true })).toBe(true)

    const allowlist: CapabilityPolicy = {
      mode: 'allowlist',
      chatIds: ['1001'],
      folderIds: [7],
      chatTypes: ['channel'],
      sources: ['realtime', 'takeout'],
    }

    // Matches by chatId
    expect(shouldRunForMessage(allowlist, { chatId: '1001', chatType: 'group', folderIds: [] }, 'realtime')).toBe(true)
    // Matches by folderId
    expect(shouldRunForMessage(allowlist, { chatId: '2002', chatType: 'group', folderIds: [7] }, 'takeout')).toBe(true)
    // Matches by chatType
    expect(shouldRunForMessage(allowlist, { chatId: '3003', chatType: 'channel', folderIds: [] }, 'realtime')).toBe(true)
    // Excluded by source even if chatId matches
    expect(shouldRunForMessage(allowlist, { chatId: '1001', chatType: 'channel', folderIds: [7] }, 'catchup')).toBe(false)
    // Not in allowlist
    expect(shouldRunForMessage(allowlist, { chatId: '4004', chatType: 'user', folderIds: [1] }, 'realtime')).toBe(false)

    const denylist: CapabilityPolicy = {
      mode: 'denylist',
      chatIds: ['9999'],
      folderIds: [],
      chatTypes: ['bot'],
    }
    expect(shouldRunForMessage(denylist, { chatId: '9999', chatType: 'group' }, 'realtime')).toBe(false)
    expect(shouldRunForMessage(denylist, { chatId: '8888', chatType: 'bot' }, 'realtime')).toBe(false)
    expect(shouldRunForMessage(denylist, { chatId: '8888', chatType: 'group' }, 'realtime')).toBe(true)
  })

  it('keeps CoreMessage[] and Api.Message[] index-aligned when filtering', () => {
    const core = [
      makeCoreMessage('1', '100', 'a'),
      makeCoreMessage('2', '200', 'b'),
      makeCoreMessage('3', '100', 'c'),
    ]
    const raw = [
      makeTelegramMessage(1, 100, 'a'),
      makeTelegramMessage(2, 200, 'b'),
      makeTelegramMessage(3, 100, 'c'),
    ]

    const filtered = filterPairedMessages(core, raw, msg => msg.chatId === '100')

    expect(filtered.messages.map(m => m.platformMessageId)).toEqual(['1', '3'])
    expect(filtered.rawMessages.map(m => m.id)).toEqual([1, 3])
  })
})

describe('message-resolver pipeline & middlewares', () => {
  function setupService(
    settingsOverride: (settings: AccountSettings) => void,
    chatScopes: Array<{ chatId: string, chatType: 'channel' | 'group' | 'user', folderIds: number[] }> = [],
    customMiddlewares: ResolverMiddleware[] = [],
  ) {
    const settings = generateDefaultAccountSettings()
    settingsOverride(settings)

    const ctx = createCoreContext(getMockEmptyDB, {} as unknown as Models, logger)
    ctx.setCurrentAccountId('account-1')
    vi.spyOn(ctx, 'getAccountSettings').mockResolvedValue(settings)

    vi.spyOn(chatModels, 'fetchChatScopesByAccountId').mockResolvedValue(Ok(chatScopes))
    vi.spyOn(chatMessageModels, 'recordMessages').mockImplementation(async (_db, _accountId, msgs) => {
      return msgs.map(m => ({
        id: `db-uuid-${m.chatId}-${m.platformMessageId}`,
        in_chat_id: m.chatId,
        platform_message_id: m.platformMessageId,
        created_at: 1000,
        updated_at: 1000,
        deleted_at: null,
      })) as any
    })

    const registry = useMessageResolverRegistry(logger)
    const service = createMessageResolverService(ctx, logger, registry, {
      middlewares: customMiddlewares,
    })

    return { ctx, registry, service }
  }

  it('filters mixed-chat batches per capability policy while preserving rawMessages alignment', async () => {
    const { registry, service } = setupService(
      (settings) => {
        settings.messageProcessing.capabilities.link = {
          mode: 'allowlist',
          chatIds: ['101'],
          folderIds: [],
          chatTypes: [],
        }
        settings.messageProcessing.capabilities.embedding = {
          mode: 'allowlist',
          chatIds: [],
          folderIds: [5],
          chatTypes: [],
        }
        settings.messageProcessing.capabilities.jieba = {
          mode: 'all',
          chatIds: [],
          folderIds: [],
          chatTypes: [],
        }
      },
      [
        { chatId: '101', chatType: 'channel', folderIds: [] },
        { chatId: '202', chatType: 'group', folderIds: [5] },
        { chatId: '303', chatType: 'user', folderIds: [] },
      ],
    )

    const linkSeen: Array<{ chatId: string, rawId: number }> = []
    const embeddingSeen: string[] = []
    const jiebaSeen: string[] = []

    registry.register('link', {
      phase: 'enrich',
      cost: 'paid-api',
      match: msg => /https?:\/\//.test(msg.content),
      run: async (opts) => {
        opts.messages.forEach((m, i) => {
          linkSeen.push({ chatId: m.chatId, rawId: opts.rawMessages[i].id })
        })
        return Ok([])
      },
    })
    registry.register('embedding', {
      phase: 'index',
      cost: 'paid-api',
      run: async (opts) => {
        embeddingSeen.push(...opts.messages.map(m => m.chatId))
        return Ok([])
      },
    })
    registry.register('jieba', {
      phase: 'index',
      cost: 'local',
      run: async (opts) => {
        jiebaSeen.push(...opts.messages.map(m => m.chatId))
        return Ok([])
      },
    })

    await service.processMessages([
      makeTelegramMessage(1, 101, 'check https://example.com'),
      makeTelegramMessage(2, 101, 'no url here'),
      makeTelegramMessage(3, 202, 'in folder 5 https://ignored-by-link.com'),
      makeTelegramMessage(4, 303, 'plain message'),
    ])

    // link: allowlist chat 101 + match URL -> only message 1
    expect(linkSeen).toEqual([{ chatId: '101', rawId: 1 }])
    // embedding: allowlist folder 5 -> only chat 202
    expect(embeddingSeen).toEqual(['202'])
    // jieba: mode 'all' -> all 4 messages
    expect(jiebaSeen.sort()).toEqual(['101', '101', '202', '303'])
  })

  it('enforces phase order and skips downstream dependent resolvers when upstream did not run for a chat', async () => {
    const executionOrder: string[] = []
    const photoEmbeddingSeen: string[] = []

    const { registry, service } = setupService((settings) => {
      settings.messageProcessing.capabilities.user = { mode: 'all', chatIds: [], folderIds: [], chatTypes: [] }
      settings.messageProcessing.capabilities.media = { mode: 'allowlist', chatIds: ['101'], folderIds: [], chatTypes: [] }
      settings.messageProcessing.capabilities['photo-embedding'] = { mode: 'all', chatIds: [], folderIds: [], chatTypes: [] }
    })

    registry.register('user', {
      phase: 'pre-persist',
      run: async () => {
        executionOrder.push('user')
        return Ok([])
      },
    })
    registry.register('media', {
      phase: 'enrich',
      run: async () => {
        executionOrder.push('media')
        return Ok([])
      },
    })
    registry.register('photo-embedding', {
      phase: 'index',
      dependsOn: ['media'],
      run: async (opts) => {
        executionOrder.push('photo-embedding')
        photoEmbeddingSeen.push(...opts.messages.map(m => m.chatId))
        return Ok([])
      },
    })

    await service.processMessages([
      makeTelegramMessage(10, 101, 'photo in allowlisted chat'),
      makeTelegramMessage(11, 202, 'photo in non-allowlisted chat'),
    ])

    expect(executionOrder).toEqual(['user', 'media', 'photo-embedding'])
    // Only chat 101 had media executed, so photo-embedding must skip chat 202.
    expect(photoEmbeddingSeen).toEqual(['101'])
  })

  it('runs only requested resolvers and bypasses off policy during explicit reprocess', async () => {
    const ran: string[] = []

    const { registry, service } = setupService((settings) => {
      settings.messageProcessing.capabilities.link = { mode: 'off', chatIds: [], folderIds: [], chatTypes: [] }
      settings.messageProcessing.capabilities.jieba = { mode: 'all', chatIds: [], folderIds: [], chatTypes: [] }
    })

    const linkResolver: MessageResolver = {
      phase: 'enrich',
      run: async () => {
        ran.push('link')
        return Ok([])
      },
    }
    const jiebaResolver: MessageResolver = {
      phase: 'index',
      run: async () => {
        ran.push('jieba')
        return Ok([])
      },
    }

    registry.register('link', linkResolver)
    registry.register('jieba', jiebaResolver)

    await service.processMessages(
      [makeTelegramMessage(1, 101, 'https://example.com')],
      { source: 'reprocess', resolvers: ['link'], forceRefetch: true },
    )

    expect(ran).toEqual(['link'])
  })

  it('preserves existing media and links during targeted reprocessing of another resolver', async () => {
    // Regression: targeted reprocessing previously upserted fresh Telegram placeholders
    // and wiped persisted media (queryId) and resolved links belonging to skipped resolvers.
    const { registry, service } = setupService((settings) => {
      settings.messageProcessing.capabilities['photo-embedding'] = { mode: 'off', chatIds: [], folderIds: [], chatTypes: [] }
    })

    const persistedMedia = [{ messageUUID: 'db-uuid-101-1', type: 'photo' as const, platformId: 'p1', queryId: 'stored-photo-id' }]
    const persistedLinks = [{ url: 'https://example.com', title: 'Example' }]

    const recordSpy = vi.spyOn(chatMessageModels, 'recordMessages').mockImplementationOnce(async (_db, _accountId, msgs) => {
      return msgs.map(m => ({
        id: `db-uuid-${m.chatId}-${m.platformMessageId}`,
        in_chat_id: m.chatId,
        platform_message_id: m.platformMessageId,
        media: persistedMedia,
        links: persistedLinks,
        created_at: 1000,
        updated_at: 1000,
        deleted_at: null,
      })) as any
    })

    let receivedMedia: unknown
    registry.register('photo-embedding', {
      phase: 'index',
      dependsOn: ['media'],
      run: async (opts) => {
        receivedMedia = opts.messages[0]?.media
        return Ok([])
      },
    })

    await service.processMessages(
      [makeTelegramMessage(1, 101, 'photo caption')],
      { source: 'reprocess', resolvers: ['photo-embedding'], forceRefetch: true },
    )

    expect(recordSpy).toHaveBeenCalledWith(
      expect.anything(),
      'account-1',
      expect.any(Array),
      { preserveMedia: true, preserveLinks: true },
    )
    expect(receivedMedia).toEqual(persistedMedia)
  })

  it('supports custom resolver middlewares in the pipeline', async () => {
    const events: string[] = []
    const customMiddleware: ResolverMiddleware = async (execCtx, next) => {
      events.push(`before:${execCtx.name}`)
      await next()
      events.push(`after:${execCtx.name}`)
    }

    const { registry, service } = setupService((settings) => {
      settings.messageProcessing.capabilities.jieba = { mode: 'all', chatIds: [], folderIds: [], chatTypes: [] }
    }, [], [customMiddleware])

    registry.register('jieba', {
      phase: 'index',
      run: async () => {
        events.push('run:jieba')
        return Ok([])
      },
    })

    await service.processMessages([makeTelegramMessage(1, 101, 'hello')])

    expect(events).toEqual(['before:jieba', 'run:jieba', 'after:jieba'])
  })
})
