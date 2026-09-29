export class UserRegistered {
  constructor(public readonly name: string) {}
}

export class SendWelcomeEmail {
  static listensTo = UserRegistered
  static ran: string[] = []
  handle(event: UserRegistered) {
    SendWelcomeEmail.ran.push(event.name)
  }
}
