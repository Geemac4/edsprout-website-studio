const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();

const notice = document.getElementById("auth-notice");
const websiteList = document.getElementById("website-list");
const editor = document.getElementById("website-editor");
const editorForm = document.getElementById("business-info-form");
const saveButton = document.getElementById("save-business-info");
const saveStatus = document.getElementById("save-status");
const editorSubtitle = document.getElementById("editor-subtitle");
const closeEditorButton = document.getElementById("close-editor");
let activeWebsite = null;
let activeContent = [];
let activeVersion = 0;
let canEditWebsite = false;
let canPublishWebsite = false;
let canManageDomains = false;
let providerSetupAvailable = false;
let mediaAssets = [];

const siteFields = [
  "businessName", "descriptor", "tagline", "description", "phone", "whatsapp",
  "email", "address", "openingHours", "about", "vision", "mission"
];

function showNotice(title, message, tone = "info") {
  if (!notice) return;
  notice.dataset.tone = tone;
  notice.replaceChildren();
  const icon = document.createElement("div");
  icon.className = "notice-icon";
  icon.textContent = tone === "success" ? "✓" : "i";
  const copy = document.createElement("div");
  const heading = document.createElement("strong");
  heading.textContent = title;
  const paragraph = document.createElement("p");
  paragraph.textContent = message;
  copy.append(heading, paragraph);
  notice.append(icon, copy);
}

function setSaveStatus(message, tone = "") {
  if (!saveStatus) return;
  saveStatus.textContent = message;
  saveStatus.dataset.tone = tone;
}

function showEmptyWebsites() {
  if (!websiteList) return;
  websiteList.replaceChildren();
  const title = document.createElement("h3");
  title.textContent = "No websites in this workspace yet";
  const description = document.createElement("p");
  description.textContent = "When EdSprout assigns a website to your workspace, it will appear here.";
  websiteList.append(title, description);
}

function closeEditor() {
  const domainInstructions = document.getElementById("domain-instructions");
  if (domainInstructions) { domainInstructions.hidden = true; domainInstructions.replaceChildren(); }
  if (editor) editor.hidden = true;
  if (websiteList) websiteList.hidden = false;
  activeWebsite = null;
}

function fillBusinessForm(site) {
  for (const field of siteFields) {
    const control = editorForm.elements.namedItem(field);
    if (control) control.value = typeof site[field] === "string" ? site[field] : "";
  }
  const values = editorForm.elements.namedItem("coreValues");
  if (values) values.value = Array.isArray(site.coreValues) ? site.coreValues.join(", ") : "";
}

function domainPath() {
  if (!activeWebsite) return "";
  return "/api/workspaces/" + encodeURIComponent(activeWebsite.workspace.id) +
    "/websites/" + encodeURIComponent(activeWebsite.website.id) + "/domains";
}

function subdomainPath() {
  if (!activeWebsite) return "";
  return "/api/workspaces/" + encodeURIComponent(activeWebsite.workspace.id) +
    "/websites/" + encodeURIComponent(activeWebsite.website.id) + "/subdomain";
}

async function loadWebsiteSubdomain() {
  const panel = document.getElementById("platform-subdomain");
  if (!panel || !activeWebsite) return;
  try {
    const response = await fetch(subdomainPath(), { credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok || !data.available) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const suffix = document.getElementById("subdomain-suffix");
    const input = document.getElementById("subdomain-slug");
    const form = document.getElementById("subdomain-form");
    const current = document.getElementById("subdomain-current");
    const link = document.getElementById("subdomain-link");
    const status = document.getElementById("subdomain-status");
    const remove = document.getElementById("remove-subdomain");
    if (suffix) suffix.textContent = "." + data.baseDomain;
    if (input) {
      input.value = data.subdomain?.slug || activeWebsite.website.slug || "";
      input.disabled = !canManageDomains;
    }
    if (form) form.hidden = !canManageDomains;
    if (current) current.hidden = !data.subdomain;
    if (link && data.subdomain) {
      link.href = data.subdomain.url;
      link.textContent = data.subdomain.hostname;
    }
    if (remove) remove.hidden = !canManageDomains || !data.subdomain;
    if (status) status.textContent = data.subdomain
      ? "Your EdSprout website address is reserved. It will display the published website when a release is live."
      : "Choose an address for your website. It will be available when you publish a release.";
  } catch {
    panel.hidden = true;
  }
}

function showDomainInstructions(record) {
  const panel = document.getElementById("domain-instructions");
  if (!panel) return;
  panel.hidden = false;
  panel.replaceChildren();
  const heading = document.createElement("strong");
  heading.textContent = "Add this TXT record at your domain provider";
  const intro = document.createElement("p");
  intro.textContent = "This proves that you control the domain. DNS changes can take some time to appear. Keep this page open or copy the value now. EdSprout shows the secret value only once.";
  const nameLabel = document.createElement("label");
  nameLabel.textContent = "TXT record name";
  const name = document.createElement("input");
  name.readOnly = true; name.value = record.name;
  const valueLabel = document.createElement("label");
  valueLabel.textContent = "TXT record value";
  const value = document.createElement("textarea");
  value.readOnly = true; value.rows = 2; value.value = record.value;
  const copy = document.createElement("button");
  copy.type = "button"; copy.className = "secondary-button"; copy.textContent = "Copy TXT value";
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(record.value);
      copy.textContent = "Copied";
    } catch {
      value.focus(); value.select();
      copy.textContent = "Select and copy the highlighted value";
    }
  });
  panel.append(heading, intro, nameLabel, name, valueLabel, value, copy);
}

function appendProviderRecord(container, labelText, record) {
  if (!record?.name || !record?.value) return;
  const label = document.createElement("label");
  label.textContent = labelText + " · " + (record.type || "TXT");
  const name = document.createElement("input");
  name.readOnly = true; name.value = record.name;
  const value = document.createElement("input");
  value.readOnly = true; value.value = record.value;
  container.append(label, name, value);
}

