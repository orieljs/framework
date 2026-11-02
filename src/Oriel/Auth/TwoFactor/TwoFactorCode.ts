import type { Notification } from '@orieljs/contracts'

let toMailCallback: ((notifiable: unknown, code: string, minutes: number) => unknown) | undefined

/** The emailed sign-in code. */
export class TwoFactorCode implements Notification {
  /** Build the mail yourself (e.g. a MailMessage from the Notifications component). */
  static toMailUsing(callback: ((notifiable: unknown, code: string, minutes: number) => unknown) | undefined): void {
    toMailCallback = callback
  }

  constructor(
    readonly code: string,
    readonly minutes: number,
  ) {}

  via(): string[] {
    return ['mail']
  }

  toMail(notifiable: unknown): unknown {
    if (toMailCallback !== undefined) return toMailCallback(notifiable, this.code, this.minutes)
    return {
      subject: 'Your sign-in code',
      lines: [`Your sign-in code is ${this.code}.`, `It works once, for ${this.minutes} minutes.`],
      outroLines: ["If you didn't just try to sign in, someone else knows your password: change it."],
    }
  }
}
