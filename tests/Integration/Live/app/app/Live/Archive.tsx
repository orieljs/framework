import { AbstractPaginator, Component, LengthAwarePaginator, Pagination, WithPagination } from '@orieljs/framework'

const ENTRIES = Array.from({ length: 12 }, (_, index) => `Entry ${index + 1}`)

/** Twelve entries, five a page, with no database: the page comes from the paginators' resolver, as in paginate(). */
export default class Archive extends WithPagination(Component) {
  static override title = 'Archive'

  render() {
    const page = AbstractPaginator.resolveCurrentPage()
    const entries = new LengthAwarePaginator(ENTRIES.slice((page - 1) * 5, page * 5), ENTRIES.length, 5, page)
    return (
      <main>
        <ul id="entries">
          {entries.items().map((entry) => (
            <li>{entry}</li>
          ))}
        </ul>
        <Pagination paginator={entries} />
      </main>
    )
  }
}