async function loadWebsiteDomains() {
  const list = document.getElementById("domain-list");
  const form = document.getElementById("domain-add-form");
  const status = document.getElementById("domain-status");
  if (!list || !activeWebsite) return;
  if (form) form.hidden = !canManageDomains;
  list.replaceChildren();
  try {
    const response = await fetch(domainPath(), { credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || "Domains could not be loaded.");
    providerSetupAvailable = Boolean(data.providerSetupAvailable);
    const domains = data.domains || [];
    if (!domains.length) {
      const empty = document.createElement("p");
      empty.className = "field-hint";
      empty.textContent = "No domains have been added yet.";
      list.append(empty);
    }
    for (const domain of domains) {
      const item = document.createElement("article");
      item.className = "domain-item";
      const details = document.createElement("div");
      const hostname = document.createElement("strong");
      hostname.textContent = domain.hostname;
      const state = document.createElement("span");
      state.textContent = domain.status === "pending_verification"
        ? "Awaiting DNS verification"
        : domain.status === "pending_provider"
          ? domain.providerProvisioned
            ? "Hosting provider setup started · " + (domain.providerHostnameStatus || "checking")
            : "Ownership verified · hosting setup pending"
          : domain.status === "active"
            ? "Connected"
            : domain.status;
      details.append(hostname, state);
      item.append(details);

      if (domain.removalPending) {
        state.textContent = "Disconnection pending · the website address is offline. Retry removal to release it.";
      }
      if (canManageDomains) {
        const actions = document.createElement("div");
        actions.className = "domain-actions";
        if (domain.status === "pending_verification" && !domain.removalPending) {
          const verify = document.createElement("button");
          verify.type = "button"; verify.className = "secondary-button"; verify.textContent = "Check DNS";
          verify.addEventListener("click", async () => {
            verify.disabled = true;
            if (status) status.textContent = "Checking the TXT record…";
            try {
              const result = await fetch(domainPath() + "/" + encodeURIComponent(domain.id) + "/verify", { method: "POST", credentials: "same-origin" });
              const payload = await result.json();
              if (!result.ok) throw new Error(payload.error?.message || "DNS verification is not complete yet.");
              if (status) status.textContent = "Domain ownership verified. Hosting provider setup is the next stage. This domain is not live yet.";
              await loadWebsiteDomains();
            } catch (error) {
              if (status) status.textContent = error.message || "DNS verification could not be completed.";
              verify.disabled = false;
            }
          });
          actions.append(verify);
        }
        const remove = document.createElement("button");
        remove.type = "button"; remove.className = "remove-button";
        remove.textContent = domain.removalPending ? "Retry removal" : "Remove";
        remove.addEventListener("click", async () => {
          remove.disabled = true;
          if (status) status.textContent = domain.providerProvisioned
            ? "Taking the website address offline and disconnecting its hosting certificate…"
            : "Removing the pending website address…";
          try {
            const result = await fetch(domainPath() + "/" + encodeURIComponent(domain.id), { method: "DELETE", credentials: "same-origin" });
            const payload = await result.json();
            if (!result.ok) throw new Error(payload.error?.message || "The domain could not be removed.");
            if (status) status.textContent = "The domain has been removed and its hostname is released.";
            await loadWebsiteDomains();
          } catch (error) {
            if (status) status.textContent = error.message || "The domain could not be removed.";
            await loadWebsiteDomains();
          }
        });
        actions.append(remove);
        item.append(actions);
      }

      if (canManageDomains && !domain.removalPending && ["pending_provider", "failed", "active"].includes(domain.status) && providerSetupAvailable) {
        const action = document.createElement("button");
        action.type = "button"; action.className = "secondary-button";
        action.textContent = domain.status === "active" ? "Check connection" : domain.providerProvisioned ? "Refresh hosting status" : "Start hosting setup";
        action.addEventListener("click", async () => {
          action.disabled = true;
          if (status) status.textContent = domain.providerProvisioned ? "Checking Cloudflare certificate and DNS status…" : "Registering the hostname with EdSprout hosting…";
          try {
            const actionName = domain.providerProvisioned ? "refresh" : "provision";
            const result = await fetch(domainPath() + "/" + encodeURIComponent(domain.id) + "/" + actionName, { method: "POST", credentials: "same-origin" });
            const payload = await result.json();
            if (!result.ok) throw new Error(payload.error?.message || "Hosting setup could not be completed.");
            if (status) status.textContent = payload.domain.message || "Cloudflare has received the hostname. Follow the DNS instructions below. The website is not live until all checks are complete.";
            await loadWebsiteDomains();
          } catch (error) {
            if (status) status.textContent = error.message || "Hosting setup could not be completed.";
            action.disabled = false;
          }
        });
        item.append(action);
      }

      if (canManageDomains && domain.providerProvisioned && !domain.removalPending) {
        const records = document.createElement("div");
        records.className = "domain-provider-records";
        const recordHeading = document.createElement("strong");
        recordHeading.textContent = "Complete the hosting DNS records";
        records.append(recordHeading);
        for (const record of domain.providerValidationRecords || []) {
          appendProviderRecord(records, "Certificate validation", record);
        }
        appendProviderRecord(records, "Cloudflare hostname ownership", domain.providerOwnershipVerification);
        if (domain.cnameTarget) {
          appendProviderRecord(records, "Point your domain to EdSprout", { type: "CNAME", name: domain.hostname, value: domain.cnameTarget });
          const caveat = document.createElement("p");
          caveat.textContent = "EdSprout currently verifies standard CNAME records. For a root domain without www, connect www first and redirect the root domain to it. Automated ALIAS/ANAME and flattened-apex verification will be added separately.";
          records.append(caveat);
        }
        item.append(records);
      }
      list.append(item);
    }
    await loadWebsiteSubdomain();
  } catch (error) {
    if (status) status.textContent = error.message || "Domains could not be loaded.";
  }
}

document.getElementById("domain-add-form")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!activeWebsite || !canManageDomains) return;
  const input = document.getElementById("domain-hostname");
  const button = document.getElementById("add-domain");
  const status = document.getElementById("domain-status");
  const instructions = document.getElementById("domain-instructions");
  button.disabled = true;
  if (instructions) { instructions.hidden = true; instructions.replaceChildren(); }
  if (status) status.textContent = "Reserving your domain and preparing its verification record…";
  try {
    const response = await fetch(domainPath(), {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hostname: input.value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || "The domain could not be added.");
    showDomainInstructions(data.dnsRecord);
    input.value = "";
    if (status) status.textContent = "Domain added. Add the TXT record below, then return here and select Check DNS. The domain is not live yet.";
    await loadWebsiteDomains();
  } catch (error) {
    if (status) status.textContent = error.message || "The domain could not be added.";
  } finally {
    button.disabled = false;
  }
});


document.getElementById("subdomain-form")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!activeWebsite || !canManageDomains) return;
  const input = document.getElementById("subdomain-slug");
  const button = document.getElementById("save-subdomain");
  const status = document.getElementById("subdomain-status");
  if (button) button.disabled = true;
  if (status) status.textContent = "Saving your EdSprout website address…";
  try {
    const response = await fetch(subdomainPath(), {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug: input?.value || "" })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || "The website address could not be saved.");
    if (status) status.textContent = "Your EdSprout website address has been saved.";
    await loadWebsiteSubdomain();
  } catch (error) {
    if (status) status.textContent = error.message || "The website address could not be saved.";
  } finally {
    if (button) button.disabled = false;
  }
});

