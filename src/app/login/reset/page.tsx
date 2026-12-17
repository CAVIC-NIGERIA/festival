import { Brand, Poster } from "@/components/ticketing/brand";
import { ResetPassword } from "@/components/ticketing/reset";
import { recoveryOpen } from "@/lib/ticketing/owner-recovery";
export const dynamic = "force-dynamic";
export const metadata = { title: "Reset password – Cavic Festival", robots: { index: false } };
export default function ResetPage() {
  return (
    <div className="cavic-ticketing login-page">
      <div className="login-left">
        <Brand />
        <ResetPassword open={recoveryOpen()} />
        <p className="eyebrow">CREATIVITY. TECHNOLOGY. CULTURE.</p>
      </div>
      <div className="login-art">
        <Poster />
      </div>
    </div>
  );
}
