import {
  Activity,
  FileClock,
  ScrollText,
  BarChart3,
  Hash,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  MessageSquareText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
  UserCog,
  Gavel,
  Bot,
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
}

export const NAV: NavItem[] = [
  { href: '/', label: 'Vue d’ensemble', icon: LayoutDashboard, permission: null, ready: true },
  { href: '/members', label: 'Membres', icon: Users, permission: 'member.view', ready: true },
  { href: '/moderation', label: 'Modération', icon: Gavel, permission: 'member.view', ready: true },
  { href: '/sanctions', label: 'Sanctions', icon: ShieldAlert, permission: 'sanction.view', ready: true },
  { href: '/roles', label: 'Rôles', icon: UserCog, permission: 'role.manage', ready: true },
  { href: '/channels', label: 'Salons', icon: Hash, permission: 'channel.manage', ready: true },
  { href: '/automod', label: 'Automodération', icon: Bot, permission: 'automod.read', ready: true },
  { href: '/security', label: 'Anti-raid et sécurité', icon: ShieldCheck, permission: 'security.read', ready: true },
  { href: '/logs', label: 'Logs et historique', icon: FileClock, permission: 'log.read', ready: true },
  { href: '/audit', label: 'Journal d’audit', icon: ScrollText, permission: 'audit.read', ready: true },
  { href: '/staff', label: 'Activité du staff', icon: BarChart3, permission: 'staff.stats', ready: true },
  { href: '/tickets', label: 'Tickets et support', icon: LifeBuoy, permission: 'ticket.read', ready: true },
  { href: '/messages', label: 'Messages', icon: MessageSquareText, permission: 'messages.manage', ready: true },
  { href: '/config', label: 'Configuration', icon: Settings, permission: 'config.read', ready: true },
  { href: '/access', label: 'Accès au dashboard', icon: KeyRound, permission: 'access.manage', ready: true },
  { href: '/settings', label: 'Paramètres du bot', icon: Activity, permission: 'bot.settings', ready: true },
];

export function visibleNav(can: (permission: string) => boolean): NavItem[] {
  return NAV.filter((item) => item.ready && (item.permission === null || can(item.permission)));
}
