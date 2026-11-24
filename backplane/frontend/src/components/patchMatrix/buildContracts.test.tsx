import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { FiberDeployment } from '@shared/types'
import FiberSelectionPanel from './FiberSelectionPanel'
import { getAvailablePorts } from './PortRulesEngine'

const fiber = FiberDeployment.parse({
  id: 'test-fiber',
  metadata: { name: 'Test', type: 'dia', provider: 'Test provider', bandwidth: '100G', status: 'pending', installed_date: '' },
  circuit: { circuit_id: 'circuit', provider_reference: '', diversity: '', protection: '' },
  endpoints: [{ site_id: 'test-site', location: 'Test location', datacenter: 'Test DC' }],
})

it('renders fiber metadata and endpoint identity from the shared schema', () => {
  const html = renderToStaticMarkup(<FiberSelectionPanel availableFibers={[fiber]} currentAssignments={[]} onFiberDragStart={() => {}} dragState={null} />)
  expect(html).toContain('Test provider')
  expect(html).toContain('100G')
  expect(html).toContain('DIA')
  expect(html).toContain('test-site')
})

it('selects recommended valid ports without reusing occupied physical ports', () => {
  const ports = getAvailablePorts('dia', '100G', [{ fiberId: 'used', patchPanelPort: 1, switchInterface: 'Ethernet 9/1' }])
  expect(ports[0].interface).toBe('Ethernet 10/1')
  expect(ports.some(port => port.portNumber === 9)).toBe(false)
  expect(getAvailablePorts('dzx', '10G', []).map(port => port.portNumber)).toEqual([5, 7])
})
