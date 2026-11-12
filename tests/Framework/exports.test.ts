import * as framework from '@orieljs/framework'
import * as contracts from '@orieljs/framework/contracts'
import { expect, test } from 'vitest'

test('runtime API surface (update deliberately when adding exports)', () => {
  expect(Object.keys(framework).sort()).toEqual([
    'API_ROUTES_STUB', 'AboutCommand', 'AbstractPaginator', 'AccessGate', 'AddQueuedCookiesToResponse',
    'AllMailersFailedError', 'AlwaysProp', 'AnonymousNotifiable', 'Application', 'ApplicationBuilder', 'ArgonHasher',
    'Arr', 'ArraySessionHandler', 'ArrayTransport', 'Artisan', 'Attempting', 'Auth', 'AuthManager',
    'AuthServiceProvider', 'AuthenticatableModel', 'Authenticate', 'AuthenticateSession', 'AuthenticationError', 'Authorizable', 'AuthorizationError',
    'AuthorizationErrorImpl', 'Authorize', 'BaseJob', 'BaseLogger', 'BasePipeline', 'BaseRouter', 'BaseUrlGenerator',
    'Batch', 'BatchingUnavailableError', 'BcryptHasher', 'BelongsTo', 'BelongsToMany', 'BindingResolutionError',
    'Blueprint', 'BufferedConsoleOutput', 'Builder', 'BuiltinRuleObject', 'BunSqliteDatabase', 'Bus',
    'BusDispatcherImpl', 'BusError', 'BusServiceProvider', 'CACHE_TABLE_MIGRATION', 'CHAIN', 'Cache', 'CacheManager', 'CacheRateLimiter',
    'CacheRepositoryImpl', 'CacheServiceProvider', 'CallQueuedHandler', 'CallQueuedListener', 'CircularDependencyError',
    'ClassNameMap', 'ClassRegistry', 'ClosureCommand', 'ClosureKernel', 'Collection', 'ColumnDefinition', 'Command',
    'CommandNotFoundError', 'Component', 'ComponentNotFoundError', 'Computed', 'Config', 'Connection', 'ConsoleAbortedError', 'ConsoleKernelImpl', 'ConsoleServiceProvider',
    'Container', 'ContainerNotAvailableError', 'Controller', 'ControllerMethodNotFoundError', 'ConvertEmptyStringsToNull', 'Cookie',
    'CookieJar', 'CookieServiceProvider', 'CookieSessionHandler', 'CookieValuePrefix', 'CorruptComponentPayloadError', 'Crypt', 'CurrentDeviceLogout', 'Cursor',
    'CursorPaginator', 'DB', 'DEFAULT_MESSAGES', 'DailyRotatingStream', 'DatabaseBatchRepository',
    'DatabaseConfigError', 'DatabaseError', 'DatabaseFailedJobProvider', 'DatabaseJob', 'DatabaseLock',
    'DatabaseManagerImpl', 'DatabaseNotification', 'DatabaseNotificationChannel', 'DatabaseNotificationCollection',
    'DatabaseNotificationsRelation', 'DatabaseQueue', 'DatabaseServiceProvider',
    'DatabaseSessionHandler', 'DatabaseStore', 'DatabaseTokenRepository', 'DatabaseUnavailableError', 'DecryptError',
    'DeferProp', 'DiagnosingHealth', 'Dispatchable', 'ELEMENT', 'EloquentCollection', 'EloquentUserProvider', 'EmailVerificationRequest', 'EncryptCookies', 'EncryptError', 'EncryptHistory',
    'Encrypter', 'EncryptionServiceProvider', 'EnsureEmailIsVerified', 'ErrorBag', 'ErrorHandler', 'Event', 'EventDispatcherImpl',
    'EventServiceProvider', 'EventsNeedBusDispatcherError', 'EventsNeedClassRegistryError', 'ExceptionsConfiguration',
    'ExportError', 'Expression', 'Factory', 'Failed', 'FailoverTransport', 'Faker', 'FakerOverflowError', 'FileNotFoundError', 'FileNotPreviewableError',
    'FileSessionHandler', 'FileStore', 'FileViewFinder', 'FilesystemManager', 'FilesystemServiceProvider',
    'ForeignIdColumnDefinition', 'ForeignKeyDefinition', 'FormRequest', 'FormUploadedFile', 'Fragment', 'Gate',
    'GateResponse', 'GeneratorCommand', 'GenericLock', 'Grammar', 'GroupRegistrar', 'HandlePrecognitiveRequests', 'HasApiTokens', 'HasDatabaseNotifications', 'HasMany',
    'HasManyThrough', 'HasOne', 'HasOneOrMany', 'HasUlids', 'HasUuids', 'Hash', 'HashAlgorithmError', 'HashManager', 'HashingServiceProvider',
    'HelpCommand', 'HtmlString', 'HttpException', 'HttpKernelImpl', 'HttpRedirectResponse', 'HttpRedirector',
    'HttpResponseException', 'HttpResponseFactory', 'HttpServerError', 'HttpServiceProvider', 'Hub', 'IncomingRequest',
    'Inertia', 'InertiaError', 'InertiaHtml', 'InertiaMiddleware', 'InertiaPageResponse', 'InertiaResponseFactory',
    'InertiaServiceProvider', 'InvalidCacheConfigError', 'InvalidCastError', 'InvalidListenerError', 'InvalidLiveRequestError',
    'InvalidLogLevelError', 'InvalidPasswordError', 'InvalidRuleParameterError', 'InvalidSignatureError', 'InvalidUploadSignatureError', 'InvalidUrlSignatureError', 'InvalidViewError',
    'ItemNotFoundError', 'JOBS_TABLE_MIGRATION', 'JobClassNotFoundError', 'JobSerializationError', 'JoinClause', 'KEY_GENERATE_SIGNATURE',
    'LEVEL_SEVERITY', 'LazyCollection', 'LengthAwarePaginator', 'ListCommand', 'Live', 'LiveComponentManager', 'LiveComponentNotFoundError', 'LiveError', 'LiveServiceProvider', 'LocalFilesystem', 'LockTimeoutError', 'Locked', 'Lockout',
    'Log', 'LogChannelCycleError', 'LogManager', 'LogServiceProvider', 'LogTransport', 'LogicError', 'Login', 'Logout',
    'MIGRATION_CREATE_STUB', 'MIGRATION_STUB', 'MIGRATION_UPDATE_STUB', 'MODEL_EVENTS', 'Mail', 'MailManager',
    'MailMessage', 'MailNotificationChannel', 'MailQueueUnavailableError', 'MailServiceProvider',
    'MailUnavailableError', 'Mailable', 'MailerImpl', 'MakeCastCommand', 'MakeCommandCommand', 'MakeControllerCommand',
    'MakeEventCommand', 'MakeFactoryCommand', 'MakeJobCommand', 'MakeListenerCommand', 'MakeMailCommand',
    'MakeMiddlewareCommand', 'MakeModelCommand', 'MakeNotificationCommand', 'MakeObserverCommand', 'MakePolicyCommand',
    'MakeProviderCommand', 'MakeRequestCommand', 'MakeResourceCommand', 'MakeRuleCommand', 'MakeSeederCommand',
    'MakeTestCommand', 'ManuallyFailedError', 'MassAssignmentError', 'MaxAttemptsExceededError', 'MemoryStore',
    'MergeProp', 'MessageBagImpl', 'MethodNotAllowedHttpError', 'MethodNotCallableError', 'MiddlewareConfiguration', 'MiddlewareNotFoundError',
    'Migration', 'MigrationCreator', 'MigrationRepository', 'Migrator', 'MissingAppKeyError', 'MissingModelError', 'MissingPackageError',
    'MissingRecipientError', 'Model', 'ModelNotFoundError', 'ModelRegistry', 'MorphMany', 'MorphOne', 'MorphTo',
    'MultipleItemsFoundError', 'MySqlSchemaGrammar', 'NOTIFICATIONS_TABLE', 'NOTIFICATIONS_TABLE_MIGRATION', 'NodeConsoleInput',
    'NodeConsoleOutput', 'NotDatabaseNotifiableError', 'NotFoundHttpError', 'Notifiable', 'Notification',
    'NotificationDispatcherImpl', 'NotificationDispatcherUnavailableError', 'NotificationFacade',
    'NotificationQueueUnavailableError', 'NotificationsServiceProvider', 'NullFailedJobProvider', 'NullLogger',
    'NullQueue', 'OPERATORS', 'On', 'OnceProp', 'OptionalProp', 'OtherDeviceLogout', 'PERSISTENT_MIDDLEWARE', 'PERSONAL_ACCESS_TOKENS_MIGRATION', 'PREVIEW_URI', 'Pagination', 'Paginator', 'Password',
    'PasswordBroker', 'PasswordBrokerManager', 'PasswordReset', 'PasswordRule', 'PathTraversalError', 'PendingBatch', 'PendingChain',
    'PendingDispatch', 'PendingEvent', 'PersonalAccessToken', 'PinoLogger', 'PipelineError', 'PipelineServiceProvider', 'Pivot',
    'PostgresSchemaGrammar', 'PropertyNotUpdatableError', 'PropsResolver', 'ProviderBootError', 'ProviderRegisterError', 'QUEUE_JOB', 'QueryBuilder',
    'QueryError', 'Queue', 'QueueBase', 'QueueError', 'QueueListener', 'QueueManager', 'QueueServiceProvider', 'QueueUnavailableError',
    'Queueable', 'QueuedConsoleInput', 'QueuedMailSender', 'RESTART_CACHE_KEY', 'RateLimiter', 'RecoveryCodeUsed', 'RedirectIfAuthenticated', 'RedisJob',
    'RedisLock', 'RedisQueue', 'RedisRepository', 'RedisSessionHandler', 'RedisStore', 'RedisTaggedStore', 'Registered', 'Relation',
    'RelationNotFoundError', 'RelationNotLoadedError', 'RenameClasses', 'Repository', 'ResetPassword', 'Route', 'RouteDefinition',
    'RouteModelNotFoundError', 'RouteModelResolverImpl', 'RouteNotDefinedError', 'RoutesNotifications', 'RoutingError',
    'RoutingServiceProvider', 'Rule', 'S3Filesystem', 'SCHEDULE_INTERRUPT_KEY', 'SESSION_URI', 'SSR_RENDER_FAILED', 'STORAGE_LINK_SIGNATURE', 'Schedule', 'ScheduleClearCacheCommand',
    'ScheduleImpl', 'ScheduleInterruptCommand', 'ScheduleListCommand', 'ScheduleNameRequiredError', 'ScheduleRunCommand', 'ScheduleWorkCommand',
    'ScheduledEventImpl', 'Schema', 'SchemaBuilder', 'SchemaBuilderToken', 'SchemaGrammar', 'ScrollProp', 'Seeder', 'SendEmailVerificationNotification',
    'SendQueuedMailable', 'SendQueuedNotifications', 'ServiceProvider', 'Session', 'SessionGuard', 'SessionManager',
    'SessionMessageBag', 'SessionServiceProvider', 'SessionStore', 'SetCacheHeaders', 'SmtpTransport', 'SoftDeletingScope',
    'SqliteSchemaGrammar', 'SsrError', 'SsrHttpGateway', 'StackLogger', 'StartSession', 'Storage', 'Str', 'Stringable', 'SyncJob',
    'SyncQueue', 'TEMPORARY_UPLOAD_DEFAULTS', 'TWO_FACTOR_COLUMNS_MIGRATION', 'TagsNotSupportedError', 'TemporaryFileNotFoundError', 'TemporaryUploadedFile', 'TestCommand', 'TestRequestScope', 'Testable', 'ThrottleRequests', 'ThrottleRequestsError', 'TimeoutExceededError', 'TinkerCommand', 'TokenGuard',
    'TokenMismatchError', 'TokenRepository', 'TrimStrings', 'TsxView', 'TwoFactor', 'TwoFactorAppAlreadyEnabledError', 'TwoFactorAppDisabled', 'TwoFactorAppEnabled', 'TwoFactorAuthenticated', 'TwoFactorChallenge', 'TwoFactorChallenged', 'TwoFactorCode', 'TwoFactorFailed', 'TwoFactorManager', 'TypeGenerator', 'UNIQUE', 'UNIQUE_LOCK', 'UPDATE_URI', 'UPLOAD_URI',
    'USERS_TABLE_MIGRATION', 'UniqueJobsNeedCacheError', 'UniqueLock', 'UnknownCacheDriverError',
    'UnknownCacheStoreError', 'UnknownDiskError', 'UnknownFilesystemDriverError', 'UnknownLogChannelError',
    'UnknownLogDriverError', 'UnknownMailTransportError', 'UnknownMailerError', 'UnknownNotificationChannelError',
    'UnknownQueueConnectionError', 'UnknownQueueDriverError', 'UnknownValidationRuleError',
    'UnrenderableNotificationDataError', 'UnrenderableNotificationMailError', 'UnsupportedCipherError',
    'UnsupportedOperationError', 'UploadAlreadyStoredError', 'UploadValidationError', 'UrlGenerationError', 'VERCEL_FUNCTION_LIMIT', 'ValidateSignature', 'Validated', 'ValidationErrorImpl', 'ValidationException', 'ValidationFactoryImpl',
    'ValidationServiceProvider', 'Validator', 'ValidatorImpl', 'VercelBlobFilesystem', 'VercelServiceProvider', 'Verified', 'VerifyCsrfToken', 'VerifyEmail', 'View', 'ViewFactoryImpl',
    'ViewFactoryUnavailableError', 'ViewNotFoundError', 'ViewRenderError', 'ViewServiceProvider', 'Vite', 'ViteError',
    'ViteHtml', 'WORKER_DISCOVERY_DIRECTORIES', 'WithFileUploads', 'WithPagination', 'WithoutOverlapping', 'Worker', '__', 'abort', 'abortIf', 'abortUnless',
    'addApiRouting', 'allowGuests', 'app', 'applyExceptionCallbacks', 'applyMiddlewareCallbacks', 'applyReplacements',
    'auth', 'back', 'bcrypt', 'blobStoreUrl', 'buildVercelOutput', 'builtinRules', 'bunRuntime', 'cache', 'castGet', 'castSet', 'classNameOf', 'classNames',
    'clientAddress', 'collect', 'columnKey', 'compareRoutes', 'componentName', 'config', 'contentDisposition', 'cookie',
    'createDailyChannel', 'createDialect', 'createElement', 'createPayload', 'createSingleChannel',
    'createStderrChannel', 'createToken', 'csrfField', 'csrfToken', 'currentContainer', 'currentLogContext',
    'currentRequest', 'currentVite', 'databaseConfigDefaults', 'debugPage', 'decodePayload', 'decrypt',
    'defaultAttributeName', 'defaultListenerOptions', 'defaultLockFactory', 'defaultProviders', 'defaultWorkerOptions', 'delaySeconds',
    'describeError', 'deserialize', 'detectRuntime', 'discoverClasses', 'discoverFactories', 'discoverJobs',
    'discoverListeners', 'discoverPolicies', 'dispatch', 'dispatchRoute', 'dispatchSync', 'e', 'encodePayload',
    'encrypt', 'enumValues', 'env', 'errorBagFrom', 'errors', 'escapeHtml', 'event', 'exceedsJsonDepth', 'expandWildcardKeys', 'exportSite',
    'extensionFromMime', 'facade', 'fake', 'filterRouteList', 'formatAddress', 'formatDate',
    'formatDateTime', 'formatRouteList', 'formatTimestamp', 'fromEntries', 'generateAppKey', 'generateModelTypes',
    'getMorphAlias', 'getMorphedModel', 'guessTable', 'hashInfo', 'healthResponse', 'inertia', 'inertiaBody',
    'inertiaHead', 'inject', 'ipMatches', 'isBlank', 'isBun', 'isDateCast', 'isElement', 'isEmptyValue', 'isEquivalent',
    'isHtmlable', 'isJsonCast', 'isListenerClass', 'isListenerTuple', 'isModel', 'isPrecognitive', 'isQueueable', 'isQueueableListener',
    'isTableRebuild', 'isUnique', 'isUploadedFileLike', 'joinDiskPath', 'keyGenerateHandler', 'listenerOptionsFrom', 'live', 'loadRelations', 'loadRoutesFrom', 'logger',
    'makeFailedJobProvider', 'meetsLevel', 'mergeGroup', 'mergeLogContext', 'mergeRecursive', 'methodField',
    'migrationDatePrefix', 'minimalPage', 'modelEventName', 'morphMap', 'nodeRequestHandler', 'normalizeAddress', 'normalizeAddresses',
    'normalizeBackoff', 'normalizeLists', 'normalizePath', 'normalizeUri', 'now', 'old', 'openSqlite',
    'optionalCookieJar', 'optionalSession', 'orderForBindings', 'parseArgv', 'parseBracketKey', 'parseCookieHeader',
    'parseDateTime', 'parseKey', 'parseParameters', 'parseRuleSpec', 'parseSignature', 'passwordVerify', 'persistentMiddleware', 'prepareValue',
    'queueConfigDefaults', 'queueOptionsOf', 'raw', 'rawSql', 'rawWithBindings', 'redirect', 'registerHttpCommands',
    'registerKeyGenerateCommand', 'registerMigrationCommands', 'registerModelTypesCommand', 'registerQueueCommands',
    'registerStorageLinkCommand', 'renderContent', 'renderError', 'renderToStream', 'renderToString', 'request',
    'requestScope', 'resolveArguments', 'resolveDiskPath', 'resolveMiddleware', 'resolveMorphClass', 'resolveOptions',
    'resourceRoutes', 'response', 'restoreJob', 'restoreValue', 'retry', 'roundTrip', 'route', 'routeListRows',
    'runConsole', 'runConsoleAndExit', 'runMiddleware', 'runSeeder', 'sanitize', 'sendEmailVerificationUsing',
    'sendNotification', 'serialize', 'serializeContext', 'serializeCookie', 'serializeDate', 'serializeValue', 'serve',
    'serveBun', 'serveNode', 'servePublicFile', 'session', 'setClientAddress', 'stackFrames', 'statusFor', 'statusText',
    'storageLinkHandler', 'styleString', 'substituteBindings', 'suggest', 'summarizeValidation', 'tap',
    'toNotifiableList', 'toResponse', 'toWebRequest', 'tokenableType', 'totpCode', 'transformLeaves', 'url',
    'usePaginationResolvers', 'validateRequiredArguments', 'value', 'view', 'vite', 'viteReactRefresh', 'withHeaders',
    'workerOptionsFrom', 'writeResponse',
  ])
})

