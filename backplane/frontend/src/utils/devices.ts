import type { SiteDevice } from '../types'

/** The site's switch: the first switch among its devices (installed ones come first), if any. */
export const siteSwitch = (site: { devices?: SiteDevice[] }): SiteDevice | undefined =>
  site.devices?.find(device => device.kind === 'switch')

/** The interfaces of each device a connection can end on (not converters, which sit in between), the site's switch first. */
export function deviceInterfaces(site: { devices?: SiteDevice[] }, generate: (model: string) => string[]): { device: SiteDevice; interfaces: string[] }[] {
  return (site.devices ?? []).filter(device => device.kind !== 'converter').map(device => ({
    device,
    // A profiled switch's interfaces follow its model; other devices list their own ports.
    interfaces: device.ports ? device.ports.map(port => port.label) : [...generate(device.model || 'Arista 7280CR3A-32S'), 'Management1'],
  }))
}

/** One select value for an interface on a device: the plain name on the site's switch, else device-qualified. */
export const interfaceValue = (site: { devices?: SiteDevice[] }, deviceId: string | undefined, iface: string) =>
  !deviceId || deviceId === siteSwitch(site)?.id ? iface : `${deviceId}::${iface}`

export const parseInterfaceValue = (value: string): { deviceId?: string; iface: string } => {
  const at = value.indexOf('::')
  return at < 0 ? { iface: value } : { deviceId: value.slice(0, at), iface: value.slice(at + 2) }
}
