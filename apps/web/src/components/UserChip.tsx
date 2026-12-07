import Link from 'next/link';
import { Avatar } from '@/components/ui/avatar';
import type { Identity } from '@/lib/identities';
import { cn } from '@/lib/utils';

/** Utilisateur Discord : avatar + nom (ou identifiant brut si inconnu). Lien vers la fiche quand `link` est vrai. */
export function UserChip({ id, identity, link = false, className }: { id: string | null | undefined; identity?: Identity | undefined; link?: boolean; className?: string }) {
  if (!id) return <span className="text-faint">—</span>;
  const isUser = /^\d{5,25}$/.test(id);
  const name = identity ? (identity.displayName ?? identity.username) : null;
  const body = (
    <span className={cn('inline-flex min-w-0 items-center gap-2', className)}>
      {isUser ? <Avatar src={identity?.avatar ?? null} name={name ?? '?'} size="xs" /> : <Avatar name="⚙" size="xs" />}
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-[13px] text-fg">{name ?? (isUser ? 'Membre inconnu' : id)}</span>
        {isUser && <span className="block truncate font-mono text-[10.5px] text-faint">{id}</span>}
      </span>
    </span>
  );
  return link && isUser ? <Link href={`/members/${id}`} className="rounded hover:underline" onClick={(e) => e.stopPropagation()}>{body}</Link> : body;
}
