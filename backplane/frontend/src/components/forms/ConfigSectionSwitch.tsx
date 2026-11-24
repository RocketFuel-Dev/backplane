import { useId } from 'react';
import { useIncludedSections, useSetIncludedSection } from '@/api/hooks';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';

type Section = 'allowlist' | 'snmp' | 'syslog';

/** Whether generated switch configs include a settings section (the management allowlist, SNMP or syslog). */
export function ConfigSectionSwitch({ section, className }: { section: Section; className?: string }) {
  const id = useId();
  const included = useIncludedSections();
  const set = useSetIncludedSection();
  const checked = included.data?.[section] ?? false;
  return (
    <div className={className}>
      <div className="flex items-center gap-2">
        <Switch id={id} checked={checked} disabled={included.isLoading || set.isPending}
          onCheckedChange={value => set.mutate({ [section]: value })} />
        <Label htmlFor={id}>Include in generated configs</Label>
      </div>
      {set.isError && <p role="alert" className="mt-1 text-sm text-destructive">{set.error.message}</p>}
    </div>
  );
}