document.getElementById("remove-subdomain")?.addEventListener("click", async () => {
  if (!activeWebsite || !canManageDomains) return;
  const button = document.getElementById("remove-subdomain");
  const status = document.getElementById("subdomain-status");
  if (button) button.disabled = true;
  if (status) status.textContent = "Removing the EdSprout website address…";
  try {
    const response = await fetch(subdomainPath(), { method: "DELETE", credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || "The website address could not be removed.");
    if (status) status.textContent = "The EdSprout website address has been removed.";
    await loadWebsiteSubdomain();
  } catch (error) {
    if (status) status.textContent = error.message || "The website address could not be removed.";
    if (button) button.disabled = false;
  }
});

async function openWebsite(workspace, website) {
  showNotice("Opening your website.", "Loading its saved business information securely.");
  const path = `/api/workspaces/${encodeURIComponent(workspace.id)}/websites/${encodeURIComponent(website.id)}/content`;
  try {
    const response = await fetch(path, { credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "The website could not be opened.");
    activeWebsite = { workspace, website };
    const previousDomainInstructions = document.getElementById("domain-instructions");
    if (previousDomainInstructions) { previousDomainInstructions.hidden = true; previousDomainInstructions.replaceChildren(); }
    activeVersion = data.website.content_version;
    activeContent = (data.content ?? []).map(item => ({
      key: item.content_key,
      value: item.content_json
    }));
    const siteItem = activeContent.find(item => item.key === "site");
    let site = {};
    if (siteItem) {
      try { site = JSON.parse(siteItem.value); }
      catch { throw new Error("This website's saved business information needs attention before it can be edited."); }
    }
    canEditWebsite = ["owner", "admin", "editor"].includes(workspace.role);
    canPublishWebsite = ["owner", "admin"].includes(workspace.role);
    canManageDomains = ["owner", "admin"].includes(workspace.role);
    fillBusinessForm(site);
    renderPages(readDocument("pages", []));
    renderProducts(readDocument("products", []));
    renderTheme(readDocument("theme", {}));
    await loadMediaLibrary();
    await loadReleaseHistory();
    await loadWebsiteDomains();
    for (const control of editorForm.elements) {
      if (control !== saveButton) control.disabled = !canEditWebsite;
    }
    saveButton.disabled = !canEditWebsite;
    saveButton.textContent = canEditWebsite ? "Save changes" : "View only";
    editorSubtitle.textContent = website.name + " · " + workspace.name;
    setSaveStatus(canEditWebsite
      ? "Edit the details below, then save your changes."
      : "You have view-only access to this website.");
    if (websiteList) websiteList.hidden = true;
    if (editor) editor.hidden = false;
    showNotice("Website opened.", canEditWebsite
      ? "You can now update this website's business information."
      : "You can view this website, but your current role does not allow editing.", "success");
    editor.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    showNotice("We could not open this website.", error.message || "Please refresh and try again.");
  }
}

function renderWebsites(workspaces) {
  if (!websiteList) return;
  websiteList.replaceChildren();
  const heading = document.createElement("h3");
  heading.textContent = workspaces.length ? "Your workspace access is active" : "No workspace assigned yet";
  const description = document.createElement("p");
  description.textContent = workspaces.length
    ? "Choose a website to manage its business information."
    : "Contact EdSprout to have a business workspace assigned to your account.";
  websiteList.append(heading, description);

  for (const workspace of workspaces) {
    const group = document.createElement("section");
    group.className = "workspace-group";
    const label = document.createElement("div");
    label.className = "workspace-heading";
    const name = document.createElement("strong");
    name.textContent = workspace.name;
    const role = document.createElement("span");
    role.textContent = workspace.role;
    label.append(name, role);
    group.append(label);

    const websiteContainer = document.createElement("div");
    websiteContainer.className = "website-items";
    const loading = document.createElement("p");
    loading.className = "workspace-loading";
    loading.textContent = "Loading websites…";
    websiteContainer.append(loading);
    group.append(websiteContainer);
    websiteList.append(group);

    fetch(`/api/workspaces/${encodeURIComponent(workspace.id)}/websites`, { credentials: "same-origin" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to load websites.");
        return data;
      })
      .then(data => {
        websiteContainer.replaceChildren();
        if (!data.websites?.length) {
          const empty = document.createElement("p");
          empty.className = "workspace-loading";
          empty.textContent = "No websites have been added to this workspace yet.";
          websiteContainer.append(empty);
          return;
        }
        for (const website of data.websites) {
          const item = document.createElement("div");
          item.className = "website-row";
          const details = document.createElement("div");
          const websiteName = document.createElement("strong");
          websiteName.textContent = website.name;
          const slug = document.createElement("small");
          slug.textContent = website.slug;
          details.append(websiteName, slug);
          const actions = document.createElement("div");
          actions.className = "website-actions";
          const status = document.createElement("span");
          status.className = "website-status";
          status.textContent = website.status;
          const manage = document.createElement("button");
          manage.className = "manage-button";
          manage.type = "button";
          manage.textContent = "Manage website";
          manage.addEventListener("click", () => openWebsite(workspace, website));
          actions.append(status, manage);
          item.append(details, actions);
          websiteContainer.append(item);
        }
      })
      .catch(() => {
        websiteContainer.replaceChildren();
        const error = document.createElement("p");
        error.className = "workspace-loading";
        error.textContent = "Websites could not be loaded. Refresh and try again.";
        websiteContainer.append(error);
      });
  }
}

async function saveBusinessInfo(event) {
  event.preventDefault();
  if (!activeWebsite || !canEditWebsite) return;
  const formData = new FormData(editorForm);
  const site = { ...readDocument("site", {}) };
  for (const field of siteFields) {
    const value = String(formData.get(field) ?? "").trim();
    if (value) site[field] = value;
    else delete site[field];
  }
  const coreValues = String(formData.get("coreValues") ?? "")
    .split(",").map(value => value.trim()).filter(Boolean);
  if (coreValues.length) site.coreValues = coreValues.slice(0, 12);
  else delete site.coreValues;

  const contentMap = new Map(activeContent.map(item => [item.key, item.value]));
  contentMap.set("site", JSON.stringify(site));
  const content = Array.from(contentMap, ([key, value]) => ({ key, value }));

  saveButton.disabled = true;
  setSaveStatus("Saving your changes…");
  try {
    const { workspace, website } = activeWebsite;
    const response = await fetch(
      `/api/workspaces/${encodeURIComponent(workspace.id)}/websites/${encodeURIComponent(website.id)}/content`,
      {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: activeVersion, content })
      }
    );
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 409) {
        setSaveStatus("This website was changed elsewhere. Close and reopen it to load the latest version.");
      } else {
        setSaveStatus(data.message || "Your changes could not be saved. Please try again.");
      }
      return;
    }
    activeVersion = data.version;
    activeContent = content;
    setSaveStatus("Your business information has been saved.", "success");
    showNotice("Changes saved.", "Your business information has been updated in the website draft.", "success");
  } catch {
    setSaveStatus("We could not connect. Your changes are still on this screen. Try saving again.");
  } finally {
    saveButton.disabled = !canEditWebsite;
  }
}

