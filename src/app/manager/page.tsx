import { Suspense } from 'react';
import RequireAuth from '@/components/shared/RequireAuth';
import ManagerDashboard from '@/components/manager/ManagerDashboard';
import { IosOwnerGate } from "@/components/OwnerToolsNotice";

export default function ManagerPage() {
  return (
    <IosOwnerGate>
      <RequireAuth>
        <Suspense fallback={null}>
          <ManagerDashboard />
        </Suspense>
      </RequireAuth>
    </IosOwnerGate>
  );
}
