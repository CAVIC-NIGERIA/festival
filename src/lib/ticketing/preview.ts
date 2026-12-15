// This review branch must never migrate the production ticket tables or
// contact payment and delivery providers, even if Vercel shares credentials.
export const ticketingPreview = process.env.VERCEL_ENV === "preview" &&
  (!process.env.VERCEL_GIT_COMMIT_REF ||
    process.env.VERCEL_GIT_COMMIT_REF === "preview/cavic-ticketing-2027");
