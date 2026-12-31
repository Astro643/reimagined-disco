# Docker deployment

The production image runs the app only. Keep the existing hosted PostgreSQL database; `compose.yaml` is for disposable CI/test databases, not production.

## Render

`render.yaml` selects `runtime: docker`, with the repository-root Dockerfile and build context. Render uses the image's default command and the existing `/healthz` health check.

For a Blueprint-managed service, merge this change and sync the Blueprint. If the service was configured independently in the dashboard, change its runtime to Docker under Settings → Build → Source and select this repository/branch. Keep the existing runtime environment variables and public URL. Do not remove the old deployment until the new image is healthy.

Keep `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `MAILEROO_API_KEY`, `MAILEROO_FROM`, and provider credentials in the hosting platform's runtime environment. Do not put secrets in the Dockerfile, image build arguments, or source control. The image build does not require production credentials.

## Image behavior

- Node 24 on Debian bookworm-slim; npm 11.13.0 installs the committed lockfile during the build.
- Build stage runs the TypeScript check. Runtime retains the source and tooling required by the TypeScript loader and Remix's runtime asset generation.
- Non-root user; Node runs directly as the container process and handles SIGTERM.
- Default `PORT=10000`; hosting platforms can override it. Expose/map the same port when overriding.
- Health check: `GET /healthz` (liveness only, not a database or external-provider readiness guarantee).
- No database, browser binaries, test reports, or environment files are bundled in the runtime image. Browser and compute execution continue using the configured external services.

## CI

The `docker-image` job builds the production image without secrets, starts a disposable Compose database, then boots the image with test-only runtime configuration. It checks the health endpoint, login page, and non-root user, and always removes its containers. Existing unit and browser jobs remain separate.

For a manual image build (optional; not required for this CI/Render workflow):

```sh
docker build -t controller .
```

## Public image publishing

After this configuration is merged, successful pushes to `main` publish to `ghcr.io/astro643/reimagined-disco`. The unit, browser, and production-container checks must all pass first. A failing browser journey prevents publishing even when the image itself builds.

- Each revision gets a `sha-<full-commit-id>` tag. Prefer that tag or its registry digest when deploying a specific version.
- `latest` updates only when the publishing commit is still the current `main` tip.
- Pull requests and other branches cannot publish. The job uses `GITHUB_TOKEN`, not a separately stored personal access token, with `contents: read` and `packages: write` permissions.
- The image package is intentionally public. The job requires an existing public package before pushing and verifies public visibility again after the push. It does not change visibility automatically. If the package is missing, create it and set its visibility to Public in GitHub package settings first.
- If publishing cannot access an existing package, grant this repository Actions access in that package's settings. Keep the package public as intended, but fix repository access rather than adding broader token permissions.

Find the image in the GitHub account's Packages section after the first successful publish. No image has been published merely by opening the configuration pull request.

Render can keep building from the repository Dockerfile; GHCR provides a stored, versioned copy and does not switch Render to registry-based deployment. The public image can be pulled without private-package credentials. Publishing still requires authentication. No production secrets or environment files should be included in this publicly downloadable image.

## Automatic Render deployment from GHCR

For a Render service that pulls a prebuilt image, set its image address to `ghcr.io/astro643/reimagined-disco:latest`. Keep the image's default start command and your existing runtime environment variables. A fixed `sha-...` tag will remain pinned and will not follow `latest`.

1. Copy the service's deploy hook from Render's service settings. Treat the whole URL as a secret because it can trigger deployments.
2. In this GitHub repository, open Settings → Secrets and variables → Actions and add a repository secret named `RENDER_DEPLOY_HOOK_URL` containing that URL. Never commit it or paste it into issues, pull requests, or logs.
3. Merge the workflow change into `main`. Subsequent successful main publishes request a Render deployment only after pushing `latest`. This setup does not change the Render service's image address for you.

The hook runs inside the serialized publishing job. It is skipped for pull requests, failed checks or publishing, and commits that do not update `latest`. The main tip is checked again immediately before requesting deployment; a superseded commit skips the hook. GitHub publishing and Render deployment are separate calls, so these checks narrow, but cannot eliminate, the race with a simultaneous new push. If the secret is missing, publishing still succeeds but the workflow emits an explicit warning that automatic deployment is skipped. Invalid hooks and unsuccessful HTTP requests fail the deployment step without undoing the published image. The hook request is not retried automatically, to avoid duplicate deploys after an ambiguous network failure. Only an HTTP 2xx response counts as an accepted request. Acceptance does not mean the app is already healthy; check Render for the deployment result.

Repository-backed Render services can continue using their existing repository deployment setup instead. To use this GHCR flow, first configure an image-backed service; a deploy hook alone does not switch the deployment source. Avoid a separate deploy trigger that runs before CI and publishing complete.

See [Render deploy hooks](https://render.com/docs/deploy-hooks) for the provider's deployment-hook documentation.
