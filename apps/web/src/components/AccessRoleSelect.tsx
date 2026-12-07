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
    <select aria-label="Rôle" className="h-9 rounded-md border border-line bg-surface px-3 text-sm" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {all.map((r) => (
        <option key={r} value={r} disabled={!options.includes(r as never)}>
          {ROLE_LABELS[r] ?? r}
        </option>
      ))}
    </select>
  );
}
