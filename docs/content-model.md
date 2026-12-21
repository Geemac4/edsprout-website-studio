# Website content model

The editor stores a small set of named JSON documents per website. The first version uses four standard documents:

| Key | Purpose |
| --- | --- |
| `site` | Business name, contact details, opening hours, about, vision, mission and social links |
| `pages` | Website pages with title, URL slug, body and visibility |
| `products` | Products or services with name, description, optional price and image |
| `theme` | Brand colours selected through a visual colour picker |

The API continues to store each document as JSON text in the existing `site_content` table. This keeps the storage model simple while allowing the editor to work with familiar structured fields.

## Validation rules

- Business details have field-specific length limits.
- A website can contain up to 30 pages and 100 products in the first version.
- Page slugs must be URL-friendly and page IDs/slugs must not repeat.
- Product prices, when supplied, must be finite non-negative numbers.
- Theme colours use six-digit hexadecimal values. The user interface will present a colour picker, not ask customers to type colour codes.
- Existing API-wide limits still cap a write at 100 documents and 1 MB total.

Unknown document keys remain available for future EdSprout-managed extensions. The editor will expose only supported fields to customers.

## Deliberate first-version scope

This model supports ordinary small-business websites. It does not attempt to become a general-purpose page builder. Advanced layouts and custom components can be added later without changing the basic customer journey.
