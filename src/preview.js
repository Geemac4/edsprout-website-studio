import { errorResponse } from "./http.js";
import { getMembership } from "./access.js";
import { validateContentItems } from "./content-schema.js";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function safePhoneHref(value) {
  const digits = String(value ?? "").replace(/[^0-9+]/g, "");
  return /^\+?[0-9]{7,15}$/.test(digits) ? `tel:${digits}` : "";
}

function safeEmailHref(value) {
  const email = String(value ?? "").trim();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ? `mailto:${email}` : "";
}

function safeWhatsAppHref(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : "";
}

const SOCIAL_PLATFORMS = {
  facebook: { label: "Facebook", hosts: ["facebook.com"], path: '<path d="M13.5 21v-8h2.7l.4-3.1h-3.1V8c0-.9.3-1.5 1.6-1.5h1.7V3.7c-.3 0-1.3-.1-2.4-.1-2.4 0-4.1 1.5-4.1 4.2v2.1H7.6V13h2.7v8z"/>' },
  instagram: { label: "Instagram", hosts: ["instagram.com"], path: '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="18" cy="6" r="1.2"/>' },
  tiktok: { label: "TikTok", hosts: ["tiktok.com"], path: '<path d="M15.5 3c.3 2.2 1.5 3.5 3.5 3.7v3.1a8.2 8.2 0 0 1-3.5-1.1v6.7a6 6 0 1 1-6-6c.4 0 .8 0 1.2.1v3.2a3 3 0 1 0 1.8 2.7V3z"/>' },
  youtube: { label: "YouTube", hosts: ["youtube.com", "youtu.be"], path: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3z" fill="#fff"/>' },
  linkedin: { label: "LinkedIn", hosts: ["linkedin.com"], path: '<path d="M5 8.5A1.5 1.5 0 1 0 5 5.5a1.5 1.5 0 0 0 0 3M3.7 10h2.6v10H3.7zM9 10h2.5v1.4h.1a2.8 2.8 0 0 1 2.6-1.6c2.8 0 3.3 1.8 3.3 4.1V20h-2.6v-5.4c0-1.3 0-2.9-1.8-2.9s-2 1.4-2 2.8V20H9z"/>' },
  x: { label: "X", hosts: ["x.com"], path: '<path d="M4 3h4.5l11.5 18h-4.5zM20 3 7 21" fill="none" stroke="currentColor" stroke-width="2.2"/>' },
  twitter: { label: "Twitter", hosts: ["twitter.com"], path: '<path d="M22 5.9a8 8 0 0 1-2.4.7 4.2 4.2 0 0 0 1.8-2.3 8.3 8.3 0 0 1-2.7 1 4.1 4.1 0 0 0-7 3.8 11.7 11.7 0 0 1-8.5-4.3 4.1 4.1 0 0 0 1.3 5.5 4 4 0 0 1-1.9-.5v.1a4.1 4.1 0 0 0 3.3 4 4 4 0 0 1-1.9.1 4.1 4.1 0 0 0 3.8 2.8A8.3 8.3 0 0 1 2 18.5a11.7 11.7 0 0 0 17.9-9.9v-.5A8.4 8.4 0 0 0 22 5.9z"/>' }
};

function safeSocialLinks(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(SOCIAL_PLATFORMS).flatMap(([key, platform]) => {
    const raw = value[key];
    if (typeof raw !== "string" || raw.length > 2048) return [];
    try {
      const url = new URL(raw);
      const host = url.hostname.toLowerCase().replace(/^www\\./, "");
      if (url.protocol !== "https:" || !platform.hosts.includes(host) || url.username || url.password) return [];
      return [{ key, label: platform.label, href: url.href, icon: platform.path }];
    } catch {
      return [];
    }
  });
}

function readContent(rows) {
  const items = (rows ?? []).map(row => ({ key: row.content_key, value: row.content_json }));
  const problem = validateContentItems(items);
  if (problem) throw Object.assign(new Error(problem), { status: 400, code: "INVALID_CONTENT" });
  return Object.fromEntries(items.map(item => [item.key, JSON.parse(item.value)]));
}

export function renderWebsitePreview(website, rows, scope = {}) {
  const content = readContent(rows);
  const site = content.site ?? {};
  const pages = Array.isArray(content.pages) ? content.pages.filter(page => page.visible !== false) : [];
  const products = Array.isArray(content.products) ? content.products.filter(product => product.visible !== false) : [];
  const theme = content.theme ?? {};
  const colour = (key, fallback) => /^#[0-9a-fA-F]{6}$/.test(theme[key] ?? "") ? theme[key] : fallback;
  const businessName = site.businessName || website.name || "Your website";
  const title = escapeHtml(businessName);
  const descriptor = escapeHtml(site.descriptor || "");
  const tagline = escapeHtml(site.tagline || "");
  const description = escapeHtml(site.description || "");
  const about = escapeHtml(site.about || "");
  const address = escapeHtml(site.address || "");
  const phone = escapeHtml(site.phone || "");
  const email = escapeHtml(site.email || "");
  const hours = escapeHtml(site.openingHours || "");
  const phoneHref = safePhoneHref(site.phone);
  const emailHref = safeEmailHref(site.email);
  const whatsappHref = safeWhatsAppHref(site.whatsapp || site.phone);
  const socialLinks = safeSocialLinks(site.socialLinks);
  const values = Array.isArray(site.coreValues) ? site.coreValues : [];
  const mediaUrl = assetId => {
    if (!assetId) return "";
    if (scope.publicReleaseId) {
      return `/__edsprout/media/${encodeURIComponent(scope.publicReleaseId)}/${encodeURIComponent(assetId)}`;
    }
    return scope.tenantId && scope.websiteId
      ? `/api/workspaces/${encodeURIComponent(scope.tenantId)}/websites/${encodeURIComponent(scope.websiteId)}/media/${encodeURIComponent(assetId)}`
      : "";
  };
  const logoUrl = mediaUrl(site.logoAssetId);
  const heroUrl = mediaUrl(site.heroAssetId);
  const gallery = Array.isArray(site.galleryAssetIds) ? site.galleryAssetIds.map(mediaUrl).filter(Boolean) : [];
  const pageMarkup = pages.map(page => `<article class="page"><h3>${escapeHtml(page.title)}</h3><p>${escapeHtml(page.body)}</p></article>`).join("");
  const productMarkup = products.map(product => `<article class="product">${product.imageAssetId && mediaUrl(product.imageAssetId) ? `<img class="product-image" src="${escapeHtml(mediaUrl(product.imageAssetId))}" alt="${escapeHtml(product.name)}" loading="lazy">` : ""}<h3>${escapeHtml(product.name)}</h3>${product.description ? `<p>${escapeHtml(product.description)}</p>` : ""}${product.price !== undefined ? `<strong>${escapeHtml(product.price)}</strong>` : ""}</article>`).join("");
  const valuesMarkup = values.map(value => `<li>${escapeHtml(value)}</li>`).join("");
  const galleryMarkup = gallery.map((url, index) => `<img class="gallery-image" src="${escapeHtml(url)}" alt="Gallery image ${index + 1}" loading="lazy">`).join("");
  const navItems = [
    about ? ["about", "About"] : null,
    pages.length ? ["pages", "Pages"] : null,
    products.length ? ["offerings", "What we offer"] : null,
    galleryMarkup ? ["gallery", "Gallery"] : null,
    address || phone || email || hours || whatsappHref || socialLinks.length ? ["contact", "Contact"] : null
  ].filter(Boolean);
  const navMarkup = navItems.length ? `<nav aria-label="Main navigation" class="site-nav">${navItems.map(([id, label]) => `<a href="#${id}">${label}</a>`).join("")}</nav>` : "";
  const socialMarkup = socialLinks.map(link => `<a class="social-link" href="${escapeHtml(link.href)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(link.label)}" title="${escapeHtml(link.label)}"><svg class="social-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${link.icon}</svg><span class="social-label">${escapeHtml(link.label)}</span></a>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="${description}"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'self'">
<title>${title}</title><style>
:root{--primary:${colour("primary","#174d3e")};--secondary:${colour("secondary","#c99a45")};--background:${colour("background","#ffffff")};--text:${colour("text","#243b30")};--accent:${colour("accent","#edf3ed")}
*{box-sizing:border-box}body{margin:0;background:var(--background);color:var(--text);font:16px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif}.preview-banner{padding:10px 18px;background:#fff4d9;color:#6a4e16;text-align:center;font-size:12px;font-weight:700}
header{padding:58px 22px 54px;background:var(--primary);color:#fff;text-align:center}.site-nav{display:flex;justify-content:center;flex-wrap:wrap;gap:10px 23px;padding:15px 18px;background:var(--background);border-bottom:1px solid #e4e9e3}.site-nav a,.details a{color:var(--primary);font-weight:650;text-decoration:none}.site-nav a:hover,.details a:hover{text-decoration:underline}header .descriptor{margin:0 0 10px;color:var(--secondary);font-size:12px;font-weight:750;letter-spacing:.15em;text-transform:uppercase}h1{max-width:850px;margin:0 auto;font:500 clamp(36px,6vw,62px)/1.08 Georgia,serif;letter-spacing:-.02em}header .tagline{margin:17px auto 0;max-width:650px;color:#f2f5f1;font:italic 19px/1.5 Georgia,serif}header .description{max-width:650px;margin:13px auto 0;color:#e2ebe4;font-size:14px;line-height:1.8}
main{width:min(100% - 40px,1080px);margin:0 auto;padding:48px 0 76px}section{margin:0 0 52px;scroll-margin-top:20px}h2{margin:0 0 19px;color:var(--primary);font:500 clamp(27px,4vw,34px)/1.2 Georgia,serif}.about{padding:25px 27px;background:var(--accent);border-radius:14px;white-space:pre-wrap;line-height:1.8}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:17px}.page,.product{padding:19px;border:1px solid #e4e9e3;border-radius:13px;background:var(--background);white-space:pre-wrap;overflow:hidden}.page{background:var(--accent);border-color:transparent}h3{margin:0 0 9px;color:var(--primary);font-size:17px}p{margin:0 0 10px;line-height:1.7}.product strong{display:inline-block;margin-top:7px;color:var(--primary);font-size:16px}.product-image{width:100%;height:210px;object-fit:cover;border-radius:9px;margin-bottom:14px;background:var(--accent)}.hero-image{width:min(100%,820px);max-height:390px;object-fit:cover;border-radius:16px;margin:30px auto 0;display:block}.logo-image{width:90px;height:90px;object-fit:contain;margin:0 auto 18px;display:block}.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:13px}.gallery-image{width:100%;height:210px;object-fit:cover;border-radius:11px;background:var(--accent)}.details{display:grid;gap:9px;padding:23px 25px;background:var(--accent);border-radius:13px}.details p{margin:0;overflow-wrap:anywhere}.social-links{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-top:7px}.social-link{display:inline-flex;align-items:center;gap:7px;padding:8px 11px;border:1px solid #dce5dc;border-radius:999px;background:var(--background);color:var(--primary);font-size:13px;font-weight:650;text-decoration:none}.social-link:hover{background:var(--accent);text-decoration:none}.social-icon{width:19px;height:19px;flex:0 0 19px;fill:currentColor}.social-label{line-height:1}.values{display:flex;flex-wrap:wrap;gap:9px;padding:0;list-style:none}.values li{padding:8px 13px;background:var(--accent);border:1px solid #e4e9e3;border-radius:20px;font-size:13px}footer{padding:27px 20px;text-align:center;background:var(--primary);color:#fff;font-size:12px;letter-spacing:.02em}@media(max-width:600px){header{padding:45px 18px}main{width:min(100% - 30px,1080px);padding:35px 0 55px}h2{font-size:27px}.about{padding:20px}.product-image{height:190px}.gallery{grid-template-columns:repeat(2,minmax(0,1fr))}.gallery-image{height:150px}}</style></head><body><div class="preview-banner">PRIVATE PREVIEW · Only you can view this draft while signed in. This is not a published website.</div>
<header>${logoUrl ? `<img class="logo-image" src="${escapeHtml(logoUrl)}" alt="${title} logo">` : ""}<p class="descriptor">${descriptor}</p><h1>${title}</h1>${tagline ? `<p class="tagline">${tagline}</p>` : ""}${description ? `<p class="description">${description}</p>` : ""}${heroUrl ? `<img class="hero-image" src="${escapeHtml(heroUrl)}" alt="${title}">` : ""}</header>${navMarkup}<main>
${about ? `<section id="about"><h2>About us</h2><div class="about">${about}</div></section>` : ""}
${site.vision ? `<section><h2>Our vision</h2><div class="about">${escapeHtml(site.vision)}</div></section>` : ""}
${site.mission ? `<section><h2>Our mission</h2><div class="about">${escapeHtml(site.mission)}</div></section>` : ""}
${valuesMarkup ? `<section><h2>What matters to us</h2><ul class="values">${valuesMarkup}</ul></section>` : ""}
${pages.length ? `<section id="pages"><h2>Our pages</h2><div class="cards">${pageMarkup}</div></section>` : ""}
${products.length ? `<section id="offerings"><h2>What we offer</h2><div class="cards">${productMarkup}</div></section>` : ""}
${galleryMarkup ? `<section id="gallery"><h2>Gallery</h2><div class="gallery">${galleryMarkup}</div></section>` : ""}
${address || phone || email || hours || whatsappHref || socialLinks.length ? `<section id="contact"><h2>Find us</h2><div class="details">${address ? `<p><strong>Address:</strong> ${address}</p>` : ""}${phone ? `<p><strong>Phone:</strong> ${phoneHref ? `<a href="${escapeHtml(phoneHref)}">${phone}</a>` : phone}</p>` : ""}${email ? `<p><strong>Email:</strong> ${emailHref ? `<a href="${escapeHtml(emailHref)}">${email}</a>` : email}</p>` : ""}${hours ? `<p><strong>Opening hours:</strong> ${hours}</p>` : ""}${whatsappHref ? `<p><strong>WhatsApp:</strong> <a href="${escapeHtml(whatsappHref)}" target="_blank" rel="noopener noreferrer">Chat with us</a></p>` : ""}${socialMarkup ? `<div><strong>Follow us</strong><div class="social-links">${socialMarkup}</div></div>` : ""}</div></section>` : ""}
</main><footer>${title}${scope.publicReleaseId ? " · Powered by EdSprout" : " · Draft preview by EdSprout Website Studio"}</footer></body></html>`;
}

export async function getWebsitePreview(db, identity, tenantId, websiteId) {
  const membership = await getMembership(db, tenantId, identity.userId);
  if (!membership) return errorResponse(404, "WORKSPACE_NOT_FOUND", "Workspace not found.");
  const website = await db.prepare("SELECT id, name, slug, status FROM websites WHERE tenant_id = ? AND id = ?")
    .bind(tenantId, websiteId).first();
  if (!website) return errorResponse(404, "WEBSITE_NOT_FOUND", "Website not found.");
  const rows = await db.prepare("SELECT content_key, content_json FROM site_content WHERE tenant_id = ? AND website_id = ? ORDER BY content_key")
    .bind(tenantId, websiteId).all();
  const html = renderWebsitePreview(website, rows.results ?? [], { tenantId, websiteId });
  return new Response(html, { status: 200, headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store",
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'self'"
  }});
}
