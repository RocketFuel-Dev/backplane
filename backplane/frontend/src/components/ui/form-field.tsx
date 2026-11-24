import * as React from "react"
import { Label } from "./label"
import { cn } from "../../utils/cn"

interface FormFieldProps {
  children: React.ReactNode
  label?: string
  description?: string
  error?: string
  required?: boolean
  className?: string
  id?: string
}

const FormField: React.FC<FormFieldProps> = ({
  children,
  label,
  description,
  error,
  required,
  className,
  id
}) => {
  const fieldId = id || `field-${Math.random().toString(36).substr(2, 9)}`

  return (
    <div className={cn("space-y-2", className)}>
      {label && (
        <Label htmlFor={fieldId} className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
          {label}
          {required && <span className="text-destructive ml-1">*</span>}
        </Label>
      )}
      
      <div className="space-y-1">
        {React.cloneElement(children as React.ReactElement, { id: fieldId })}
        
        {description && (
          <p className="text-xs text-muted-foreground">
            {description}
          </p>
        )}
        
        {error && (
          <p className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}

export { FormField }
