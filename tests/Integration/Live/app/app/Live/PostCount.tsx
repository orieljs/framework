import { Component, On } from '@orieljs/framework'

/** Listens for the event CreatePost dispatches. */
export default class PostCount extends Component {
  titles: string[] = []

  @On('post-created')
  created({ title }: { title: string }): void {
    this.titles.push(title)
  }

  render() {
    return <p id="posts">{this.titles.length === 0 ? 'No posts' : this.titles.join(', ')}</p>
  }
}
