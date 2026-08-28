# Sparkle Football Team

Responsive S.F.T. team management with RBAC, player cards, match approvals, events, jersey pools, wallets, notifications, and live auction updates.

Players can edit their own profile and upload a photo from **My Profile**. Auction administrators can create teams, feature players, approve selected bidders, open one player lot at a time, and close the lot to record the winning team and price.

## Run locally

Requires Node.js 20+.

```bash
npm install
npm run setup
npm run dev
```

Open `http://localhost:5173`. API: `http://localhost:4000`.

Admin login: `admin@sft.local` / `Admin123!`

The included `.env` uses the supplied Neon URL. Replace the JWT secret, seeded password, and database password before production.

## Share through GitHub

Create an empty GitHub repository, then run these commands from the project root:

```bash
git init
git add .
git commit -m "Initial Sparkle FT platform"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/sparkle-ft-web.git
git push -u origin main
```

Do not commit `.env`. Invite a contributor from **GitHub repository > Settings > Collaborators > Add people**. They can then clone the project, create a branch, and push changes:

```bash
git clone https://github.com/YOUR-USERNAME/sparkle-ft-web.git
cd sparkle-ft-web
git checkout -b feature/my-change
npm install
git add .
git commit -m "Describe the change"
git push -u origin feature/my-change
```