if (editorForm) editorForm.addEventListener("submit", saveBusinessInfo);
if (closeEditorButton) closeEditorButton.addEventListener("click", closeEditor);

const loginPanel = document.getElementById("login-panel");
const loginForm = document.getElementById("login-form");
const loginStatus = document.getElementById("login-status");
const loginSubmit = document.getElementById("login-submit");
const resendVerification = document.getElementById("resend-verification");
const signOutButton = document.getElementById("sign-out");
const forgotPasswordOpen = document.getElementById("forgot-password-open");
const forgotPasswordForm = document.getElementById("forgot-password-form");
const forgotPasswordStatus = document.getElementById("forgot-password-status");
const forgotPasswordSubmit = document.getElementById("forgot-password-submit");
const backToLogin = document.getElementById("back-to-login");
const resetPasswordForm = document.getElementById("reset-password-form");
const resetPasswordStatus = document.getElementById("reset-password-status");
const resetPasswordSubmit = document.getElementById("reset-password-submit");
const resetPasswordToken = new URLSearchParams(window.location.search).get("token");


if (resendVerification) {
  resendVerification.addEventListener("click", async () => {
    const email = String(new FormData(loginForm || document.createElement("form")).get("email") || "").trim();
    if (!email) {
      if (loginStatus) loginStatus.textContent = "Enter your email address above first.";
      return;
    }
    resendVerification.disabled = true;
    if (loginStatus) loginStatus.textContent = "Requesting a new verification email…";
    try {
      const response = await fetch("/api/auth/send-verification-email", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          callbackURL: `${window.location.origin}/?verified=1`
        })
      });
      if (!response.ok) throw new Error("We could not request a verification email right now. Please try again later.");
      if (loginStatus) loginStatus.textContent = "If this account needs verification, a new email will be sent. Check your inbox and spam folder.";
    } catch (error) {
      if (loginStatus) loginStatus.textContent = error.message || "We could not request a verification email. Please try again.";
    } finally {
      resendVerification.disabled = false;
    }
  });
}

if (forgotPasswordOpen) {
  forgotPasswordOpen.addEventListener("click", () => {
    if (loginForm) loginForm.hidden = true;
    forgotPasswordForm.hidden = false;
    if (forgotPasswordStatus) forgotPasswordStatus.textContent = "";
  });
}

if (backToLogin) {
  backToLogin.addEventListener("click", () => {
    forgotPasswordForm.hidden = true;
    if (loginForm) loginForm.hidden = false;
    if (loginStatus) loginStatus.textContent = "";
  });
}

if (forgotPasswordForm) {
  forgotPasswordForm.addEventListener("submit", async event => {
    event.preventDefault();
    const email = String(new FormData(forgotPasswordForm).get("email") || "").trim();
    if (!email) return;
    forgotPasswordSubmit.disabled = true;
    forgotPasswordStatus.textContent = "Requesting a secure reset link…";
    try {
      const response = await fetch("/api/auth/request-password-reset", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          redirectTo: `${window.location.origin}/?reset-password=1`
        })
      });
      if (!response.ok) throw new Error("Password reset is not available right now.");
      forgotPasswordForm.reset();
      forgotPasswordStatus.textContent = "If an account matches that email, a password reset link will be sent. Check your inbox.";
    } catch (error) {
      forgotPasswordStatus.textContent = error.message || "We could not send the reset link. Please try again.";
    } finally {
      forgotPasswordSubmit.disabled = false;
    }
  });
}

if (resetPasswordToken && resetPasswordForm) {
  if (loginForm) loginForm.hidden = true;
  if (forgotPasswordOpen) forgotPasswordOpen.hidden = true;
  resetPasswordForm.hidden = false;
  const heading = document.getElementById("login-heading");
  if (heading) heading.textContent = "Choose a new password";
  const intro = document.querySelector("#login-panel > div > p:last-child");
  if (intro) intro.textContent = "Choose a strong password to secure your EdSprout workspace.";
}

if (resetPasswordForm) {
  resetPasswordForm.addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(resetPasswordForm);
    const password = String(form.get("password") || "");
    const confirmation = String(form.get("confirmPassword") || "");
    if (password.length < 12) {
      resetPasswordStatus.textContent = "Use at least 12 characters for your new password.";
      return;
    }
    if (password !== confirmation) {
      resetPasswordStatus.textContent = "The two passwords do not match.";
      return;
    }
    resetPasswordSubmit.disabled = true;
    resetPasswordStatus.textContent = "Updating your password securely…";
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: password, token: resetPasswordToken })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "This reset link is invalid or has expired. Request a new one.");
      resetPasswordForm.reset();
      resetPasswordForm.hidden = true;
      if (loginForm) loginForm.hidden = false;
      if (forgotPasswordOpen) forgotPasswordOpen.hidden = false;
      const heading = document.getElementById("login-heading");
      if (heading) heading.textContent = "Sign in to your workspace";
      const intro = document.querySelector("#login-panel > div > p:last-child");
      if (intro) intro.textContent = "Use the email address and password provided by EdSprout.";
      window.history.replaceState(null, "", window.location.pathname);
      if (loginStatus) loginStatus.textContent = "Your password has been updated. You can now sign in.";
    } catch (error) {
      resetPasswordStatus.textContent = error.message || "We could not update your password. Please try again.";
    } finally {
      resetPasswordSubmit.disabled = false;
    }
  });
}


