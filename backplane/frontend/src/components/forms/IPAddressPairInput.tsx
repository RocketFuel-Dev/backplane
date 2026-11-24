import { useState, useEffect } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { AlertCircle, CheckCircle2, ArrowRight } from 'lucide-react'
import { cn } from '@/utils/cn'

interface IPAddressPairInputProps {
  localIP: string
  remoteIP: string
  onLocalIPChange: (value: string) => void
  onRemoteIPChange: (value: string) => void
  localLabel?: string
  remoteLabel?: string
  subnetMask?: number
  disabled?: boolean
}

export function IPAddressPairInput({
  localIP,
  remoteIP,
  onLocalIPChange,
  onRemoteIPChange,
  localLabel = 'Local IP Address',
  remoteLabel = 'Remote IP Address',
  subnetMask = 31,
  disabled = false
}: IPAddressPairInputProps) {
  const [localValid, setLocalValid] = useState(true)
  const [remoteValid, setRemoteValid] = useState(true)
  const [sameSubnet, setSameSubnet] = useState(true)

  // Validate IP address format
  const validateIP = (ip: string): boolean => {
    if (!ip) return false
    
    // Extract IP without CIDR notation if present
    const ipOnly = ip.split('/')[0]
    const parts = ipOnly.split('.')
    
    if (parts.length !== 4) return false
    
    return parts.every(part => {
      const num = parseInt(part, 10)
      return !isNaN(num) && num >= 0 && num <= 255
    })
  }

  // Check if two IPs are in the same subnet
  const checkSubnet = (ip1: string, ip2: string, mask: number): boolean => {
    if (!validateIP(ip1) || !validateIP(ip2)) return false
    
    const extractIP = (ip: string) => ip.split('/')[0]
    const ipToNumber = (ip: string): number => {
      const parts = extractIP(ip).split('.').map(Number)
      return (parts[0] << 24) + (parts[1] << 16) + (parts[2] << 8) + parts[3]
    }
    
    const ip1Num = ipToNumber(ip1)
    const ip2Num = ipToNumber(ip2)
    const maskBits = 0xffffffff << (32 - mask)
    
    return (ip1Num & maskBits) === (ip2Num & maskBits)
  }

  useEffect(() => {
    const local = validateIP(localIP)
    const remote = validateIP(remoteIP)
    
    setLocalValid(local || !localIP)
    setRemoteValid(remote || !remoteIP)
    
    if (local && remote && localIP && remoteIP) {
      setSameSubnet(checkSubnet(localIP, remoteIP, subnetMask))
    } else {
      setSameSubnet(true) // Don't show error if IPs aren't entered yet
    }
  }, [localIP, remoteIP, subnetMask])

  return (
    <div className="space-y-4">
      <Card className="border-2">
        <CardContent className="pt-6">
          <div className="grid grid-cols-1 md:grid-cols-[1fr,auto,1fr] gap-4 items-end">
            {/* Local IP */}
            <div className="space-y-2">
              <Label htmlFor="local-ip">
                {localLabel}
                <span className="text-muted-foreground text-xs ml-2">
                  (with /{subnetMask})
                </span>
              </Label>
              <div className="relative">
                <Input
                  id="local-ip"
                  type="text"
                  value={localIP}
                  onChange={(e) => onLocalIPChange(e.target.value)}
                  placeholder={`10.10.10.1/${subnetMask}`}
                  disabled={disabled}
                  className={cn(
                    localIP && !localValid ? 'border-destructive focus-visible:ring-destructive' : ''
                  )}
                />
                {localIP && (
                  <div className="absolute right-3 top-3">
                    {localValid ? (
                      <CheckCircle2 className="h-4 w-4 text-green-600" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-destructive" />
                    )}
                  </div>
                )}
              </div>
              {localIP && !localValid && (
                <p className="text-xs text-destructive">Invalid IP address format</p>
              )}
            </div>

            {/* Arrow */}
            <div className="hidden md:flex items-center justify-center pb-2">
              <ArrowRight className="h-5 w-5 text-muted-foreground" />
            </div>

            {/* Remote IP */}
            <div className="space-y-2">
              <Label htmlFor="remote-ip">
                {remoteLabel}
                <span className="text-muted-foreground text-xs ml-2">
                  (with /{subnetMask})
                </span>
              </Label>
              <div className="relative">
                <Input
                  id="remote-ip"
                  type="text"
                  value={remoteIP}
                  onChange={(e) => onRemoteIPChange(e.target.value)}
                  placeholder={`10.10.10.2/${subnetMask}`}
                  disabled={disabled}
                  className={cn(
                    remoteIP && !remoteValid ? 'border-destructive focus-visible:ring-destructive' : ''
                  )}
                />
                {remoteIP && (
                  <div className="absolute right-3 top-3">
                    {remoteValid ? (
                      <CheckCircle2 className="h-4 w-4 text-green-600" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-destructive" />
                    )}
                  </div>
                )}
              </div>
              {remoteIP && !remoteValid && (
                <p className="text-xs text-destructive">Invalid IP address format</p>
              )}
            </div>
          </div>

          {/* Subnet validation message */}
          {localIP && remoteIP && localValid && remoteValid && (
            <div className="mt-4 pt-4 border-t">
              {sameSubnet ? (
                <div className="flex items-center space-x-2 text-sm text-green-600">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>IPs are in the same /{subnetMask} subnet</span>
                </div>
              ) : (
                <div className="flex items-center space-x-2 text-sm text-destructive">
                  <AlertCircle className="h-4 w-4" />
                  <span>Warning: IPs are not in the same /{subnetMask} subnet</span>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

