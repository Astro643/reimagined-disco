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
