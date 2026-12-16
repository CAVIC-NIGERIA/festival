import { subscribers } from "@/lib/ticketing/subscribers";
import { failure, requireRole } from "@/lib/ticketing/http";
import { csvCell } from "../export/route";
export const runtime = "nodejs";
/** The mailing list as a CSV file, for importing into an email service. */
export async function GET() {
  try {
    await requireRole("manager");
    const rows = await subscribers();
    const csv = [
      "Email,Name,Phone,Newsletters,Signed up on (UTC),Signed up from",
      ...rows.map((r) =>
        [r.email, r.name, r.phone, r.newsletter ? "yes" : "no", new Date(r.created_at).toISOString().slice(0, 19).replace("T", " "), r.source]
          .map(csvCell)
          .join(","),
      ),
    ].join("\r\n");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="cavic-mailing-list.csv"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
