import React from 'react'
import type { SiteDevice } from '../../types'

/**
 * The drawing for a device without one of its own (a media converter, a server, a switch with its own port list or
 * one that isn't rack-mounted): a box with its name and model, and its ports in a row as labelled squares, green where
 * a connection uses them.
 */

export interface DeviceBox { x: number; y: number; width: number; height: number }
type Point = { x: number; y: number }

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'

/** Text cut to fit a width, with an ellipsis. */
export const fit = (text: string, width: number, size: number, bold = false) => {
  const room = Math.floor(width / (size * (bold ? 0.62 : 0.56)))
  return text.length <= room ? text : `${text.slice(0, Math.max(1, room - 1))}…`
}

/** More ports than this are drawn compactly: two rows, no labels (a switch's 33). */
const DENSE = 8

/** Where each of the device's ports is drawn in a box: spread over the box's right part, the name on the left. */
export function devicePortPositions(device: SiteDevice, box: DeviceBox): Record<string, Point> {
  const ports = device.ports ?? []
  if (ports.length > DENSE) {
    // Two rows, odd ports on top as on a switch, over the box's right two thirds.
    const left = box.x + box.width * 0.34, cols = Math.ceil(ports.length / 2), step = (box.width * 0.66 - 8) / cols
    return Object.fromEntries(ports.map((port, i) => [port.label, { x: left + (Math.floor(i / 2) + 0.5) * step, y: box.y + box.height * (i % 2 ? 0.72 : 0.32) }]))
  }
  const left = box.x + box.width * 0.5
  const span = box.width * 0.5 - 10
  return Object.fromEntries(ports.map((port, i) => [port.label, { x: left + (i + 0.5) * (span / Math.max(ports.length, 1)), y: box.y + box.height / 2 + 4 }]))
}

interface GenericDeviceProps {
  device: SiteDevice
  box: DeviceBox
  /** Port labels a connection uses. */
  used: Set<string>
  /** The port squares' size; labels and text follow it. */
  portSize?: number
}

export const GenericDevice: React.FC<GenericDeviceProps> = ({ device, box, used, portSize = 14 }) => {
  const positions = devicePortPositions(device, box)
  const dense = (device.ports?.length ?? 0) > DENSE
  // Compact ports fit their row and column.
  const size = dense ? Math.min(portSize, box.height * 0.3, (box.width * 0.66 - 8) / Math.ceil(device.ports!.length / 2) * 0.8) : portSize
  const nameSize = Math.max(10, Math.min(18, box.height * 0.32))
  // Name and model share the box's left part with nothing else; cut to fit.
  const room = box.width * (dense ? 0.32 : 0.48) - 12
  return (
    <g>
      <rect x={box.x} y={box.y} width={box.width} height={box.height} rx={4}
        fill={device.kind === 'converter' ? '#eef2ff' : '#f8fafc'} stroke="#475569" strokeWidth={1.5}
        strokeDasharray={device.status === 'planned' ? '6 4' : undefined} />
      <text x={box.x + 8} y={box.y + box.height / 2 - 2} style={{ fontSize: `${nameSize}px`, fontWeight: 700, fontFamily: FONT }} className="fill-gray-900">
        {fit(device.hostname, room, nameSize, true)}
      </text>
      <text x={box.x + 8} y={box.y + box.height / 2 + nameSize * 0.9} style={{ fontSize: `${nameSize * 0.7}px`, fontFamily: FONT }} className="fill-gray-600">
        {fit([device.model, device.status === 'planned' ? 'planned' : null].filter(Boolean).join(' · '), room, nameSize * 0.7)}
      </text>
      {(device.ports ?? []).map(port => {
        const p = positions[port.label]!
        const on = used.has(port.label)
        return (
          <g key={port.id}>
            <rect x={p.x - size / 2} y={p.y - size / 2} width={size} height={size} rx={Math.min(2, size / 4)}
              fill={on ? '#22c55e' : '#94a3b8'} stroke={on ? '#15803d' : '#64748b'} strokeWidth={dense ? 0.5 : 1} />
            {dense ? <title>{port.label}</title> : (
              <text x={p.x} y={p.y - size / 2 - 3} textAnchor="middle" style={{ fontSize: `${Math.max(7, size * 0.6)}px`, fontFamily: FONT }} className="fill-gray-700">
                {port.label}
              </text>
            )}
          </g>
        )
      })}
    </g>
  )
}
