import { allowlistRange } from '../../../../shared/deviceSettings'

/** What a typed allowlist entry covers: one address, or a range from its first address (as the config writes it). */
export function AllowlistCoverage({ value, className = '' }: { value: string; className?: string }) {
  const typed = value.trim()
  if (!typed) return null
  const range = allowlistRange(typed)
  const [ok, text] = !range ? [false, 'An IPv4 address (e.g. 192.0.2.10) or a range (e.g. 198.51.100.0/24)']
    : !range.aligned ? [false, `A range starts at its first address: ${range.first}/${typed.split('/')[1]}`]
      : [true, range.count === 1 ? `One address: ${range.first}` : `${range.first} to ${range.last} (${range.count.toLocaleString()} addresses)`]
  return <p className={`text-sm ${ok ? 'text-muted-foreground' : 'text-destructive'} ${className}`}>{text}</p>
}
