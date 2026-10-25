import { Component } from '@orieljs/framework'

/** The posts list: a title to add, saved by save(). */
export default class Posts extends Component {
  title = ''

  async save(): Promise<void> {
    await this.validate({ title: ['required', 'string', 'max:255'] })
    this.title = ''
  }

  render() {
    return (
      <form o:submit="save">
        <input type="text" o:model="title" />
        <button type="submit">Save</button>
      </form>
    )
  }
}
