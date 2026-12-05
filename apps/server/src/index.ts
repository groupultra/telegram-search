import type { Log, Logger } from '@guiiai/logg'
import type { Config, RuntimeFlags } from '@tg-search/common'

import process from 'node:process'

import figlet from 'figlet'

import { initLogger, LoggerFormat, setGlobalHookPostLog, useLogger } from '@guiiai/logg'
import { createBotRegistry, setBotRegistryInstance } from '@tg-search/bot'
import { DatabaseType, parseEnvFlags, parseEnvToConfig } from '@tg-search/common'
import { createDatabaseAdministration, models } from '@tg-search/core'
import { emitOtelLog } from '@tg-search/observability'
import { registerOtel } from '@tg-search/observability/node'
import { plugin as wsPlugin } from 'crossws/server'
import { defineEventHandler, H3, serve } from 'h3'

import pkg from '../package.json' with { type: 'json' }

import { disconnectAllAccounts, findAccountByDbAccountId, findReusableSingleUserAccount, getAccountContext, getOrCreateAccount } from './account'
import { v1api } from './apis/v1'
import { setupWsRoutes } from './app'
import { authConfigFromEnv } from './auth/config'
import { mountOAuth } from './oauth'
import { createRemoteApplication } from './remote/application'
import { createRuntimeLease } from './sessions/lease'
import { createOAuthRuntimeResolver } from './sessions/resolver'
import { restoreTelegramSessions } from './sessions/restore'
import { createTelegramSessionStore } from './sessions/store'
import { getDB, initDrizzle } from './storage/drizzle'
import { getMediaStorage, initMediaStorage } from './storage/media'
import { removeHyperLinks, toSnakeCaseFields } from './utils/fields'

function setupErrorHandlers(logger: Logger): void {
  const handleError = (error: unknown, type: string) => {
    logger.withError(error).error(type)
  }

  process.on('uncaughtException', error => handleError(error, 'Uncaught exception'))
  process.on('unhandledRejection', error => handleError(error, 'Unhandled rejection'))
}

async function configureServer(logger: Logger, flags: RuntimeFlags, config: Config) {
  const app = new H3({
    debug: flags.isDebugMode,
    onRequest(event) {
      const path = event.url.pathname
      const method = event.req.method

      logger.withFields({
        method,
        path,
      }).debug('Request started')
    },
    onError(error, event) {
      const path = event.url.pathname
      const method = event.req.method

      const status = error instanceof Error && 'statusCode' in error
        ? (error as { statusCode: number }).statusCode
        : 500

      logger.withFields({
        method,
        path,
        status,
        error: error instanceof Error ? error.message : 'Unknown error',
      }).error('Request failed')
    },
  })

  const serverStartedAt = new Date().toISOString()

  app.get('/health', defineEventHandler(() => {
    return Response.json({
      success: true,
      startedAt: serverStartedAt,
      uptimeSeconds: Math.floor(process.uptime()),
    })
  }))

  const authConfig = authConfigFromEnv(process.env)
  if (authConfig.mode === 'none') {
    // Single-user mode: the Web UI and media routes stay open and no remote API or MCP endpoint exists.
    app.mount('/v1', v1api(getDB(), models, getMediaStorage()))
    setupWsRoutes(app, config, {
      resolveExistingRuntime: async () => {
        const reusable = findReusableSingleUserAccount()
        return reusable ? { ...reusable, restoring: false } : undefined
      },
    })
    return { app }
  }

  const applications = new Map<string, ReturnType<typeof createRemoteApplication>>()
  const database = createDatabaseAdministration({
    db: getDB(),
    logger,
    concurrently: config.database.type === DatabaseType.POSTGRES,
  })
  const getApplication = (accountId: string) => {
    const existing = applications.get(accountId)
    if (existing)
      return existing
    const application = createRemoteApplication(getDB(), accountId, database)
    applications.set(accountId, application)
    return application
  }
  const { guard, resolveSessionAccountId, issueSignInTicket } = await mountOAuth(app, { db: getDB(), config: authConfig, getApplication })
  app.use(guard.requireSession(['/v1/photos/', '/v1/stickers/']))
  app.mount('/v1', v1api(getDB(), models, getMediaStorage()))
  const sessions = createTelegramSessionStore({ db: getDB(), secret: authConfig.secret, logger })

  // Reconnects the accounts that were logged in before this start, so MCP and remote clients do not wait for a browser.
  // The lease keeps a still-running previous instance and this one from using the same Telegram keys at once.
  const lease = createRuntimeLease({ db: getDB(), logger })
  let stopping = false
  let leaseHeld = false
  let startupRestoreDone = false

  const resolveExistingRuntime = createOAuthRuntimeResolver({
    resolveSessionAccountId,
    findLiveAccount: findAccountByDbAccountId,
    sessions,
    getAccount: runtimeKey => getOrCreateAccount(runtimeKey, config, sessions),
    hasLease: () => leaseHeld,
    isStartupRestoreDone: () => startupRestoreDone,
    isStopping: () => stopping,
    logger,
  })
  setupWsRoutes(app, config, { authorize: guard.authorizeWebSocket, issueSignInTicket, sessions, resolveExistingRuntime })
  logger.withFields({ publicUrl: authConfig.publicUrl }).log('OAuth authorization, MCP, and remote API enabled')

  const restoreSessions = async () => {
    try {
      if (await lease.acquire()) {
        leaseHeld = true
        await restoreTelegramSessions({ sessions, getAccount: runtimeKey => getOrCreateAccount(runtimeKey, config, sessions), logger, isStopping: () => stopping })
      }
    }
    finally {
      startupRestoreDone = true
    }
  }
  const releaseRuntime = async () => {
    stopping = true
    leaseHeld = false
    await disconnectAllAccounts()
    await lease.release()
  }
  return { app, restoreSessions, releaseRuntime }
}

