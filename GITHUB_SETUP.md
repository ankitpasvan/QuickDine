# GitHub setup — QuickDine

What has to happen before this project can live on GitHub. **Nothing on
this page has been run yet** — no repo exists, no remote is configured,
nothing has been pushed. The commands at the bottom are for the parent
agent to run only after the user approves.

## Decisions the user must make

1. **Repository name** — e.g. `quickdine` (no name has been chosen yet).
   Decide the exact name; it becomes the repo URL
   (`github.com/<owner>/<repo-name>`).
2. **Visibility: public or private** — decide before creating the repo.
   The code contains no secrets (see below), but the seed demo accounts
   and the reference-restaurant data are in the history either way.
3. **GitHub account/owner** — which account or organisation owns the repo
   (the user's personal account is assumed unless he says otherwise).

## Blockers / facts

- **`gh` is not authenticated in this VM.** The repo therefore cannot be
  created from here with `gh repo create`. Two ways forward:
  - (a) Create the repo on **github.com** (New repository → name from
    decision 1 → visibility from decision 2 → create with NO README,
    NO .gitignore, NO licence, so it starts empty), then the parent
    agent connects this folder to it (commands below); or
  - (b) Run `gh auth login` on a machine where the user is signed in to
    GitHub, then `gh repo create` from there.
- **No secrets in this folder may be pushed.** The root `.gitignore`
  excludes `.env` and `.env.*` (except `.env.example`), `node_modules/`,
  `frontend/dist/`, `backend/uploads/`, logs and OS files. Before the
  first push, verify with `git status` that `backend/.env` is NOT listed.
  `backend/.env` exists in this workspace with a locally generated
  `JWT_SECRET` — it stays on this machine only and must never be reused
  as the production secret (generate a fresh one for deployment; see
  `DEPLOYMENT.md`).
- **The laptop copy is the live copy.** The working project lives at
  `C:\Users\ASUS\Desktop\QuickDine` on the user's laptop. Decide whether
  the repo is seeded from this workspace folder or from the laptop copy —
  they must be reconciled first (the laptop has the running dev servers
  and any uncommitted local changes); do not push from both places.

## Commands the parent agent will run once approved

Run in the project root, after the empty repo exists on GitHub:

```bash
git init
git add .
git status        # CHECK: backend/.env, node_modules, dist, uploads must NOT appear
git commit -m "Initial commit: QuickDine MERN table-booking platform"
git branch -M main
git remote add origin https://github.com/<owner>/<repo-name>.git
git push -u origin main
```

If the repo was created with `gh` instead, the last two lines become:

```bash
gh repo create <repo-name> --public|--private --source=. --remote=origin --push
```

Do not run any of the above until the user has confirmed the repo name,
the visibility, and the owner account.
