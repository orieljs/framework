import { Command } from '@orieljs/console'

export class PrivateGreet extends Command {
  override readonly signature = 'private:greet {name}'
  #greeting = 'Hello'

  #greet(name: string): string {
    return `${this.#greeting}, ${name}!`
  }

  override handle() {
    this.line(this.#greet(String(this.argument('name'))))
    return 0
  }
}
