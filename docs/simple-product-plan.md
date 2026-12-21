# EdSprout Website Studio: simple product plan

## What we are building

One EdSprout-controlled platform where each client can manage their own business website without seeing or changing another client's information.

The client experience should feel simple:

1. Sign in.
2. Open their business website.
3. Choose what to change: business details, pages, products, photos, colours or contact links.
4. Preview the changes.
5. Publish when ready.

EdSprout staff can create client workspaces, invite the right people, help with website setup and manage publishing support.

## Keep the product simple

- One clear dashboard, not a collection of technical screens.
- Plain-language labels and guided editing.
- Save drafts automatically where practical.
- A visible Preview button before Publish.
- Clear success and error messages.
- Mobile-first layout because many clients will use phones.
- Clients only see workspaces they are authorised to access.
- Start with the essential website sections; add advanced features only when clients need them.

## Build order

### Stage 1: foundation
- Tenant and website data model.
- Secure account and permission design.
- Automated tests for isolation and data integrity.

### Stage 2: usable editor
- Workspace and website selection.
- Edit business information and page content.
- Upload and manage images.
- Preview changes on mobile and desktop.

### Stage 3: publishing
- Publish a website to its own public address.
- Keep drafts separate from the live website.
- Provide safe rollback to a previous published version.

### Stage 4: client operations
- Invitations and roles.
- Activity history and backups.
- EdSprout platform administration.

## What we will deliberately avoid

- Building features before the basic editing journey works.
- Asking clients to understand hosting, code, GitHub or databases.
- Giving clients access to EdSprout infrastructure.
- Turning the dashboard into a complicated website builder.
- Connecting production services before the local design and tests are ready.

## Current project status

The repository contains an early dashboard shell, tenant-aware API scaffolding, database migrations, permission checks, invitation service foundations and automated tests.

It is not yet a live customer platform. Authentication, real database provisioning, image storage, the visual editor and production publishing still need to be completed and tested.

The next implementation priority is to make the website content model and editor journey coherent before connecting live authentication or infrastructure.
