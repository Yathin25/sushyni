# Security Policy & Deployment Hardening

## Public Deployment Recommendations
1. **Keep the source repository private** (`Yathin25/sushyni`) and deploy via a static host that supports private-repo builds (such as Cloudflare Pages, Vercel, or Netlify), which will automatically apply the HTTP security headers in `_headers` / `vercel.json`.
2. **Protect the `main` branch** in GitHub (`Settings → Branches / Rulesets`):
   - Block force pushes and branch deletion.
   - Require pull request reviews and Code Owner approval (`.github/CODEOWNERS`).
   - Require signed commits (SSH or GPG).
3. **Restrict GitHub Actions** (`Settings → Actions → General`): set `GITHUB_TOKEN` permissions to **Read repository contents** and disable third-party actions if unused.
4. **Account Security**: Ensure hardware/app 2FA is enabled on GitHub and no unused deploy keys or personal access tokens have write scope.
