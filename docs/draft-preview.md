# Private website draft preview

The Website Studio includes a private preview route for an authenticated workspace member:

`GET /api/workspaces/{tenantId}/websites/{websiteId}/preview`

The route checks active workspace membership before reading website content. It renders saved draft content into a standalone HTML page and responds with private, non-cacheable headers. The editor's **Preview draft** action opens this route in a separate browser tab.

## Safety properties

- The preview is not a public website and does not activate a release.
- Membership is checked server-side for every request.
- Business text is HTML-escaped. Saved content is never interpreted as markup.
- Theme values are accepted only when they are valid six-digit hexadecimal colours.
- Content marked invisible is omitted from the preview.
- The response uses a restrictive Content Security Policy, disables caching and blocks external images, scripts, forms and objects.

## Current limitations

This is an initial layout preview, not the final production website renderer. It shows saved business information, about text, core values, visible pages, products/services and contact details. Uploaded images, logos, advanced page layouts, custom fonts, navigation and interactive contact links are not yet included. Those will be added to the shared website renderer before public publishing is enabled.

Public hosting, release activation, custom-domain routing and Cloudflare provisioning remain separate unfinished steps. Do not present a preview URL as a published client website.
