import { useEffect, useState } from 'react'

/**
 * A command with a Copy button: it copies the command and says "Copied" for two seconds. Where the
 * browser offers no clipboard (plain http) or refuses the write, it stays on "Copy".
 */
export default function CopyButton({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <button type="button" className="copy" onClick={() => void navigator.clipboard?.writeText(command).then(() => setCopied(true), () => {})}>
      <code>{command}</code>
      <span className="copy-label">{copied ? 'Copied' : 'Copy'}</span>
    </button>
  )
}
