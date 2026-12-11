// Where requests go. Both are set at build time:
//   VITE_FORM_ENDPOINT  receives the contact form as JSON
//   VITE_CONTACT_EMAIL  is shown on the site, and the form falls back to
//                       opening a pre-filled email to it
// scripts/check.ts warns when neither is set, because the form then has
// nowhere to send a request.
export const formEndpoint = (import.meta.env.VITE_FORM_ENDPOINT as string | undefined) || undefined;
export const contactEmail = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || undefined;
