// The same address used for CaseBaton enquiries. A facility build can
// override it or send requests directly to its configured endpoint.
export const contactEmail = import.meta.env.VITE_CONTACT_EMAIL || 'nyashahama5@gmail.com';
export const formEndpoint = import.meta.env.VITE_FORM_ENDPOINT || undefined;
