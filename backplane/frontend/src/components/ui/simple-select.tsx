import React from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './select'

export interface SelectOption {
  value: string
  label: string
}

export interface SimpleSelectProps {
  value?: string
  onChange?: (value: string) => void
  onValueChange?: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  disabled?: boolean
  name?: string
}

// Simple Select wrapper that accepts options prop for easy form usage
const SimpleSelect = React.forwardRef<HTMLButtonElement, SimpleSelectProps>(
  ({ value, onChange, onValueChange, options, placeholder, disabled, name, ...props }, ref) => {
    const handleValueChange = (newValue: string) => {
      onChange?.(newValue)
      onValueChange?.(newValue)
    }

    // Filter out options with empty string values to prevent Radix UI error
    const validOptions = options.filter(option => option.value !== '')
    
    // If current value is empty string, treat as undefined for Radix UI
    const displayValue = (value === '' || value === undefined) ? undefined : value

    // Extract placeholder from empty string options
    const placeholderOption = options.find(option => option.value === '')
    const finalPlaceholder = placeholder || placeholderOption?.label || "Select..."

    return (
      <Select 
        value={displayValue} 
        onValueChange={handleValueChange}
        disabled={disabled}
        name={name}
        {...props}
      >
        <SelectTrigger ref={ref}>
          <SelectValue placeholder={finalPlaceholder} />
        </SelectTrigger>
        <SelectContent>
          {validOptions.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }
)

SimpleSelect.displayName = 'SimpleSelect'

export { SimpleSelect }
