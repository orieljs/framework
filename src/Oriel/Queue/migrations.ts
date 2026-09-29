/**
 * Text of Laravel 11's `0001_01_01_000002_create_jobs_table` migration, for the skeleton's
 * `database/migrations/0001_01_01_000002_create_jobs_table.ts`. Database owns migrations, so Queue ships the text
 * (the C2 skeleton step writes it); it is not compiled here.
 */
export const JOBS_TABLE_MIGRATION = `import { Migration, Schema } from '@orieljs/framework'

export default class extends Migration {
  async up() {
    await Schema.create('jobs', (t) => {
      t.id()
      t.string('queue').index()
      t.longText('payload')
      t.unsignedTinyInteger('attempts')
      t.unsignedInteger('reserved_at').nullable()
      t.unsignedInteger('available_at')
      t.unsignedInteger('created_at')
    })

    await Schema.create('job_batches', (t) => {
      t.string('id').primary()
      t.string('name')
      t.integer('total_jobs')
      t.integer('pending_jobs')
      t.integer('failed_jobs')
      t.longText('failed_job_ids')
      t.mediumText('options').nullable()
      t.integer('cancelled_at').nullable()
      t.integer('created_at')
      t.integer('finished_at').nullable()
    })

    await Schema.create('failed_jobs', (t) => {
      t.id()
      t.string('uuid').unique()
      t.text('connection')
      t.text('queue')
      t.longText('payload')
      t.longText('exception')
      t.timestamp('failed_at').useCurrent()
    })
  }

  async down() {
    await Schema.dropIfExists('jobs')
    await Schema.dropIfExists('job_batches')
    await Schema.dropIfExists('failed_jobs')
  }
}
`
