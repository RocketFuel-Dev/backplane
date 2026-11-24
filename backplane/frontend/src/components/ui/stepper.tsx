import * as React from "react"
import { Check } from "lucide-react"
import { cn } from "../../utils/cn"

interface Step {
  title: string
  description?: string
  status: 'pending' | 'current' | 'completed' | 'error'
}

interface StepperProps {
  steps: Step[]
  currentStep: number
  className?: string
  clickable?: boolean
  onStepClick?: (stepIndex: number) => void
}

const Stepper: React.FC<StepperProps> = ({ steps, currentStep, className, clickable = false, onStepClick }) => {
  return (
    <nav aria-label="Progress" className={cn("mb-8", className)}>
      <ol role="list" className="flex items-start justify-between">
        {steps.map((step, stepIdx) => {
          const StepWrapper = clickable ? 'button' : 'div'
          return (
            <li
              key={step.title}
              className={cn(
                "relative flex flex-col items-center",
                stepIdx !== steps.length - 1 ? "flex-1" : ""
              )}
            >
              {/* Connector Line */}
              {stepIdx !== steps.length - 1 && (
                <div
                  className="absolute top-4 left-12 right-0 h-0.5 -translate-y-1/2 -mr-12"
                  aria-hidden="true"
                >
                  <div
                    className={cn(
                      "h-full",
                      stepIdx < currentStep
                        ? "bg-primary"
                        : "bg-muted"
                    )}
                  />
                </div>
              )}

              <StepWrapper
                {...(clickable ? {
                  type: 'button',
                  onClick: () => onStepClick?.(stepIdx),
                  className: cn(
                    "flex flex-col items-center focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 rounded-lg p-1",
                    clickable ? "cursor-pointer hover:bg-muted/50" : ""
                  )
                } : {
                  className: "flex flex-col items-center"
                })}
              >
                {/* Step Circle */}
            <div className="relative z-10 flex h-8 w-8 items-center justify-center bg-background mb-2">
              {stepIdx < currentStep ? (
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary">
                  <Check className="h-4 w-4 text-primary-foreground" aria-hidden="true" />
                </div>
              ) : stepIdx === currentStep ? (
                <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-primary bg-background">
                  <span className="text-primary text-sm font-medium">
                    {stepIdx + 1}
                  </span>
                </div>
              ) : (
                <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-muted bg-background">
                  <span className="text-muted-foreground text-sm font-medium">
                    {stepIdx + 1}
                  </span>
                </div>
              )}
            </div>

            {/* Step Label */}
            <div className="text-center min-w-16 max-w-24 px-1">
              <p className={cn(
                "text-xs font-medium leading-tight",
                stepIdx <= currentStep
                  ? "text-primary"
                  : "text-muted-foreground"
              )}>
                {step.title}
              </p>
              {step.description && (
                <p className="text-xs text-muted-foreground mt-1 leading-tight">
                  {step.description}
                </p>
              )}
            </div>
              </StepWrapper>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

export { Stepper, type Step }
