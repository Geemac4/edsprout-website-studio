const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();

const notice = document.getElementById("auth-notice");
const websiteList = document.getElementById("website-list");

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

function showEmptyWebsites() {
  if (!websiteList) return;
  websiteList.replaceChildren();
  const title = document.createElement("h3");
  title.textContent = "No websites in this workspace yet";
  const description = document.createElement("p");
  description.textContent = "When EdSprout assigns a website to your workspace, it will appear here.";
  websiteList.append(title, description);
}

function renderWebsites(workspaces) {
  if (!websiteList) return;
  websiteList.replaceChildren();
  const heading = document.createElement("h3");
  heading.textContent = workspaces.length ? "Your workspace access is active" : "No workspace assigned yet";
  const description = document.createElement("p");
  description.textContent = workspaces.length
    ? "Your websites and access are listed below."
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
        if (!response.ok) throw new Error("Unable to load websites.");
        return response.json();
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
          const status = document.createElement("span");
          status.className = "website-status";
          status.textContent = website.status;
          item.append(details, status);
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
