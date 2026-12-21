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

async function openWebsite(workspace, website) {
  showNotice("Opening your website.", "Loading its saved business information securely.");
  const path = `/api/workspaces/${encodeURIComponent(workspace.id)}/websites/${encodeURIComponent(website.id)}/content`;
  try {
    const response = await fetch(path, { credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "The website could not be opened.");
    activeWebsite = { workspace, website };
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
    fillBusinessForm(site);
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
  const site = {};
  for (const field of siteFields) {
    const value = String(formData.get(field) ?? "").trim();
    if (value) site[field] = value;
  }
  const coreValues = String(formData.get("coreValues") ?? "")
    .split(",").map(value => value.trim()).filter(Boolean);
  if (coreValues.length) site.coreValues = coreValues.slice(0, 12);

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

async function initialiseWorkspace() {
  try {
    const response = await fetch("/api/me", { credentials: "same-origin" });
    if (response.status === 503) {
      showNotice("Your workspace is being prepared.", "Secure sign-in is not connected yet. Your website data will appear here after your EdSprout account is activated.");
      return;
    }
    if (response.status === 401) {
      showNotice("Please sign in to continue.", "Your website information is protected and will appear after you sign in.");
      return;
    }
    if (!response.ok) throw new Error("Account check failed.");
    const workspacesResponse = await fetch("/api/workspaces", { credentials: "same-origin" });
    if (!workspacesResponse.ok) throw new Error("Workspace list could not be loaded.");
    const data = await workspacesResponse.json();
    showNotice("You are securely signed in.", "Your workspace access is active. Only businesses assigned to your account are displayed.", "success");
    renderWebsites(data.workspaces ?? []);
  } catch {
    showNotice("We could not connect just now.", "Please check your connection and refresh the page.");
  }
}

initialiseWorkspace();