async function bootstrap() {
  figlet.text('Telegram Search', (_, result) => {
    // eslint-disable-next-line no-console
    console.log(`\n${result}\nv${pkg.version}\n`)
  })

  const flags = parseEnvFlags(process.env)
  initLogger(flags.logLevel, flags.logFormat)
  const logger = useLogger().useGlobalConfig()

  const config = parseEnvToConfig(process.env, logger)

  if (process.env.OTEL_ENABLED === 'true') {
    logger.log('OTEL is enabled')

    const otelDebug = process.env.OTEL_DEBUG === 'true' || undefined
    registerOtel({ version: pkg.version, debug: otelDebug })

    setGlobalHookPostLog((log: Log, formattedOutput: string) => {
      const fieldsSnake = toSnakeCaseFields(log.fields)

      if (flags.logFormat === LoggerFormat.Pretty) {
        const rawContext = removeHyperLinks(log.context)
        const rawFields = formattedOutput?.split(log.message)[1]?.trim()
        const message = `[${rawContext}] ${log.message} ${rawFields}`

        emitOtelLog(log.level, rawContext, message, fieldsSnake)
      }
      else {
        emitOtelLog(log.level, log.context, formattedOutput, fieldsSnake)
      }
    })
  }

  await initDrizzle(logger, config, flags)

  await initMediaStorage(logger, config)

  setupErrorHandlers(logger)

  // Initialize Grammy bot (non-blocking, no-op if TELEGRAM_BOT_TOKEN not set)
  const botRegistry = createBotRegistry({
    config,
    getDB,
    getAccountContext,
    logger,
  })
  setBotRegistryInstance(botRegistry)
  await botRegistry.start()

  const { app, restoreSessions, releaseRuntime } = await configureServer(logger, flags, config)

  const port = process.env.PORT ? Number(process.env.PORT) : 3000
  const hostname = process.env.HOST || '0.0.0.0'
  const reusePort = process.env.REUSE_PORT === 'true'

  const server = serve(app, {
    port,
    hostname,
    plugins: [
      // @ts-expect-error - the .crossws property wasn't extended in types
      wsPlugin({ resolve: async req => (await app.fetch(req)).crossws }),
    ],
    reusePort,
    gracefulShutdown: {
      forceTimeout: 500,
      gracefulTimeout: 500,
    },
  })

  // Wait for the server to complete initialization and successfully bind to the port
  await server.ready()

  logger.withFields({ port, hostname }).log('Server started')

  // In the background: a browser that reconnects meanwhile joins the runtime being restored.
  void restoreSessions?.().catch(error => logger.withError(error).error('Failed to restore Telegram sessions'))

  const shutdown = async () => {
    logger.log('Shutting down server gracefully...')
    await botRegistry.stop()
    // Disconnect Telegram before the next instance may restore the same sessions.
    await releaseRuntime?.().catch(error => logger.withError(error).error('Failed to release the Telegram runtime'))
    server.close()
    process.exit(0)
  }
  process.prependListener('SIGINT', shutdown)
  process.prependListener('SIGTERM', shutdown)

  return app
}

bootstrap().catch((error) => {
  console.error('Failed to start server:', error)
  process.exit(1)
})
