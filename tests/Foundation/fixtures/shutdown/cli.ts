// The skeleton's `oriel` entry: run the command, shut the app down, exit with the command's code.
import { runConsoleAndExit } from '@orieljs/framework'
import { createApp } from './app'

await runConsoleAndExit(await createApp())
