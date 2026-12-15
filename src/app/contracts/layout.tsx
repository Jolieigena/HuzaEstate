import RequireAuth from "@/components/shared/RequireAuth";
import { IosOwnerGate } from "@/components/OwnerToolsNotice";

// Not part of the iOS app; the website shows it as before.
export default function ContractsLayout({ children }: { children: React.ReactNode }) {
  return (
    <IosOwnerGate message="This section is not available in the app.">
      <RequireAuth>{children}</RequireAuth>
    </IosOwnerGate>
  );
}
