import { Controller as BaseController } from '@orieljs/framework'

/** The base controller every generated controller extends: `await this.authorize('update', post)` comes from it. */
export abstract class Controller extends BaseController {}