test('collisions are aliased, not dropped', () => {
  for (const name of ['EventDispatcherImpl', 'BusDispatcherImpl', 'NotificationDispatcherImpl', 'HttpKernelImpl', 'ConsoleKernelImpl', 'ViewFactoryImpl', 'CacheRepositoryImpl', 'SessionStore', 'rawSql', 'raw', 'QueryBuilder', 'ModelNotFoundError', 'DatabaseManagerImpl', 'RouteModelResolverImpl']) {
    expect(framework, name).toHaveProperty(name)
  }
})

test('the names generated stubs import exist', () => {
  for (const name of ['Command', 'Artisan', 'Schedule', 'Queueable', 'Dispatchable', 'Mailable', 'MailMessage', 'Notification', 'Seeder', 'Factory', 'Model', 'FormRequest', 'Migration', 'Schema', 'Route', 'serve', 'runConsoleAndExit', 'Component', 'Live']) {
    expect(framework, name).toHaveProperty(name)
  }
  expect(typeof framework.Notification.send).toBe('function') // the base class carries the facade statics
})

test('Component is the Live base class; View\'s function-component type is ViewComponent', async () => {
  const live = await import('@orieljs/live')
  expect(framework.Component).toBe(live.Component)
  expect(framework.Live).toBe(live.Live)
  expect(framework.LiveServiceProvider).toBe(live.LiveServiceProvider)
  // Inertia keeps ComponentNotFoundError; Live's 404 is LiveComponentNotFoundError.
  expect(framework.ComponentNotFoundError).not.toBe(framework.LiveComponentNotFoundError)
})

test('contracts subpath re-exports tokens', () => {
  expect(contracts.HttpKernel.description).toBe('Http.Kernel')
  expect(typeof contracts.token).toBe('function')
})
