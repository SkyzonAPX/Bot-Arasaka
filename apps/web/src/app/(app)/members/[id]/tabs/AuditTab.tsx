'use client';

import { AuditList } from '@/components/AuditList';

export function AuditTab({ userId }: { userId: string }) {
  return <AuditList fixed={{ targetId: userId }} />;
}
