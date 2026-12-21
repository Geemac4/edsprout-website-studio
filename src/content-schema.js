const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value, max, optional = false) =>
  (optional && value === undefined) || (typeof value === "string" && value.length <= max);
const slug = value => typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 80;
const hex = value => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);

function validateSite(value) {
  if (!isObject(value)) return "Business information must be an object.";
  const fields = {
    businessName: 120, descriptor: 100, tagline: 180, description: 2000,
    phone: 40, whatsapp: 40, email: 254, address: 500, openingHours: 1000,
    about: 4000, vision: 2000, mission: 2000,
    logoAssetId: 80, heroAssetId: 80
  };
  for (const [key, max] of Object.entries(fields)) {
    if (!text(value[key], max, true)) return `Business information field "${key}" is invalid.`;
  }
  if (value.galleryAssetIds !== undefined &&
      (!Array.isArray(value.galleryAssetIds) || value.galleryAssetIds.length > 30 ||
       value.galleryAssetIds.some(id => !text(id, 80)))) {
    return "Gallery images must be a list of up to 30 media asset IDs.";
  }
  if (value.coreValues !== undefined &&
      (!Array.isArray(value.coreValues) || value.coreValues.length > 12 ||
       value.coreValues.some(item => !text(item, 120)))) {
    return "Core values must be a list of up to 12 short text items.";
  }
  if (value.socialLinks !== undefined) {
    if (!isObject(value.socialLinks) || Object.keys(value.socialLinks).length > 10 ||
        Object.values(value.socialLinks).some(link => !text(link, 500))) {
      return "Social links must be a small collection of text URLs.";
    }
  }
  return null;
}

function validatePages(value) {
  if (!Array.isArray(value) || value.length > 30) return "Pages must be a list of up to 30 pages.";
  const ids = new Set();
  for (const page of value) {
    if (!isObject(page) || !text(page.id, 80) || !text(page.title, 120) ||
        !slug(page.slug) || !text(page.body, 20000) ||
        (page.visible !== undefined && typeof page.visible !== "boolean")) {
      return "Each page needs an ID, title, URL-friendly slug and text body.";
    }
    if (ids.has(page.id) || ids.has(page.slug)) return "Page IDs and slugs must be unique.";
    ids.add(page.id); ids.add(page.slug);
  }
  return null;
}

function validateProducts(value) {
  if (!Array.isArray(value) || value.length > 100) return "Products must be a list of up to 100 items.";
  const ids = new Set();
  for (const product of value) {
    if (!isObject(product) || !text(product.id, 80) || !text(product.name, 120) ||
        !text(product.description, 2000, true) ||
        (product.price !== undefined && (!Number.isFinite(product.price) || product.price < 0)) ||
        (product.image !== undefined && !text(product.image, 1000)) ||
        (product.imageAssetId !== undefined && !text(product.imageAssetId, 80)) ||
        (product.visible !== undefined && typeof product.visible !== "boolean")) {
      return "Each product needs an ID and name, with valid optional description, price and image.";
    }
    if (ids.has(product.id)) return "Product IDs must be unique.";
    ids.add(product.id);
  }
  return null;
}

function validateTheme(value) {
  if (!isObject(value)) return "Website colours must be an object.";
  for (const key of ["primary", "secondary", "background", "text", "accent"]) {
    if (value[key] !== undefined && !hex(value[key])) return `Theme colour "${key}" must be a six-digit hex colour.`;
  }
  return null;
}

export function validateContentItems(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) {
    return "Provide between 1 and 100 content items.";
  }
  const seen = new Set();
  let bytes = 0;
  for (const item of items) {
    if (!item || typeof item.key !== "string" || !/^[a-zA-Z0-9_.-]{1,100}$/.test(item.key) ||
        typeof item.value !== "string" || item.value.length > 100000) {
      return "Each content item needs a valid key and JSON text value.";
    }
    if (seen.has(item.key)) return "Each content key may appear only once.";
    seen.add(item.key);
    bytes += new TextEncoder().encode(item.value).length;
    if (bytes > 1000000) return "The combined content payload must be under 1 MB.";
    let value;
    try { value = JSON.parse(item.value); } catch { return "Content values must be valid JSON text."; }
    const validators = { site: validateSite, pages: validatePages, products: validateProducts, theme: validateTheme };
    if (validators[item.key]) {
      const problem = validators[item.key](value);
      if (problem) return problem;
    }
  }
  return null;
}
