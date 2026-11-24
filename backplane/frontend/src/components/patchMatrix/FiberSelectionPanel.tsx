// FiberSelectionPanel.tsx - Available fibers management panel
import React, { useMemo, useState } from 'react';
import { FiberDeployment } from '../../types';
import { CurrentAssignment } from './PortRulesEngine';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { 
  Cable, 
  Search, 
  Grip,
  Globe,
  ArrowLeftRight,
  Building,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../ui/collapsible';

interface DragState {
  fiberId: string;
  phase: 'fiber-to-patch' | 'patch-to-switch';
  hoveredPort?: string;
}

interface FiberSelectionPanelProps {
  availableFibers: FiberDeployment[];
  currentAssignments: CurrentAssignment[];
  onFiberDragStart: (fiberId: string) => void;
  dragState: DragState | null;
  className?: string;
}

const FiberSelectionPanel: React.FC<FiberSelectionPanelProps> = ({
  availableFibers,
  currentAssignments,
  onFiberDragStart,
  dragState,
  className = '',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'dia' | 'wave' | 'dzx'>('all');
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    available: true,
    assigned: false,
  });

  // Get assigned fiber IDs
  const assignedFiberIds = useMemo(() => {
    return new Set(currentAssignments.map(assignment => assignment.fiberId));
  }, [currentAssignments]);

  // Filter and categorize fibers
  const { availableFiltered, assignedFiltered } = useMemo(() => {
    // Ensure availableFibers is an array
    const fibersArray = Array.isArray(availableFibers) ? availableFibers : [];
    const available = fibersArray.filter(fiber => !assignedFiberIds.has(fiber.id));
    const assigned = fibersArray.filter(fiber => assignedFiberIds.has(fiber.id));

    const filterFibers = (fibers: FiberDeployment[]) => {
      return fibers.filter(fiber => {
        // Search filter
        const searchMatch = !searchQuery || 
          fiber.metadata?.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          fiber.metadata?.provider?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          fiber.circuit?.circuit_id?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          fiber.id.toLowerCase().includes(searchQuery.toLowerCase());

        // Type filter
        const typeMatch = filterType === 'all' || 
          fiber.metadata?.type === filterType;

        return searchMatch && typeMatch;
      });
    };

    return {
      availableFiltered: filterFibers(available),
      assignedFiltered: filterFibers(assigned),
    };
  }, [availableFibers, assignedFiberIds, searchQuery, filterType]);

  // Get connection type icon
  const getConnectionIcon = (type: string) => {
    switch (type) {
      case 'dia':
        return <Globe className="h-3 w-3" />;
      case 'wave':
        return <ArrowLeftRight className="h-3 w-3" />;
      case 'dzx':
        return <Building className="h-3 w-3" />;
      default:
        return <Cable className="h-3 w-3" />;
    }
  };

  // Get connection type color
  const getConnectionColor = (type: string) => {
    switch (type) {
      case 'dia':
        return 'bg-red-500';
      case 'wave':
        return 'bg-green-500';
      case 'dzx':
        return 'bg-purple-500';
      default:
        return 'bg-gray-500';
    }
  };

  // Handle drag start
  const handleDragStart = (e: React.DragEvent, fiberId: string) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', fiberId);
    onFiberDragStart(fiberId);
  };

  // Render fiber item
  const renderFiberItem = (fiber: FiberDeployment, isAssigned: boolean = false) => {
    const connectionType = fiber.metadata?.type || 'unknown';
    const isDragging = dragState?.fiberId === fiber.id;
    const isCurrentAssignment = assignedFiberIds.has(fiber.id);

    return (
      <div
        key={fiber.id}
        draggable={!isAssigned}
        onDragStart={(e) => handleDragStart(e, fiber.id)}
        className={`
          p-3 rounded-lg border transition-all duration-200 cursor-move
          ${isDragging 
            ? 'bg-blue-50 border-blue-300 scale-105 shadow-md' 
            : isCurrentAssignment
              ? 'bg-green-50 border-green-200'
              : 'bg-white border-gray-200 hover:border-gray-300 hover:shadow-sm'
          }
          ${isAssigned ? 'opacity-75 cursor-not-allowed' : ''}
        `}
      >
        {/* Header with drag handle and type badge */}
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center space-x-2">
            <Grip className="h-4 w-4 text-gray-400" />
            <Badge 
              variant="outline" 
              className={`gap-1 ${getConnectionColor(connectionType)} text-white border-0`}
            >
              {getConnectionIcon(connectionType)}
              {connectionType.toUpperCase()}
            </Badge>
          </div>
          
          {isCurrentAssignment && (
            <Badge variant="default" className="bg-green-500 text-white text-xs">
              Assigned
            </Badge>
          )}
        </div>

        {/* Fiber name and ID */}
        <div className="mb-2">
          <h4 className="font-medium text-sm text-gray-900 truncate">
            {fiber.metadata?.name || fiber.id}
          </h4>
          {fiber.metadata?.name && (
            <p className="text-xs text-gray-500 truncate">ID: {fiber.id}</p>
          )}
        </div>

        {/* Circuit details */}
        <div className="space-y-1">
          <div className="flex justify-between items-center">
            <span className="text-xs text-gray-600">Provider:</span>
            <span className="text-xs font-medium text-gray-900">
              {fiber.metadata?.provider || 'Unknown'}
            </span>
          </div>
          
          <div className="flex justify-between items-center">
            <span className="text-xs text-gray-600">Bandwidth:</span>
            <span className="text-xs font-medium text-gray-900">
              {fiber.metadata?.bandwidth || 'Unknown'}
            </span>
          </div>

          {fiber.circuit?.circuit_id && (
            <div className="flex justify-between items-center">
              <span className="text-xs text-gray-600">Circuit:</span>
              <span className="text-xs font-mono text-gray-900 truncate max-w-20">
                {fiber.circuit.circuit_id}
              </span>
            </div>
          )}
        </div>

        {/* Endpoints summary */}
        {fiber.endpoints && fiber.endpoints.length > 0 && (
          <div className="mt-2 pt-2 border-t border-gray-100">
            <div className="text-xs text-gray-600 mb-1">Endpoints:</div>
            <div className="space-y-0.5">
              {fiber.endpoints.slice(0, 2).map((endpoint, index) => (
                <div key={index} className="text-xs text-gray-700 truncate">
                  {endpoint.site_id} - {endpoint.location}
                </div>
              ))}
              {fiber.endpoints.length > 2 && (
                <div className="text-xs text-gray-500">
                  +{fiber.endpoints.length - 2} more
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`fiber-selection-panel ${className}`}>
      <Card className="h-full">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Cable className="h-5 w-5" />
            Fiber Selection
          </CardTitle>
          
          {/* Search and filter controls */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search fibers..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 h-9"
              />
            </div>
            
            <div className="flex space-x-1">
              {(['all', 'dia', 'wave', 'dzx'] as const).map(type => (
                <Button
                  key={type}
                  variant={filterType === type ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setFilterType(type)}
                  className="flex-1 h-7 text-xs gap-1"
                >
                  {type !== 'all' && getConnectionIcon(type)}
                  {type.toUpperCase()}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-3 space-y-4">
          {/* Available Fibers Section */}
          <Collapsible 
            open={expandedSections.available}
            onOpenChange={(open) => setExpandedSections(prev => ({ ...prev, available: open }))}
          >
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="w-full justify-between p-2 h-auto">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="bg-blue-50">
                    {availableFiltered.length}
                  </Badge>
                  <span className="font-medium">Available for Assignment</span>
                </div>
                {expandedSections.available ? 
                  <ChevronUp className="h-4 w-4" /> : 
                  <ChevronDown className="h-4 w-4" />
                }
              </Button>
            </CollapsibleTrigger>
            
            <CollapsibleContent className="space-y-2 mt-2">
              {availableFiltered.length > 0 ? (
                availableFiltered.map(fiber => renderFiberItem(fiber, false))
              ) : (
                <div className="text-center py-8">
                  <Cable className="h-8 w-8 text-gray-400 mx-auto mb-2" />
                  <p className="text-sm text-gray-500 mb-1">No available fibers</p>
                  <p className="text-xs text-gray-400">
                    {searchQuery || filterType !== 'all' 
                      ? 'Try adjusting your filters'
                      : 'All fibers are assigned or none available'
                    }
                  </p>
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>

          {/* Already Assigned Section */}
          {assignedFiltered.length > 0 && (
            <Collapsible 
              open={expandedSections.assigned}
              onOpenChange={(open) => setExpandedSections(prev => ({ ...prev, assigned: open }))}
            >
              <CollapsibleTrigger asChild>
                <Button variant="ghost" className="w-full justify-between p-2 h-auto">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="bg-green-50">
                      {assignedFiltered.length}
                    </Badge>
                    <span className="font-medium">Currently Assigned</span>
                  </div>
                  {expandedSections.assigned ? 
                    <ChevronUp className="h-4 w-4" /> : 
                    <ChevronDown className="h-4 w-4" />
                  }
                </Button>
              </CollapsibleTrigger>
              
              <CollapsibleContent className="space-y-2 mt-2">
                {assignedFiltered.map(fiber => renderFiberItem(fiber, true))}
              </CollapsibleContent>
            </Collapsible>
          )}

          {/* Drag instruction */}
          <div className="mt-4 p-3 bg-blue-50 rounded-lg border-2 border-dashed border-blue-200">
            <div className="flex items-start space-x-2">
              <Grip className="h-4 w-4 text-blue-600 mt-0.5 flex-shrink-0" />
              <div>
                <p className="text-sm font-medium text-blue-900 mb-1">
                  How to assign fibers:
                </p>
                <div className="text-xs text-blue-700 space-y-0.5">
                  <p>1. Drag fiber to patch panel port</p>
                  <p>2. Drag from patch panel to switch port</p>
                  <p>3. System validates and saves connection</p>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default FiberSelectionPanel;
