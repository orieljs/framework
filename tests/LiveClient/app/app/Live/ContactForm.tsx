import { Component } from '@orieljs/live'

export default class ContactForm extends Component {
  name = ''
  search = ''
  email = ''
  tags: string[] = []
  saved = ''
  searches = 0

  updatedSearch(): void {
    this.searches++
  }

  async save(): Promise<void> {
    const data = await this.validate<{ name: string }>({ name: 'required|min:3' })
    this.saved = data.name
    this.reset('name')
  }

  render() {
    return (
      <form o:submit="save">
        <input id="name" o:model="name" />
        <input id="search" o:model-live-debounce-50ms="search" />
        <input id="email" o:model-blur="email" />
        <input id="tag-a" type="checkbox" value="a" o:model="tags" />
        <input id="tag-b" type="checkbox" value="b" o:model="tags" />
        <p id="state">{JSON.stringify({ name: this.name, search: this.search, email: this.email, tags: this.tags, searches: this.searches })}</p>
        <p id="saved">{this.saved}</p>
        {this.errors.has('name') ? <p id="error">{this.errors.first('name')}</p> : null}
        <button id="submit" type="submit">Save</button>
      </form>
    )
  }
}
