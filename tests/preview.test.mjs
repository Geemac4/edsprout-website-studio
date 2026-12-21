import test from "node:test";
import assert from "node:assert/strict";
import { renderWebsitePreview } from "../src/preview.js";

test("renders a readable draft preview from saved website content", () => {
  const html = renderWebsitePreview({ name: "Demo Business" }, [
    { content_key: "site", content_json: JSON.stringify({ businessName: "Demo Business", tagline: "Good things grow", about: "We make quality goods." }) },
    { content_key: "products", content_json: JSON.stringify([{ id: "p1", name: "Fresh Bread", price: 2500, visible: true }]) }
  ]);
  assert.match(html, /PRIVATE PREVIEW/);
  assert.match(html, /Good things grow/);
  assert.match(html, /Fresh Bread/);
  assert.match(html, /2500/);
});

test("escapes business content instead of interpreting it as HTML", () => {
  const html = renderWebsitePreview({ name: "Example" }, [
    { content_key: "site", content_json: JSON.stringify({ businessName: "<script>alert(1)</script>", about: "<img src=x onerror=alert(1)>" }) }
  ]);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /<script>|<img src=x/);
});

test("uses safe default colours and hides invisible content", () => {
  const html = renderWebsitePreview({ name: "Example" }, [
    { content_key: "pages", content_json: JSON.stringify([{ id: "hidden", title: "Private page", slug: "private", body: "Hidden", visible: false }]) }
  ]);
  assert.match(html, /--primary:#174d3e/);
  assert.doesNotMatch(html, /Private page|Hidden/);
});

test("shows mission and vision and builds private same-origin media links", () => {
  const html = renderWebsitePreview({ name: "Example" }, [
    { content_key: "site", content_json: JSON.stringify({
      businessName: "Example", vision: "A brighter future", mission: "Serve our community",
      logoAssetId: "logo-asset", heroAssetId: "hero-asset", galleryAssetIds: ["gallery-1"]
    }) },
    { content_key: "products", content_json: JSON.stringify([{ id: "p1", name: "Fresh Bread", imageAssetId: "product-image" }]) }
  ], { tenantId: "tenant-1", websiteId: "website-1" });
  assert.match(html, /Our vision/);
  assert.match(html, /A brighter future/);
  assert.match(html, /Our mission/);
  assert.match(html, /Serve our community/);
  assert.match(html, /media\/logo-asset/);
  assert.match(html, /media\/hero-asset/);
  assert.match(html, /media\/gallery-1/);
  assert.match(html, /media\/product-image/);
  assert.match(html, /img-src 'self'/);
});


test("renders section navigation and safe contact actions", () => {
  const html = renderWebsitePreview({ name: "Example" }, [
    { content_key: "site", content_json: JSON.stringify({
      businessName: "Example", about: "About our business", phone: "+234 803 660 1204",
      whatsapp: "2348036601204", email: "hello@example.com", address: "Oba, Anambra",
      openingHours: "Mon-Sat", socialLinks: {
        instagram: "https://instagram.com/example", facebook: "https://facebook.com/example"
      }
    }) },
    { content_key: "products", content_json: JSON.stringify([{ id: "p1", name: "Service", visible: true }]) }
  ]);
  assert.match(html, /href="#about"/);
  assert.match(html, /href="#offerings"/);
  assert.match(html, /href="#contact"/);
  assert.match(html, /href="tel:\+2348036601204"/);
  assert.match(html, /href="mailto:hello@example.com"/);
  assert.ok(html.includes("https://wa.me/2348036601204"));
  assert.ok(html.includes("https://instagram.com/example"));
  assert.match(html, /class="social-links"/);
  assert.match(html, /aria-label="Instagram"/);
  assert.match(html, /aria-label="Facebook"/);
  assert.match(html, /class="social-icon"/);
  assert.match(html, /<svg class="social-icon"/);
  assert.match(html, /rel="noopener noreferrer"/);
});

test("rejects unsafe social URL schemes and malformed contact links", () => {
  const html = renderWebsitePreview({ name: "Example" }, [
    { content_key: "site", content_json: JSON.stringify({
      phone: "call me <script>", email: "not-an-email", whatsapp: "no number",
      socialLinks: {
        instagram: "javascript:alert(1)", facebook: "data:text/html,hello",
        youtube: "https://youtube.com/@example", x: "https://x.com.evil.example/profile"
      }
    }) }
  ]);
  assert.doesNotMatch(html, /href="tel:/);
  assert.doesNotMatch(html, /href="mailto:/);
  assert.doesNotMatch(html, /wa.me/);
  assert.doesNotMatch(html, /javascript:|data:text\/html/);
  assert.ok(html.includes("https://youtube.com/@example"));
  assert.doesNotMatch(html, /x.com.evil.example/);
});
