import { Component } from '@orieljs/framework'

/** Embedded by name ('posts.create-post'): registered from app/Live at boot. */
export default class CreatePost extends Component {
  title = ''

  async save(): Promise<void> {
    const { title } = await this.validate<{ title: string }>({ title: 'required|min:3' })
    this.dispatch('post-created', { title })
    this.reset('title')
  }

  render() {
    return (
      <form o:submit="save">
        <input id="title" o:model="title" />
        {this.errors.has('title') ? <p id="error">{this.errors.first('title')}</p> : null}
        <button id="save" type="submit">Save</button>
      </form>
    )
  }
}
