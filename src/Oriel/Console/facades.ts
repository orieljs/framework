import { ConsoleKernel, Schedule as ScheduleToken } from '@orieljs/contracts'
import { facade } from '@orieljs/support'

/** Like Laravel's Artisan facade: the console kernel, under the name Laravel users expect. */
export const Artisan = facade(ConsoleKernel)
export const Schedule = facade(ScheduleToken)
