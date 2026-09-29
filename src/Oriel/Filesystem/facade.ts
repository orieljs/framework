import type { FilesystemManager } from '@orieljs/contracts'
import { FilesystemManager as FilesystemManagerToken } from '@orieljs/contracts'
import { facade } from '@orieljs/support'

/** The `Storage` facade (Laravel's `Illuminate\Support\Facades\Storage`). `Storage.disk('public')...`. */
export const Storage = facade<FilesystemManager>(FilesystemManagerToken)
