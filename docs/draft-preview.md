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

This is an initial layout preview, not the final production website renderer. It shows saved business information, about text, mission, vision, core values, visible pages, products/services, gallery images and contact details. It includes section navigation where relevant, and validated phone, email and WhatsApp links, plus branded Facebook, Instagram, TikTok, YouTube, LinkedIn, X and Twitter icon links in the contact area. Social destinations are restricted to the matching platform domains. It can also display private uploaded media when the content references an asset ID for the logo, hero image, gallery or a product. Image requests use the same membership-protected media route as the editor. The editor provides controls to assign uploaded images as the logo, hero image and gallery images, and a product image selector for each product or service. This initial preview still does not include advanced page layouts, custom fonts or a fully configurable navigation menu.

Public hosting, release activation, custom-domain routing and Cloudflare provisioning remain separate unfinished steps. Do not present a preview URL as a published client website.
