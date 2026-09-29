import type { NotificationDispatcher } from '@orieljs/contracts'
import { NotificationDispatcher as NotificationDispatcherToken } from '@orieljs/contracts'
import { facade } from '@orieljs/support'

/**
 * The plain facade over NotificationDispatcher. App code normally uses the `Notification` base class's statics
 * instead (one `Notification` export is both the base class and the facade); this stays exported for code that
 * wants the contract-typed proxy (getFacadeRoot(), swap()).
 */
export const NotificationFacade = facade<NotificationDispatcher>(NotificationDispatcherToken)
