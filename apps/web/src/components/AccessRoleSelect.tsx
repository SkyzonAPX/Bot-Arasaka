import { Select } from '@/components/ui/select';
import { ROLE_LABELS, assignableRoles } from '@/lib/roles';

export interface AccessRoleSelectProps {
  myRole: string | null;
  value: string;
  onChange: (role: string) => void;
  /** Rôle courant de la cible, conservé dans la liste même s'il n'est pas attribuable. */
  current?: string;
  disabled?: boolean;
}

export function AccessRoleSelect({ myRole, value, onChange, current, disabled }: AccessRoleSelectProps) {
  const options = assignableRoles(myRole);
  const all = current && !options.includes(current as never) ? [current, ...options] : options;
  return (
    <Select aria-label="Rôle" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {all.map((r) => (
        <option key={r} value={r} disabled={!options.includes(r as never)}>
          {ROLE_LABELS[r] ?? r}
        </option>
      ))}
    </Select>
  );
}