if (loginForm) {
  loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(loginForm);
    const email = String(form.get("email") || "").trim();
    const password = String(form.get("password") || "");
    if (!email || !password) return;
    loginSubmit.disabled = true;
    loginStatus.textContent = "Signing in securely…";
    try {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        loginStatus.textContent = response.status === 404
          ? "Secure sign-in is not connected yet. Please try again later."
          : (data.message || "We could not sign you in. Check your details and try again.");
        return;
      }
      loginForm.reset();
      loginStatus.textContent = "";
      if (loginPanel) loginPanel.hidden = true;
      if (signOutButton) signOutButton.hidden = false;
      await initialiseWorkspace();
    } catch {
      loginStatus.textContent = "Connection problem. Please try again.";
    } finally {
      loginSubmit.disabled = false;
    }
  });
}

if (signOutButton) {
  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    try {
      const response = await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: "{}"
      });
      if (!response.ok) throw new Error("Sign out failed.");
      if (signOutButton) signOutButton.hidden = true;
      if (websiteList) websiteList.hidden = false;
      if (editor) editor.hidden = true;
      if (loginPanel) loginPanel.hidden = false;
      if (loginStatus) loginStatus.textContent = "You have signed out.";
      showNotice("You have signed out.", "Sign in again to access your website workspace.");
    } catch {
      showNotice("We could not sign you out.", "Please check your connection and try again.");
    } finally {
      signOutButton.disabled = false;
    }
  });
}

async function initialisePlatformOnboarding() {
  const panel = document.getElementById("platform-onboarding");
  if (!panel) return;
  try {
    const response = await fetch("/api/platform/workspaces", { credentials: "same-origin" });
    if (response.ok) panel.hidden = false;
  } catch {
    // Non-operators and temporary failures do not see platform controls.
  }
}

const onboardingForm = document.getElementById("client-onboarding-form");
if (onboardingForm) {
  onboardingForm.addEventListener("submit", async event => {
    event.preventDefault();
    const status = document.getElementById("client-onboarding-status");
    const submit = document.getElementById("client-onboarding-submit");
    const values = Object.fromEntries(new FormData(onboardingForm).entries());
    submit.disabled = true;
    status.textContent = "Creating the client's secure account and draft website…";
    try {
      const response = await fetch("/api/platform/clients", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.message || data.message || "The client workspace could not be created.");
      onboardingForm.reset();
      status.textContent = data.verificationRequested
        ? "Client workspace created. The verification email request was accepted. The website is a private draft."
        : "Client workspace created, but the verification email request did not complete. Check email configuration before inviting the client to sign in.";
      status.dataset.tone = data.verificationRequested ? "success" : "warning";
      await initialiseWorkspace();
    } catch (error) {
      status.textContent = error.message || "We could not complete onboarding. Please try again.";
      status.dataset.tone = "error";
    } finally {
      submit.disabled = false;
    }
  });
}

async function initialiseWorkspace() {
  try {
    const response = await fetch("/api/me", { credentials: "same-origin" });
    if (response.status === 503) {
      if (loginPanel) loginPanel.hidden = true;
      if (signOutButton) signOutButton.hidden = true;
      showNotice("Your workspace is being prepared.", "Secure sign-in is not connected yet. Your website data will appear here after your EdSprout account is activated.");
      return;
    }
    if (response.status === 401) {
      if (loginPanel) loginPanel.hidden = false;
      if (websiteList) websiteList.hidden = true;
      if (signOutButton) signOutButton.hidden = true;
      showNotice("Please sign in to continue.", "Your website information is protected and will appear after you sign in.");
      return;
    }
    if (!response.ok) throw new Error("Account check failed.");
    const workspacesResponse = await fetch("/api/workspaces", { credentials: "same-origin" });
    if (!workspacesResponse.ok) throw new Error("Workspace list could not be loaded.");
    const data = await workspacesResponse.json();
    if (loginPanel) loginPanel.hidden = true;
    if (signOutButton) signOutButton.hidden = false;
    showNotice("You are securely signed in.", "Your workspace access is active. Only businesses assigned to your account are displayed.", "success");
    renderWebsites(data.workspaces ?? []);
    await initialisePlatformOnboarding();
  } catch {
    showNotice("We could not connect just now.", "Please check your connection and refresh the page.");
  }
}

initialiseWorkspace();


const MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

function mediaEndpoint(assetId = "") {
  if (!activeWebsite) return "";
  const { workspace, website } = activeWebsite;
  const base = `/api/workspaces/${encodeURIComponent(workspace.id)}/websites/${encodeURIComponent(website.id)}/media`;
  return assetId ? `${base}/${encodeURIComponent(assetId)}` : base;
}

function setMediaStatus(message, tone = "") {
  const status = document.getElementById("media-status");
  if (!status) return;
  status.textContent = message;
  status.dataset.tone = tone;
}

