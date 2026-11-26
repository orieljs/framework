import type { Container, Filesystem, PutOptions, UploadedFile } from '@orieljs/contracts'
import { FilesystemManager as FilesystemManagerToken, ConfigRepository } from '@orieljs/contracts'
import { importOptional } from '@orieljs/support'
import { UnknownDiskError, UnknownFilesystemDriverError } from './errors'
import { LocalFilesystem } from './LocalFilesystem'
import { S3Filesystem, type S3ClientLike } from './S3Filesystem'
import { vercelBlobClient } from './vercelBlobClient'
import { VercelBlobFilesystem } from './VercelBlobFilesystem'

type DiskConfig = Record<string, unknown>
type Driver = (config: DiskConfig, name: string) => Filesystem

interface FilesystemsConfig {
  default: string
  disks: Record<string, DiskConfig>
}

/** `Storage`'s backing manager: resolves disks by name from `config('filesystems')`, lazily and cached. */
export class FilesystemManager implements FilesystemManagerToken {
  private readonly disks = new Map<string, Filesystem>()
  private readonly drivers = new Map<string, Driver>()

  constructor(private readonly container: Container) {
    this.drivers.set(
      'local',
      (config, name) =>
        new LocalFilesystem(
          {
            root: String(config.root ?? ''),
            url: config.url as string | undefined,
            visibility: config.visibility as 'public' | 'private' | undefined,
            serve: config.serve === true,
          },
          name,
        ),
    )
    this.drivers.set('s3', (config) => new S3Filesystem(() => this.buildS3Client(config), this.s3Config(config)))
    this.drivers.set('vercel-blob', (config) => {
      const token = (config.token as string | undefined) ?? process.env.BLOB_READ_WRITE_TOKEN
      return new VercelBlobFilesystem(vercelBlobClient(token), {
        token,
        url: config.url as string | undefined,
        root: config.root as string | undefined,
        visibility: config.visibility as 'public' | 'private' | undefined,
      })
    })
  }

  private async buildS3Client(config: DiskConfig): Promise<S3ClientLike> {
    const { S3Client } = await importOptional('@aws-sdk/client-s3', 'The s3 disk', () => import('@aws-sdk/client-s3'))
    const key = config.key as string | undefined
    const secret = config.secret as string | undefined
    return new S3Client({
      region: (config.region as string | undefined) ?? 'us-east-1',
      endpoint: config.endpoint as string | undefined,
      forcePathStyle: config.usePathStyleEndpoint as boolean | undefined,
      credentials: key && secret ? { accessKeyId: key, secretAccessKey: secret } : undefined,
    })
  }

  private s3Config(config: DiskConfig) {
    return {
      bucket: String(config.bucket ?? ''),
      region: config.region as string | undefined,
      url: config.url as string | undefined,
      endpoint: config.endpoint as string | undefined,
      usePathStyleEndpoint: config.usePathStyleEndpoint as boolean | undefined,
    }
  }

  private filesystemsConfig(): FilesystemsConfig {
    return this.container.make(ConfigRepository).get<FilesystemsConfig>('filesystems', { default: 'local', disks: {} })
  }

  disk(name?: string): Filesystem {
    const filesystemsConfig = this.filesystemsConfig()
    const diskName = name ?? filesystemsConfig.default
    let disk = this.disks.get(diskName)
    if (!disk) {
      const diskConfig = filesystemsConfig.disks[diskName]
      if (!diskConfig) throw new UnknownDiskError(diskName)
      const driverName = diskConfig.driver as string | undefined
      const driver = driverName ? this.drivers.get(driverName) : undefined
      if (!driver) throw new UnknownFilesystemDriverError(String(driverName))
      disk = driver(diskConfig, diskName)
      this.disks.set(diskName, disk)
    }
    return disk
  }

  extend(driver: string, factory: Driver): void {
    this.drivers.set(driver, factory)
  }

  exists(path: string): Promise<boolean> {
    return this.disk().exists(path)
  }
  missing(path: string): Promise<boolean> {
    return this.disk().missing(path)
  }
  get(path: string): Promise<string> {
    return this.disk().get(path)
  }
  getBytes(path: string): Promise<Uint8Array> {
    return this.disk().getBytes(path)
  }
  readStream(path: string): Promise<ReadableStream<Uint8Array>> {
    return this.disk().readStream(path)
  }
  put(path: string, contents: string | Uint8Array | ReadableStream<Uint8Array>, options?: PutOptions): Promise<boolean> {
    return this.disk().put(path, contents, options)
  }
  putFile(directory: string, file: UploadedFile, options?: PutOptions): Promise<string> {
    return this.disk().putFile(directory, file, options)
  }
  putFileAs(directory: string, file: UploadedFile, name: string, options?: PutOptions): Promise<string> {
    return this.disk().putFileAs(directory, file, name, options)
  }
  delete(paths: string | string[]): Promise<boolean> {
    return this.disk().delete(paths)
  }
  copy(from: string, to: string): Promise<boolean> {
    return this.disk().copy(from, to)
  }
  move(from: string, to: string): Promise<boolean> {
    return this.disk().move(from, to)
  }
  size(path: string): Promise<number> {
    return this.disk().size(path)
  }
  lastModified(path: string): Promise<Date> {
    return this.disk().lastModified(path)
  }
  mimeType(path: string): Promise<string | undefined> {
    return this.disk().mimeType(path)
  }
  url(path: string): string {
    return this.disk().url(path)
  }
  temporaryUrl(path: string, expiresAt: Date): Promise<string> {
    return this.disk().temporaryUrl(path, expiresAt)
  }
  files(directory?: string, recursive?: boolean): Promise<string[]> {
    return this.disk().files(directory, recursive)
  }
  directories(directory?: string, recursive?: boolean): Promise<string[]> {
    return this.disk().directories(directory, recursive)
  }
  makeDirectory(path: string): Promise<boolean> {
    return this.disk().makeDirectory(path)
  }
  deleteDirectory(path: string): Promise<boolean> {
    return this.disk().deleteDirectory(path)
  }
  path(path: string): string {
    return this.disk().path(path)
  }
}
