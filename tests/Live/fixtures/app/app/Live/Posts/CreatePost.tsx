import { Component, Locked } from '@orieljs/live'

export default class CreatePost extends Component {
  static override title = 'New post'

  title = ''
  @Locked author = 'ann'

  async save(): Promise<void> {
    const data = await this.validate<{ title: string }>({ title: 'required|min:3' })
    this.dispatch('post-created', { title: data.title })
    this.reset('title')
  }

  cancel(): void {
    this.redirect('/posts', { navigate: true })
  }

  render() {
    return (
      <form o:submit="save">
        <input o:model="title" value={this.title} />
        {this.errors.has('title') ? <p class="error">{this.errors.first('title')}</p> : null}
      </form>
    )
  }
}