async function loadMediaLibrary() {
  const list = document.getElementById("media-list");
  const uploadButton = document.getElementById("upload-media");
  const fileInput = document.getElementById("media-file");
  if (!list || !activeWebsite) return;
  list.replaceChildren();
  const loading = document.createElement("p");
  loading.className = "field-hint";
  loading.textContent = "Loading your images…";
  list.append(loading);
  if (uploadButton) uploadButton.disabled = !canEditWebsite;
  if (fileInput) fileInput.disabled = !canEditWebsite;

  try {
    const response = await fetch(mediaEndpoint(), { credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok) {
      if (data.code === "MEDIA_NOT_CONFIGURED") {
        setMediaStatus("Image storage is not connected yet. Your website content editor is available, and EdSprout will connect image storage before uploads are enabled.");
      } else {
        setMediaStatus(data.message || "Your images could not be loaded.");
      }
      list.replaceChildren();
      mediaAssets = [];
      renderProducts(readProductsFromForm());
      return;
    }
    list.replaceChildren();
    const assets = Array.isArray(data.media) ? data.media : [];
    mediaAssets = assets;
    renderProducts(readProductsFromForm());
    if (!assets.length) {
      const empty = document.createElement("p");
      empty.className = "field-hint";
      empty.textContent = "No images have been uploaded to this website yet.";
      list.append(empty);
    }
    for (const asset of assets) {
      const card = document.createElement("article");
      card.className = "media-card";
      const image = document.createElement("img");
      image.loading = "lazy";
      image.alt = asset.name || "Website image";
      image.src = mediaEndpoint(asset.id);
      image.addEventListener("error", () => {
        image.hidden = true;
        const unavailable = document.createElement("div");
        unavailable.className = "media-image-unavailable";
        unavailable.textContent = "Preview unavailable";
        card.prepend(unavailable);
      }, { once: true });
      const details = document.createElement("div");
      details.className = "media-details";
      const name = document.createElement("strong");
      name.textContent = asset.name || "Uploaded image";
      const meta = document.createElement("small");
      meta.textContent = `${asset.type} · ${(asset.size / 1024).toFixed(0)} KB`;
      details.append(name, meta);
      card.append(image, details);
      if (canEditWebsite) {
        const actions = document.createElement("div");
        actions.className = "media-card-actions";
        const assign = (label, field, successText) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "secondary-button";
          button.textContent = label;
          button.addEventListener("click", async () => {
            const site = { ...readDocument("site", {}) };
            site[field] = asset.id;
            await saveDocument("site", site, "media-status", "upload-media", successText);
          });
          actions.append(button);
        };
        assign("Use as logo", "logoAssetId", "Website logo image selected.");
        assign("Use as hero image", "heroAssetId", "Website hero image selected.");
        const galleryButton = document.createElement("button");
        galleryButton.type = "button";
        galleryButton.className = "secondary-button";
        galleryButton.textContent = "Add to gallery";
        galleryButton.addEventListener("click", async () => {
          const site = { ...readDocument("site", {}) };
          const gallery = Array.isArray(site.galleryAssetIds) ? [...site.galleryAssetIds] : [];
          if (gallery.includes(asset.id)) {
            setMediaStatus("This image is already in the gallery.");
            return;
          }
          if (gallery.length >= 30) {
            setMediaStatus("The gallery can contain up to 30 images.");
            return;
          }
          gallery.push(asset.id);
          site.galleryAssetIds = gallery;
          await saveDocument("site", site, "media-status", "upload-media", "Image added to the website gallery.");
        });
        actions.append(galleryButton);
        card.append(actions);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove-button media-delete";
        remove.textContent = "Remove image";
        remove.addEventListener("click", () => deleteMediaAsset(asset.id, remove));
        card.append(remove);
      }
      list.append(card);
    }
    setMediaStatus(`${assets.length} image${assets.length === 1 ? "" : "s"} in this website's library.`, "success");
  } catch {
    list.replaceChildren();
    setMediaStatus("We could not connect to the media library. Please refresh and try again.");
  }
}

async function uploadMediaFile() {
  if (!activeWebsite || !canEditWebsite) return;
  const input = document.getElementById("media-file");
  const button = document.getElementById("upload-media");
  const file = input?.files?.[0];
  if (!file) {
    setMediaStatus("Choose an image before selecting Upload image.");
    return;
  }
  if (!MEDIA_TYPES.includes(file.type)) {
    setMediaStatus("Choose a JPEG, PNG, WebP or AVIF image.");
    return;
  }
  if (file.size < 1 || file.size > MAX_UPLOAD_BYTES) {
    setMediaStatus("The image must be larger than 0 bytes and no larger than 5 MB.");
    return;
  }
  const form = new FormData();
  form.append("image", file);
  button.disabled = true;
  setMediaStatus("Uploading your image…");
  try {
    const response = await fetch(mediaEndpoint(), {
      method: "POST",
      credentials: "same-origin",
      body: form
    });
    const data = await response.json();
    if (!response.ok) {
      setMediaStatus(data.code === "MEDIA_NOT_CONFIGURED"
        ? "Image storage is not connected yet. EdSprout will enable uploads after the storage setup is complete."
        : (data.message || "The image could not be uploaded."));
      return;
    }
    input.value = "";
    setMediaStatus("Your image has been uploaded.", "success");
    await loadMediaLibrary();
  } catch {
    setMediaStatus("We could not connect. Please try uploading the image again.");
  } finally {
    button.disabled = !canEditWebsite;
  }
}

async function deleteMediaAsset(assetId, button) {
  if (!activeWebsite || !canEditWebsite) return;
  button.disabled = true;
  setMediaStatus("Removing image…");
  try {
    const response = await fetch(mediaEndpoint(assetId), {
      method: "DELETE",
      credentials: "same-origin"
    });
    const data = await response.json();
    if (!response.ok) {
      setMediaStatus(data.message || "The image could not be removed.");
      button.disabled = false;
      return;
    }
    await loadMediaLibrary();
    setMediaStatus("The image has been removed from this website.", "success");
  } catch {
    setMediaStatus("We could not connect. Please try again.");
    button.disabled = false;
  }
}

document.getElementById("upload-media")?.addEventListener("click", uploadMediaFile);

function readDocument(key, fallback) {
  const item = activeContent.find(entry => entry.key === key);
  if (!item) return fallback;
  try { return JSON.parse(item.value); } catch { return fallback; }
}

function makeField(labelText, value, className = "", type = "text") {
  const label = document.createElement("label");
  if (className) label.className = className;
  label.append(document.createTextNode(labelText));
  const input = document.createElement(type === "textarea" ? "textarea" : "input");
  if (type === "textarea") input.rows = 4;
  else input.type = type;
  input.value = value ?? "";
  label.append(input);
  return { label, input };
}

function renderPages(pages) {
  const list = document.getElementById("pages-list");
  if (!list) return;
  list.replaceChildren();
  if (!pages.length) {
    const empty = document.createElement("p");
    empty.className = "field-hint";
    empty.textContent = "No pages added yet. Select Add page to create your first page.";
    list.append(empty);
  }
  pages.forEach((page, index) => {
    const card = document.createElement("article");
    card.className = "repeat-card";
    card.dataset.pageIndex = String(index);
    card.dataset.pageId = page.id;
    const heading = document.createElement("div");
    heading.className = "repeat-card-heading";
    const title = document.createElement("strong");
    title.textContent = page.title || "Untitled page";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-button";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      const next = readPagesFromForm();
      next.splice(index, 1);
      renderPages(next);
    });
    heading.append(title, remove);
    const grid = document.createElement("div");
    grid.className = "form-grid";
    const titleField = makeField("Page title", page.title);
    titleField.input.maxLength = 120;
    titleField.input.dataset.pageField = "title";
    const slugField = makeField("Page address (slug)", page.slug);
    slugField.input.maxLength = 80;
    slugField.input.dataset.pageField = "slug";
    const bodyField = makeField("Page content", page.body, "full-field", "textarea");
    bodyField.input.maxLength = 20000;
    bodyField.input.dataset.pageField = "body";
    const visibleLabel = document.createElement("label");
    visibleLabel.className = "visibility-toggle";
    const visible = document.createElement("input");
    visible.type = "checkbox";
    visible.checked = page.visible !== false;
    visible.dataset.pageField = "visible";
    visibleLabel.append(visible, document.createTextNode(" Show this page on the website"));
    grid.append(titleField.label, slugField.label, bodyField.label, visibleLabel);
    card.append(heading, grid);
    list.append(card);
  });
  list.querySelectorAll("input,textarea,select").forEach(control => control.disabled = !canEditWebsite);
  const add = document.getElementById("add-page");
  const save = document.getElementById("save-pages");
  if (add) add.disabled = !canEditWebsite || pages.length >= 30;
  if (save) save.disabled = !canEditWebsite;
}

