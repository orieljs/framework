import { Component, Locked, TemporaryUploadedFile, WithFileUploads } from '@orieljs/live'

/** A profile photo and a gallery: validated as they arrive, previewed, then stored. */
export class ProfilePhoto extends WithFileUploads(Component) {
  photo: TemporaryUploadedFile | null = null
  gallery: TemporaryUploadedFile[] = []
  @Locked avatar: TemporaryUploadedFile | null = null
  stored: string[] = []

  /** Real-time validation: a photo that is no image shows its error as soon as it has uploaded. */
  async updatedPhoto(): Promise<void> {
    await this.validate({ photo: 'image|max:1024' })
  }

  async save(): Promise<void> {
    const { photo } = await this.validate({ photo: 'required|image|max:1024', gallery: 'array', 'gallery.*': 'image' })
    this.stored = [await photo.store('photos'), ...(await Promise.all(this.gallery.map((file) => file.store('gallery'))))]
    this.reset('photo', 'gallery')
  }

  render() {
    return (
      <form o:submit="save">
        <input type="file" o:model="photo" />
        {this.photo?.isPreviewable() ? <img id="preview" src={this.photo.temporaryUrl()} alt="Preview" /> : null}
        <input type="file" multiple o:model="gallery" />
        <p id="gallery">{this.gallery.map((file) => file.clientName).join(',')}</p>
        {this.errors.has('photo') ? <p id="error">{this.errors.first('photo')}</p> : null}
      </form>
    )
  }
}

/** A component that never asked for uploads. */
export class NoUploads extends Component {
  photo: unknown = null

  render() {
    return '<div></div>'
  }
}
