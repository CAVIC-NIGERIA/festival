// Vercel preview deployments must never migrate the production ticket tables
// or contact payment and delivery providers, even if Vercel shares credentials
// between Preview and Production. Every preview branch gets a temporary
// database; set TICKETING_PREVIEW=off on a preview environment that has its
// own separate database and test credentials.
export const ticketingPreview =
  process.env.VERCEL_ENV === "preview" &&
  process.env.TICKETING_PREVIEW !== "off";
