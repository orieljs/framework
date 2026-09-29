import { Model } from './Eloquent/Model'

export type SeederClass = new () => Seeder

/**
 * A database seeder (database/seeders/*.ts): run() inserts data, call() runs other seeders. Seeders run with mass
 * assignment protection off, as with Laravel's db:seed.
 */
export abstract class Seeder {
  protected output: (line: string) => void = () => undefined

  abstract run(): Promise<void> | void

  setOutput(output: (line: string) => void): this {
    this.output = output
    return this
  }

  /** Runs other seeders in order, printing their names. */
  async call(...seeders: Array<SeederClass | SeederClass[]>): Promise<void> {
    for (const seeder of seeders.flat()) {
      this.output(`  ${seeder.name} RUNNING`)
      await new seeder().setOutput(this.output).invoke()
      this.output(`  ${seeder.name} DONE`)
    }
  }

  /** Runs other seeders without output. */
  async callSilent(...seeders: Array<SeederClass | SeederClass[]>): Promise<void> {
    for (const seeder of seeders.flat()) await new seeder().invoke()
  }

  /** Runs run() unguarded. */
  async invoke(): Promise<void> {
    await Model.unguarded(() => this.run())
  }
}
