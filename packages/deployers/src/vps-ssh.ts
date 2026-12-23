import { sanitizeProjectSlug, scanFilesForLeakedSecrets } from "./security.ts";
import type { DeployFile, DeployRequest, DeployResult } from "./types.ts";

/**
 * Generates a self-hosted Docker + Nginx + SSH deployment bundle for any Linux VPS.
 */
export async function generateVpsDeployBundle(req: DeployRequest): Promise<DeployResult> {
  const leaks = scanFilesForLeakedSecrets(req.files);
  if (leaks.length > 0) {
    return {
      ok: false,
      target: "vps-ssh",
      message: `Bundle generation blocked due to potential leaked secrets: ${leaks.join("; ")}`,
    };
  }

  const slug = sanitizeProjectSlug(req.projectName);

  const artifacts: DeployFile[] = [
    ...req.files.map((f) => ({
      ...f,
      path: `public/${f.path.replace(/^\/+/, "")}`,
    })),
    {
      path: "Dockerfile",
      contentType: "text/plain",
      content: `FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY public/ /usr/share/nginx/html/
EXPOSE 80
`,
    },
    {
      path: "nginx.conf",
      contentType: "text/plain",
      content: `server {
  listen 80;
  server_name _;
  root /usr/share/nginx/html;
  index index.html;

  gzip on;
  gzip_types text/plain text/css application/javascript application/json image/svg+xml;

  add_header X-Content-Type-Options "nosniff" always;
  add_header X-Frame-Options "SAMEORIGIN" always;
  add_header Referrer-Policy "strict-origin-when-cross-origin" always;

  location / {
    try_files $uri $uri/ /index.html;
  }
}
`,
    },
    {
      path: "deploy.sh",
      contentType: "text/x-shellscript",
      content: `#!/usr/bin/env bash
set -euo pipefail

# Usage: VPS_HOST=root@your-vps.example.com ./deploy.sh
VPS_HOST="\${VPS_HOST:?Set VPS_HOST=user@host}"
REMOTE_DIR="/opt/${slug}"

ssh "$VPS_HOST" "mkdir -p $REMOTE_DIR"
rsync -az --delete ./ "$VPS_HOST:$REMOTE_DIR/"
ssh "$VPS_HOST" "cd $REMOTE_DIR && docker build -t ${slug}:latest . && docker rm -f ${slug} || true && docker run -d --name ${slug} --restart unless-stopped -p 8080:80 ${slug}:latest"
`,
    },
  ];

  return {
    ok: true,
    target: "vps-ssh",
    message: `Generated VPS Docker + Nginx + SSH bundle (${artifacts.length} files) for "${slug}".`,
    artifacts,
  };
}
