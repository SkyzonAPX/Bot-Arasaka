'use client';

import { Download } from 'lucide-react';
import { AuditList } from '@/components/AuditList';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';

export default function AuditPage() {
  const { can } = useAuth();
  const exportExpired = async () => {
    const res = await fetch('/api/v1/audit/export-expired', { credentials: 'include' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = 'audit-expire.jsonl';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Journal d’audit</h1>
          <p className="text-sm text-muted">Toutes les actions sensibles, en lecture seule : le journal ne peut être ni modifié ni supprimé depuis l’application.</p>
        </div>
        {can('audit.export') && <Button onClick={() => void exportExpired()}><Download className="h-4 w-4" aria-hidden />Exporter les entrées expirées</Button>}
      </div>
      <AuditList />
    </div>
  );
}
