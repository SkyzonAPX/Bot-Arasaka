'use client';

import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { AuditList } from '@/components/AuditList';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';

export default function AuditPage() {
  const { can } = useAuth();
  const exportExpired = async () => {
    try {
      const res = await fetch('/api/v1/audit/export-expired', { credentials: 'include' });
      if (!res.ok) throw new Error('Export refusé.');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = 'audit-expire.jsonl';
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success('Export téléchargé.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export impossible.');
    }
  };
  return (
    <div className="space-y-5">
      <PageHeader
        title="Audit Logs"
        description="Toutes les actions sensibles, en lecture seule : le journal ne peut être ni modifié ni supprimé depuis l’application."
        actions={can('audit.export') && <Button onClick={() => void exportExpired()}><Download className="h-4 w-4" aria-hidden />Exporter les entrées expirées</Button>}
      />
      <AuditList />
    </div>
  );
}
