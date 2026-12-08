import {
  BarChart3,
  LineChart,
  Bot,
  FileClock,
  Flag,
  FolderOpen,
  Gavel,
  Hash,
  Terminal,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  MessageSquareText,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Permission nécessaire pour voir la section (null : tout membre autorisé). */
  permission: string | null;
  /** Les sections non encore implémentées restent masquées. */
  ready: boolean;
  /** Groupe d'affichage dans la barre latérale. */
  group: string;
  /** Raccourci « g puis lettre » pour y aller au clavier. */
  shortcut?: string;
}

export const NAV: NavItem[] = [
  { href: '/', label: 'Vue d’ensemble', icon: LayoutDashboard, permission: null, ready: true, group: '', shortcut: 'o' },
  { href: '/members', label: 'Membres', icon: Users, permission: 'member.view', ready: true, group: 'Communauté', shortcut: 'm' },
  { href: '/moderation', label: 'Modération', icon: Gavel, permission: 'member.view', ready: true, group: 'Communauté', shortcut: 'd' },
  { href: '/cases', label: 'Dossiers', icon: FolderOpen, permission: 'sanction.view', ready: true, group: 'Communauté' },
  { href: '/reports', label: 'Signalements', icon: Flag, permission: 'sanction.view', ready: true, group: 'Communauté' },
  { href: '/sanctions', label: 'Sanctions', icon: ShieldAlert, permission: 'sanction.view', ready: true, group: 'Communauté', shortcut: 's' },
  { href: '/tickets', label: 'Tickets', icon: LifeBuoy, permission: 'ticket.read', ready: true, group: 'Communauté', shortcut: 't' },
  { href: '/messages', label: 'Messages', icon: MessageSquareText, permission: 'messages.manage', ready: true, group: 'Communauté' },
  { href: '/analytics', label: 'Analytique', icon: LineChart, permission: 'activity.read', ready: true, group: 'Sécurité et suivi' },
  { href: '/audit', label: 'Audit Logs', icon: ScrollText, permission: 'audit.read', ready: true, group: 'Sécurité et suivi', shortcut: 'a' },
  { href: '/staff', label: 'Activité', icon: BarChart3, permission: 'staff.stats', ready: true, group: 'Sécurité et suivi', shortcut: 'p' },
  { href: '/security', label: 'Anti-Raid', icon: ShieldCheck, permission: 'security.read', ready: true, group: 'Sécurité et suivi', shortcut: 'r' },
  { href: '/automod', label: 'Automodération', icon: Bot, permission: 'automod.read', ready: true, group: 'Sécurité et suivi' },
  { href: '/logs', label: 'Logs et historique', icon: FileClock, permission: 'log.read', ready: true, group: 'Sécurité et suivi', shortcut: 'l' },
  { href: '/roles', label: 'Gestion des rôles', icon: UserCog, permission: 'role.manage', ready: true, group: 'Serveur' },
  { href: '/commands', label: 'Commandes', icon: Terminal, permission: 'command.manage', ready: true, group: 'Serveur' },
  { href: '/channels', label: 'Salons', icon: Hash, permission: 'channel.manage', ready: true, group: 'Serveur' },
  { href: '/config', label: 'Configuration', icon: SlidersHorizontal, permission: 'config.read', ready: true, group: 'Administration', shortcut: 'c' },
  { href: '/access', label: 'Accès au dashboard', icon: KeyRound, permission: 'access.manage', ready: true, group: 'Administration' },
  { href: '/settings', label: 'Paramètres', icon: Settings, permission: 'bot.settings', ready: true, group: 'Administration' },
];

export function visibleNav(can: (permission: string) => boolean): NavItem[] {
  return NAV.filter((item) => item.ready && (item.permission === null || can(item.permission)));
}

/** Entrées visibles, regroupées dans l'ordre d'affichage. */
export function groupedNav(can: (permission: string) => boolean): { group: string; items: NavItem[] }[] {
  const groups: { group: string; items: NavItem[] }[] = [];
  for (const item of visibleNav(can)) {
    const last = groups.at(-1);
    if (last && last.group === item.group) last.items.push(item);
    else groups.push({ group: item.group, items: [item] });
  }
  return groups;
}

export function isActive(href: string, pathname: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}
