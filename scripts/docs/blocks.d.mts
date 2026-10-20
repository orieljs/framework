export const CUT: string

export interface BlockInfo {
  lang: string
  title: string | undefined
  tab: string | undefined
  nocheck: boolean
  unknown: string[]
}

export interface Block extends BlockInfo {
  line: number
  column: number
  lines: string[]
}

export interface BlockFile {
  path: string
  lines: Array<{ text: string; md: number }>
}

export function parseInfo(info: string): BlockInfo
export function extractBlocks(markdown: string): Block[]
export function splitBlock(block: Block): { shown: string; files: BlockFile[]; problems: string[] }
