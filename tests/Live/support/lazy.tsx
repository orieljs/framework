import { Component, Live } from '@orieljs/live'

/** A slow report: its mount() is what lazy loading puts off. `calls` records the hooks that ran. */
export class Revenue extends Component {
  static calls: string[] = []
  year = 0
  since: Date | null = null
  total = 0

  mount(params: { year?: number; since?: Date }): void {
    Revenue.calls.push(`mount:${params.year ?? ''}`)
    this.total = (params.year ?? 0) * 2
  }

  hydrate(): void {
    Revenue.calls.push('hydrate')
  }

  updating(path: string): void {
    Revenue.calls.push(`updating:${path}`)
  }

  updated(path: string): void {
    Revenue.calls.push(`updated:${path}`)
  }

  recount(): void {
    Revenue.calls.push('recount')
  }

  placeholder(params: { year?: number }) {
    return <div class="placeholder">Loading {params.year ?? ''}…</div>
  }

  render() {
    return (
      <div>
        {this.year}: {this.total} since {this.since?.toISOString() ?? '-'}
      </div>
    )
  }
}

/** Always lazy (Livewire's #[Lazy]), with the app's placeholder. */
export class Chart extends Component {
  static override lazy = true
  points = 0

  mount(): void {
    this.points = 3
  }

  render() {
    return <div class="chart">{this.points} points</div>
  }
}

/** Its placeholder is a div, the component a section: a lazy load would leave the placeholder's tag behind. */
export class Mismatched extends Component {
  static override lazy = true

  render() {
    return <section>Loaded</section>
  }
}

/** A full-page lazy component: the route parameters are its mount params. */
export class YearlyReport extends Component {
  static override lazy = true
  year = ''

  mount(params: { year?: string }): void {
    Revenue.calls.push(`report:${params.year ?? ''}`)
  }

  placeholder(params: { year?: string }) {
    return <section class="placeholder">Report {params.year ?? ''} on its way…</section>
  }

  render() {
    return <section>Report {this.year}</section>
  }
}

/** A dashboard embedding lazy children. */
export class Dashboard extends Component {
  title = 'Dashboard'

  render() {
    return (
      <main>
        <h1>{this.title}</h1>
        <Live component={Revenue} lazy year={2026} />
        <Live component={Chart} />
        <Live component={Chart} lazy={false} o:key="eager" />
      </main>
    )
  }
}
