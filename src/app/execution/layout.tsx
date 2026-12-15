import type { ReactNode } from "react";
import { IosOwnerGate } from "@/components/OwnerToolsNotice";

// Not part of the iOS app (the app is for browsing, messaging, the shop and the design tools). The website shows it as before.
export default function Layout({ children }: { children: ReactNode }) {
  return <IosOwnerGate message="This section is not available in the app.">{children}</IosOwnerGate>;
}
