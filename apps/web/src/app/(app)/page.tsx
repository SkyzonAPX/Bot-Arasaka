'use client';

import { Activity, ArrowDownRight, ArrowUpRight, Bot, CircleCheck, CircleSlash, FileClock, Gavel, MessageSquarePlus, ScrollText, Search, ShieldAlert, ShieldCheck, UserMinus, UserPlus, Users, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { MembersChart, SanctionsChart } from '@/components/StatsCharts';
import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { UserChip } from '@/components/UserChip';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { actionIcon, actionLabel } from '@/lib/auditLabels';
import { useAuth } from '@/lib/auth';
import { formatDate, SANCTION_LABELS } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useIdentities } from '@/lib/identities';
import { useRealtime } from '@/lib/realtime';
import type { AuditRowDto, CursorPage, Overview, Page, SanctionRow } from '@/lib/types';
import { cn } from '@/lib/utils';

const ago = (iso: string): string => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86_400) return `il y a ${Math.floor(s / 3600)} h`;
  return `il y a ${Math.floor(s / 86_400)} j`;
};

function Sparkline({ values, tone }: { values: number[]; tone: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / span) * 24 - 2}`).join(' ');
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="h-7 w-full" aria-hidden>
      <polyline points={pts} fill="none" stroke={tone} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function Stat({ icon: Icon, label, value, note, spark, tone = '#8e8e98' }: { icon: LucideIcon; label: string; value: string | number; note?: ReactNode; spark?: number[]; tone?: string }) {
  return (
    <div className="flex flex-col justify-between rounded-xl border border-line bg-surface p-4">
      <div className="flex items-center gap-2 text-[12.5px] text-muted"><Icon className="h-4 w-4" aria-hidden />{label}</div>
      <p className="mt-2 font-display text-[28px] font-semibold leading-none tracking-tight tabular">{value}</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <div className="text-xs text-muted">{note}</div>
        {spark && <div className="w-20 shrink-0"><Sparkline values={spark} tone={tone} /></div>}
      </div>
    </div>
  );
}

function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return <div className="space-y-2">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>;
}

interface Config { logging: { enabled: boolean }; security: { enabled: boolean }; tickets: { enabled: boolean }; automations: { enabled: boolean } }

function Row({ href, children }: { href?: string; children: ReactNode }) {
  const cls = 'flex items-center gap-3 rounded-lg px-2 py-2 transition-colors';
  return href ? <Link href={href} className={cn(cls, 'hover:bg-hover')}>{children}</Link> : <div className={cls}>{children}</div>;
}

export default function OverviewPage() {
  const { me, can } = useAuth();
  const { data, error, mutate } = useApi<Overview>('/api/v1/overview', { refreshInterval: 60_000 });
  const sanctions = useApi<Page<SanctionRow>>(can('sanction.view') ? '/api/v1/sanctions?page=0&pageSize=6' : null, { refreshInterval: 60_000 });
  const audit = useApi<CursorPage<AuditRowDto>>(can('audit.read') ? '/api/v1/audit?limit=6' : null, { refreshInterval: 60_000 });
  const activity = useApi<Page<{ id: string; category: string; summary: string; createdAt: string }>>(can('log.read') ? '/api/v1/logs?page=0&pageSize=8' : null, { refreshInterval: 60_000 });
  const health = useApi<{ status: string }>('/api/v1/health', { refreshInterval: 30_000, shouldRetryOnError: false });
  const config = useApi<Config>(can('config.read') ? '/api/v1/config' : null);
  const security = useApi<{ level: 'normal' | 'enhanced' | 'lockdown' }>(can('security.read') ? '/api/v1/security' : null);
  const rules = useApi<{ rules: { enabled: boolean }[] }>(can('automod.read') ? '/api/v1/automod/rules' : null);
  useRealtime(['sanction.created', 'sanction.reverted', 'member.joined', 'member.left', 'audit.recorded'], () => {
    void mutate();
    void sanctions.mutate();
    void audit.mutate();
    void activity.mutate();
  });

  const ids = [...(sanctions.data?.items.flatMap((s) => [s.targetId, s.moderatorId]) ?? []), ...(audit.data?.items.flatMap((a) => [a.actorId, a.targetId]) ?? [])];
  const identities = useIdentities(ids);

  const joins = data?.members.reduce((n, m) => n + m.joins, 0) ?? 0;
  const leaves = data?.members.reduce((n, m) => n + m.leaves, 0) ?? 0;
  const net = joins - leaves;
  const counts = data?.members.map((m) => m.memberCount) ?? [];
  const name = me.user.globalName ?? me.user.username;

  const modules: { label: string; state: 'on' | 'off' | 'unknown'; detail?: string; href?: string }[] = [
    ...(config.data ? [
      { label: 'Anti-raid', state: config.data.security.enabled ? 'on' : 'off', detail: security.data ? { normal: 'Niveau normal', enhanced: 'Niveau renforcé', lockdown: 'Verrouillage actif' }[security.data.level] : undefined, href: '/security' } as const,
      { label: 'Journalisation', state: config.data.logging.enabled ? 'on' : 'off', href: '/logs' } as const,
      { label: 'Tickets', state: config.data.tickets.enabled ? 'on' : 'off', href: '/tickets' } as const,
      { label: 'Automatisations', state: config.data.automations.enabled ? 'on' : 'off', href: '/config' } as const,
    ] : []),
    ...(rules.data ? [{ label: 'Automodération', state: rules.data.rules.some((r) => r.enabled) ? 'on' : 'off', detail: `${rules.data.rules.filter((r) => r.enabled).length}/${rules.data.rules.length} règles actives`, href: '/automod' } as const] : []),
  ];

  const quick: { href: string; label: string; icon: LucideIcon; show: boolean }[] = [
    { href: '/members', label: 'Rechercher un membre', icon: Search, show: can('member.view') },
    { href: '/moderation', label: 'Ouvrir la modération', icon: Gavel, show: can('member.view') },
    { href: '/audit', label: 'Consulter l’audit', icon: ScrollText, show: can('audit.read') },
    { href: '/security', label: 'Anti-raid', icon: ShieldCheck, show: can('security.read') },
    { href: '/messages/new', label: 'Envoyer un message', icon: MessageSquarePlus, show: can('messages.manage') },
    { href: '/logs', label: 'Logs du serveur', icon: FileClock, show: can('log.read') },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Vue d’ensemble" description={`Bonjour ${name}. Voici l’état de ${data?.guild.name ?? 'votre serveur'} en ce moment.`} />
      {error ? (
        <p role="alert" className="text-sm text-danger">Impossible de charger les statistiques.</p>
      ) : !data ? (
        <div className="space-y-4"><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div><Skeleton className="h-72" /></div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat icon={Users} label="Membres" value={data.guild.memberCount.toLocaleString('fr-FR')} spark={counts} tone="#d6243f"
              note={<span className={cn('inline-flex items-center gap-0.5', net > 0 ? 'text-success' : net < 0 ? 'text-danger' : '')}>{net > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : net < 0 ? <ArrowDownRight className="h-3.5 w-3.5" /> : null}{net > 0 ? '+' : ''}{net} sur 30 j</span>} />
            <Stat icon={UserPlus} label="Arrivées (30 j)" value={joins} spark={data.members.map((m) => m.joins)} tone="#3fb97c" />
            <Stat icon={UserMinus} label="Départs (30 j)" value={leaves} spark={data.members.map((m) => m.leaves)} tone="#ec5a5f" />
            <Stat icon={ShieldAlert} label="Sanctions actives" value={data.activeSanctions ?? '—'} note={data.activeSanctions === null ? 'Réservé au staff de modération' : undefined} />
          </div>

          <div className="grid gap-4 xl:grid-cols-[1fr_21rem]">
            <div className="min-w-0 space-y-4">
              <MembersChart overview={data} />
              <SanctionsChart overview={data} />
            </div>
            <div className="space-y-4">
              <Panel title="État de la plateforme">
                <ul className="space-y-1 text-[13px]">
                  <li className="flex items-center justify-between rounded-lg px-2 py-1.5">
                    <span className="flex items-center gap-2 text-muted"><Activity className="h-4 w-4" aria-hidden />API et base de données</span>
                    {health.error ? <Badge tone="danger">Dégradé</Badge> : health.data ? <Badge tone="success">Opérationnel</Badge> : <Skeleton className="h-5 w-20" />}
                  </li>
                  <li className="flex items-center justify-between rounded-lg px-2 py-1.5">
                    <span className="flex items-center gap-2 text-muted"><Bot className="h-4 w-4" aria-hidden />Serveur Discord</span>
                    <span className="text-fg">{data.guild.name}</span>
                  </li>
                </ul>
                <p className="mt-2 px-2 text-xs text-faint">L’état du bot est déduit de l’API : elle répond et lit les données du serveur.</p>
              </Panel>
              <Panel title="Modules">
                {modules.length === 0 ? (
                  <p className="text-[13px] text-muted">{config.isLoading || rules.isLoading ? 'Chargement…' : 'L’état des modules est réservé aux permissions de configuration.'}</p>
                ) : (
                  <ul className="-mx-2 text-[13px]">
                    {modules.map((m) => (
                      <li key={m.label}>
                        <Row href={m.href ?? ''}>
                          {m.state === 'on' ? <CircleCheck className="h-4 w-4 text-success" aria-hidden /> : <CircleSlash className="h-4 w-4 text-faint" aria-hidden />}
                          <span className="flex-1">{m.label}{m.detail && <span className="block text-xs text-faint">{m.detail}</span>}</span>
                          <Badge tone={m.state === 'on' ? 'success' : 'neutral'}>{m.state === 'on' ? 'Actif' : 'Désactivé'}</Badge>
                        </Row>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
              <Panel title="Actions rapides">
                <div className="-mx-2 grid grid-cols-1 gap-0.5 text-[13px]">
                  {quick.filter((q) => q.show).map((q) => (
                    <Row key={q.href} href={q.href}><q.icon className="h-4 w-4 text-muted" aria-hidden />{q.label}</Row>
                  ))}
                </div>
              </Panel>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {can('sanction.view') && (
              <Panel title="Dernières sanctions" action={<Link href="/sanctions" className="text-xs text-muted hover:text-fg">Tout voir</Link>}>
                {!sanctions.data ? <ListSkeleton /> : sanctions.data.items.length === 0 ? (
                  <p className="py-6 text-center text-[13px] text-muted">Aucune sanction enregistrée.</p>
                ) : (
                  <ul className="-mx-2">
                    {sanctions.data.items.map((s) => (
                      <li key={s.id}>
                        <Row href={`/members/${s.targetId}`}>
                          <Badge tone={s.type === 'BAN' || s.type === 'KICK' ? 'danger' : s.type === 'WARN' ? 'warning' : 'neutral'}>{SANCTION_LABELS[s.type] ?? s.type}</Badge>
                          <span className="min-w-0 flex-1"><UserChip id={s.targetId} identity={identities[s.targetId]} /></span>
                          <span className="shrink-0 text-xs text-faint" title={formatDate(s.createdAt)}>{ago(s.createdAt)}</span>
                        </Row>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}
            {can('audit.read') && (
              <Panel title="Événements administratifs" action={<Link href="/audit" className="text-xs text-muted hover:text-fg">Ouvrir l’audit</Link>}>
                {!audit.data ? <ListSkeleton /> : audit.data.items.length === 0 ? (
                  <p className="py-6 text-center text-[13px] text-muted">Aucune action enregistrée.</p>
                ) : (
                  <ul className="-mx-2">
                    {audit.data.items.map((a) => {
                      const Icon = actionIcon(a.action);
                      const actor = identities[a.actorId];
                      return (
                        <li key={a.id}>
                          <Row href="/audit">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-elevated text-muted"><Icon className="h-3.5 w-3.5" aria-hidden /></span>
                            <span className="min-w-0 flex-1 leading-tight">
                              <span className="block truncate text-[13px]">{actionLabel(a.action)}</span>
                              <span className="block truncate text-xs text-faint">{actor ? (actor.displayName ?? actor.username) : a.actorId}</span>
                            </span>
                            {a.outcome !== 'success' && <Badge tone={a.outcome === 'denied' ? 'warning' : 'danger'}>{a.outcome === 'denied' ? 'Refusé' : 'Échec'}</Badge>}
                            <span className="shrink-0 text-xs text-faint" title={formatDate(a.at)}>{ago(a.at)}</span>
                          </Row>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            )}
          </div>

          {can('log.read') && (
            <Panel title="Activité récente" action={<Link href="/logs" className="text-xs text-muted hover:text-fg">Tous les logs</Link>}>
              {!activity.data ? <ListSkeleton rows={4} /> : activity.data.items.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-muted">Aucun événement enregistré pour le moment.</p>
              ) : (
                <ul className="grid gap-x-8 md:grid-cols-2">
                  {activity.data.items.map((l) => (
                    <li key={l.id} className="flex items-center gap-3 border-b border-line-soft py-2 text-[13px] last:border-0">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{l.summary}</span>
                      <span className="shrink-0 text-xs text-faint" title={formatDate(l.createdAt)}>{ago(l.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
