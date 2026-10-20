import { Component, TemporaryUploadedFile, WithFileUploads } from '@orieljs/live'

/** A photo with its preview and a gallery, uploaded through o:model on file inputs, then saved. */
export default class Uploads extends WithFileUploads(Component) {
  photo: TemporaryUploadedFile | null = null
  gallery: TemporaryUploadedFile[] = []
  saved = ''

  /** Real-time validation: an image that arrives clears the error an earlier upload left. */
  async updatedPhoto(): Promise<void> {
    await this.validate({ photo: 'nullable|image' })
  }

  ping(): void {}

  async save(): Promise<void> {
    const { photo } = await this.validate({ photo: 'required|image' })
    this.saved = await photo.store('photos')
    this.reset('photo', 'gallery')
  }

  render() {
    return (
      <div>
        <input id="photo" type="file" aria-label="Photo" class={this.photo === null ? 'file' : 'file chosen'} o:model="photo" />
        <span id="photo-loading" o:loading o:target="photo">
          Uploading…
        </span>
        {this.photo?.isPreviewable() ? <img id="preview" src={this.photo.temporaryUrl()} alt="Preview" /> : null}
        <input id="gallery" type="file" multiple aria-label="Gallery" o:model="gallery" />
        <p id="gallery-names">{this.gallery.map((file) => file.clientName).join(',')}</p>
        {this.errors.has('photo') ? <p id="error">{this.errors.first('photo')}</p> : null}
        <span id="pinging" o:loading o:target="ping">
          Pinging…
        </span>
        <span id="busy" o:loading>
          Busy…
        </span>
        <button id="save" type="button" o:click="save">
          Save
        </button>
        <p id="saved">{this.saved}</p>
      </div>
    )
  }
}