function readPagesFromForm() {
  return Array.from(document.querySelectorAll("#pages-list .repeat-card")).map(card => {
    const get = name => card.querySelector(`[data-page-field="${name}"]`);
    const title = get("title").value.trim();
    const slug = get("slug").value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return {
      id: card.dataset.pageId || `page-${card.dataset.pageIndex}-${slug}`,
      title, slug, body: get("body").value,
      visible: get("visible").checked
    };
  });
}

function renderProducts(products) {
  const list = document.getElementById("products-list");
  if (!list) return;
  list.replaceChildren();
  if (!products.length) {
    const empty = document.createElement("p");
    empty.className = "field-hint";
    empty.textContent = "No products or services added yet. Select Add item to begin.";
    list.append(empty);
  }
  products.forEach((product, index) => {
    const card = document.createElement("article");
    card.className = "repeat-card product-card";
    card.dataset.productIndex = String(index);
    card.dataset.productId = product.id;
    card.dataset.imageAssetId = product.imageAssetId || "";
    const heading = document.createElement("div");
    heading.className = "repeat-card-heading";
    const title = document.createElement("strong");
    title.textContent = product.name || "New item";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-button";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
      const next = readProductsFromForm();
      next.splice(index, 1);
      renderProducts(next);
    });
    heading.append(title, remove);
    const grid = document.createElement("div");
    grid.className = "form-grid";
    const name = makeField("Product or service name", product.name);
    name.input.maxLength = 120;
    name.input.dataset.productField = "name";
    const price = makeField("Price (optional)", product.price ?? "", "", "number");
    price.input.min = "0";
    price.input.step = "0.01";
    price.input.dataset.productField = "price";
    const description = makeField("Description", product.description || "", "full-field", "textarea");
    description.input.maxLength = 2000;
    description.input.dataset.productField = "description";
    const imageLabel = document.createElement("label");
    imageLabel.className = "product-image-select";
    imageLabel.textContent = "Product image (optional)";
    const imageSelect = document.createElement("select");
    imageSelect.dataset.productField = "imageAssetId";
    const noImage = document.createElement("option");
    noImage.value = "";
    noImage.textContent = mediaAssets.length ? "No image selected" : "Upload images in the media library first";
    imageSelect.append(noImage);
    for (const asset of mediaAssets) {
      const option = document.createElement("option");
      option.value = asset.id;
      option.textContent = asset.name || "Uploaded image";
      imageSelect.append(option);
    }
    if (product.imageAssetId && !mediaAssets.some(asset => asset.id === product.imageAssetId)) {
      const savedOption = document.createElement("option");
      savedOption.value = product.imageAssetId;
      savedOption.textContent = "Previously selected image (not currently available)";
      imageSelect.append(savedOption);
    }
    imageSelect.value = product.imageAssetId || "";
    imageLabel.append(imageSelect);
    const visibleLabel = document.createElement("label");
    visibleLabel.className = "visibility-toggle";
    const visible = document.createElement("input");
    visible.type = "checkbox";
    visible.checked = product.visible !== false;
    visible.dataset.productField = "visible";
    visibleLabel.append(visible, document.createTextNode(" Show this item on the website"));
    grid.append(name.label, price.label, description.label, imageLabel, visibleLabel);
    card.append(heading, grid);
    list.append(card);
  });
  list.querySelectorAll("input,textarea,select").forEach(control => control.disabled = !canEditWebsite);
  const add = document.getElementById("add-product");
  const save = document.getElementById("save-products");
  if (add) add.disabled = !canEditWebsite || products.length >= 100;
  if (save) save.disabled = !canEditWebsite;
}

function readProductsFromForm() {
  return Array.from(document.querySelectorAll("#products-list .product-card")).map(card => {
    const get = name => card.querySelector(`[data-product-field="${name}"]`);
    const priceText = get("price").value.trim();
    const item = {
      id: card.dataset.productId,
      name: get("name").value.trim(),
      description: get("description").value.trim(),
      visible: get("visible").checked
    };
    const imageSelect = get("imageAssetId");
    const imageAssetId = imageSelect ? imageSelect.value : (card.dataset.imageAssetId || "");
    if (imageAssetId) item.imageAssetId = imageAssetId;
    if (priceText !== "") item.price = Number(priceText);
    return item;
  });
}

function renderTheme(theme) {
  const fields = document.getElementById("theme-fields");
  if (!fields) return;
  for (const control of fields.querySelectorAll('input[type="color"]')) {
    control.value = /^#[0-9a-fA-F]{6}$/.test(theme[control.name] || "") ? theme[control.name] : control.value;
    control.disabled = !canEditWebsite;
  }
  const save = document.getElementById("save-theme");
  if (save) save.disabled = !canEditWebsite;
}

async function saveDocument(key, value, statusId, buttonId, successText) {
  if (!activeWebsite || !canEditWebsite) return;
  const status = document.getElementById(statusId);
  const button = document.getElementById(buttonId);
  button.disabled = true;
  status.textContent = "Saving…";
  const map = new Map(activeContent.map(item => [item.key, item.value]));
  map.set(key, JSON.stringify(value));
  const content = Array.from(map, ([itemKey, itemValue]) => ({ key: itemKey, value: itemValue }));
  try {
    const { workspace, website } = activeWebsite;
    const response = await fetch(
      `/api/workspaces/${encodeURIComponent(workspace.id)}/websites/${encodeURIComponent(website.id)}/content`,
      { method: "PUT", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedVersion: activeVersion, content }) }
    );
    const data = await response.json();
    if (!response.ok) {
      status.textContent = response.status === 409
        ? "This website changed elsewhere. Close and reopen it to load the latest version."
        : (data.message || "Could not save. Please try again.");
      return;
    }
    activeVersion = data.version;
    activeContent = content;
    status.textContent = successText;
    status.dataset.tone = "success";
    showNotice("Changes saved.", successText, "success");
  } catch {
    status.textContent = "Connection problem. Your entries remain on this screen. Please try again.";
  } finally {
    button.disabled = !canEditWebsite;
  }
}

