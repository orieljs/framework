import { Mail } from '@orieljs/framework'
import { PostCreated } from '../Events/PostCreated'
import { WelcomeMail } from '../Mail/WelcomeMail'

export class SendPostCreatedMail {
  static listensTo = PostCreated
  queue = 'default'

  async handle(_event: PostCreated): Promise<void> {
    await Mail.to('author@example.com').send(new WelcomeMail('author'))
  }
}