document.getElementById("add-page")?.addEventListener("click", () => {
  const pages = readPagesFromForm();
  if (pages.length >= 30) return;
  pages.push({ id: `page-${crypto.randomUUID()}`, title: "", slug: "", body: "", visible: true });
  renderPages(pages);
  const cards = document.querySelectorAll("#pages-list .repeat-card");
  const last = cards[cards.length - 1];
  if (last) {
    last.dataset.pageId = pages[pages.length - 1].id;
    last.querySelector('[data-page-field="title"]')?.focus();
  }
});

document.getElementById("save-pages")?.addEventListener("click", () => {
  const pages = readPagesFromForm();
  const ids = new Set();
  const slugs = new Set();
  for (const page of pages) {
    if (!page.title || !page.slug || !page.body.trim()) {
      setDocumentStatus("pages-status", "Each page needs a title, page address and content.");
      return;
    }
    if (ids.has(page.id) || slugs.has(page.slug)) {
      setDocumentStatus("pages-status", "Each page must have a unique page address.");
      return;
    }
    ids.add(page.id); slugs.add(page.slug);
  }
  saveDocument("pages", pages, "pages-status", "save-pages", "Your website pages have been saved.");
});

document.getElementById("add-product")?.addEventListener("click", () => {
  const products = readProductsFromForm();
  if (products.length >= 100) return;
  products.push({ id: `product-${crypto.randomUUID()}`, name: "", description: "", visible: true });
  renderProducts(products);
  const cards = document.querySelectorAll("#products-list .product-card");
  const last = cards[cards.length - 1];
  if (last) last.querySelector('[data-product-field="name"]')?.focus();
});

document.getElementById("save-products")?.addEventListener("click", () => {
  const products = readProductsFromForm();
  const ids = new Set();
  for (const product of products) {
    if (!product.name) {
      setDocumentStatus("products-status", "Every item needs a name.");
      return;
    }
    if (ids.has(product.id)) {
      setDocumentStatus("products-status", "Each item must have a unique ID.");
      return;
    }
    if (product.price !== undefined && (!Number.isFinite(product.price) || product.price < 0)) {
      setDocumentStatus("products-status", "Enter a valid price of zero or more.");
      return;
    }
    ids.add(product.id);
  }
  saveDocument("products", products, "products-status", "save-products", "Your products and services have been saved.");
});

document.getElementById("save-theme")?.addEventListener("click", () => {
  const theme = {};
  document.querySelectorAll("#theme-fields input[type='color']").forEach(input => theme[input.name] = input.value);
  saveDocument("theme", theme, "theme-status", "save-theme", "Your website colours have been saved.");
});

function setDocumentStatus(id, message) {
  const status = document.getElementById(id);
  if (status) status.textContent = message;
}


async function loadReleaseHistory() {
  const list = document.getElementById("release-list");
  const status = document.getElementById("release-status");
  const button = document.getElementById("prepare-release");
  if (!list || !activeWebsite) return;
  const workspace = activeWebsite.workspace;
  const website = activeWebsite.website;
  if (button) button.disabled = !canEditWebsite;
  list.replaceChildren();
  try {
    const path = "/api/workspaces/" + encodeURIComponent(workspace.id) + "/websites/" + encodeURIComponent(website.id) + "/releases";
    const response = await fetch(path, { credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Could not load release history.");
    const releases = data.releases || [];
    if (!releases.length) {
      const empty = document.createElement("p"); empty.className = "field-hint"; empty.textContent = "No releases prepared yet."; list.append(empty);
    }
    for (const release of releases) {
      const item = document.createElement("article"); item.className = "release-item";
      const heading = document.createElement("strong"); heading.textContent = "Release " + release.releaseNumber;
      const details = document.createElement("span"); details.textContent = "Content version " + release.contentVersion + " · " + release.status;
      const date = document.createElement("time"); date.textContent = new Date(release.createdAt).toLocaleString();
      item.append(heading, details, date);
      if (["prepared", "superseded"].includes(release.status) && canPublishWebsite) {
        const publish = document.createElement("button");
        publish.type = "button"; publish.className = "secondary-button"; publish.textContent = release.status === "superseded" ? "Restore this version" : "Activate release";
        publish.addEventListener("click", async () => {
          publish.disabled = true;
          if (status) status.textContent = "Checking the release and its images before activation…";
          try {
            const activatePath = path + "/" + encodeURIComponent(release.id) + "/activate";
            const result = await fetch(activatePath, { method: "POST", credentials: "same-origin" });
            const payload = await result.json();
            if (!result.ok) throw new Error(payload.message || "The release could not be activated.");
            if (status) status.textContent = payload.public
              ? (payload.release.restored ? "Previous release " : "Release ") + release.releaseNumber + " is active on " + payload.hostname + "."
              : (payload.release.restored ? "Previous release " : "Release ") + release.releaseNumber + " is now the active version. Connect a verified website address before visitors can reach it.";
            await loadReleaseHistory();
          } catch (error) {
            if (status) status.textContent = error.message || "The release could not be activated.";
            publish.disabled = false;
          }
        });
        item.append(publish);
      }
      list.append(item);
    }
    const active = releases.find(release => release.status === "active");
    if (status) status.textContent = active
      ? "Release " + active.releaseNumber + " is the active version. Your website address must be connected before visitors can reach it."
      : "Prepared releases are saved versions only. Activate one when it is ready.";
  } catch (error) {
    if (status) status.textContent = error.message || "Release history could not be loaded.";
  }
}

document.getElementById("prepare-release")?.addEventListener("click", async () => {
  if (!activeWebsite || !canEditWebsite) return;
  const button = document.getElementById("prepare-release");
  const status = document.getElementById("release-status");
  const workspace = activeWebsite.workspace;
  const website = activeWebsite.website;
  button.disabled = true;
  if (status) status.textContent = "Preparing a fixed version of your saved website…";
  try {
    const path = "/api/workspaces/" + encodeURIComponent(workspace.id) + "/websites/" + encodeURIComponent(website.id) + "/releases";
    const response = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expectedVersion: activeVersion }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "The release could not be prepared.");
    if (status) status.textContent = "Release " + data.release.releaseNumber + " is prepared. It is saved safely, but it is not public.";
    await loadReleaseHistory();
  } catch (error) {
    if (status) status.textContent = error.message || "The release could not be prepared. Please try again.";
  } finally {
    button.disabled = !canEditWebsite;
  }
});
document.getElementById("preview-draft")?.addEventListener("click", () => {
  if (!activeWebsite) return;
  const { workspace, website } = activeWebsite;
  const url = `/api/workspaces/${encodeURIComponent(workspace.id)}/websites/${encodeURIComponent(website.id)}/preview`;
  window.open(url, "_blank", "noopener,noreferrer");
});
