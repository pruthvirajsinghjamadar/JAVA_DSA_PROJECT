# Deployment Guide — Java + DSA Platform (100% Free)

Stack: **Next.js 16 (App Router) + NextAuth (Google) + MongoDB Atlas**, deployed on **Vercel Hobby** with a **MongoDB Atlas M0 Free** cluster.

No paid service is needed anywhere. The only external APIs used are Google's OAuth 2.0 endpoints (free) and your MongoDB Atlas cluster (free tier).

---

## 1. What each piece does

| Piece | Service | Cost | Purpose |
|---|---|---|---|
| Hosting | Vercel Hobby | Free | Serves the Next.js app + API routes (serverless) |
| Database | MongoDB Atlas M0 (512 MB) | Free | Stores learner progress (`learner_states`), Google accounts (`users`), and admin config (`app_config`) |
| Auth | Google OAuth 2.0 via NextAuth v4 | Free | "Continue with Google" sign-in |
| Secret | `openssl rand -base64 32` | Free | Signs session cookies (`NEXTAUTH_SECRET`) |

---

## 2. One-time local setup

```bash
npm install                 # installs dependencies
npm run mongo:check         # verifies MongoDB Atlas connection & creates indexes
npm run dev                 # http://localhost:3000
```

`.env` (or `.env.local`):

```env
MONGODB_URI=mongodb+srv://USERNAME:PASSWORD@CLUSTER.mongodb.net/java_dsa?retryWrites=true&w=majority
MONGODB_DB=java_dsa
NEXTAUTH_SECRET=generate_me_with_openssl_rand_base64_32
NEXTAUTH_URL=http://localhost:3000
GOOGLE_CLIENT_ID=....apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-...
ADMIN_KEY=some_long_random_admin_key
```

---

## 3. Google Cloud Console (OAuth credentials)

1. Go to https://console.cloud.google.com/ and create a project (free).
2. **APIs & Services → OAuth consent screen**
   - User type: **External**, fill the app name + your email.
   - Scopes: leave defaults (`email`, `profile`, `openid` are enough).
   - **Add yourself (and any testers) under "Test users"** — while the app is in "Testing" status only listed users can sign in.
3. **APIs & Services → Credentials → Create Credentials → OAuth client ID**
   - Application type: **Web application**
   - Authorized JavaScript origins:
     - `http://localhost:3000`
     - `https://YOUR-PROJECT.vercel.app`
   - Authorized redirect URIs:
     - `http://localhost:3000/api/auth/callback/google`
     - `https://YOUR-PROJECT.vercel.app/api/auth/callback/google`
4. Copy the **Client ID** and **Client secret** into `.env` (local) and later into Vercel env vars.
5. When you are ready for real users, click **"Publish app"** on the consent screen (still free).

> The redirect URI path is always `/api/auth/callback/google` for the NextAuth Google provider.

---

## 4. MongoDB Atlas database (free 512 MB M0)

1. Sign up at https://www.mongodb.com/atlas and create a free **M0** cluster.
2. Under **Database Access**, create a database user with read/write permissions.
3. Under **Network Access**, add `0.0.0.0/0` (required for Vercel serverless functions) or your local IP for dev.
4. Click **Connect → Drivers (Node.js)** and copy the `mongodb+srv://` connection string:
   ```
   mongodb+srv://USERNAME:PASSWORD@CLUSTER.mongodb.net/java_dsa?retryWrites=true&w=majority
   ```
5. Put it in `.env` (or `.env.local`) as `MONGODB_URI`, then verify and initialize indexes:
   ```bash
   npm run mongo:check
   ```

---

## 5. Deploy on Vercel

1. Push this repo to GitHub.
2. https://vercel.com → **Add New → Project** → import the repo (Hobby plan is free).
3. **Settings → Environment Variables** — add all of these (Production + Preview + Development):

   | Name | Value |
   |---|---|
   | `MONGODB_URI` | your MongoDB Atlas `mongodb+srv://...` connection string |
   | `MONGODB_DB` | optional database name (defaults to URI path or `java_dsa`) |
   | `NEXTAUTH_SECRET` | `openssl rand -base64 32` output |
   | `NEXTAUTH_URL` | `https://YOUR-PROJECT.vercel.app` |
   | `GOOGLE_CLIENT_ID` | from Google Cloud Console |
   | `GOOGLE_CLIENT_SECRET` | from Google Cloud Console |
   | `ADMIN_KEY` | your admin dashboard key |

4. Deploy. Verify your database connection at `GET /api/health` (`{"ok":true,"backend":"mongodb",...}`).
5. After the first deploy, add the production URL to Google Console redirect URIs (step 3) if you haven't already.

---

## 6. APIs this project exposes (all built in — no third-party APIs required)

Health:
- `GET /api/health` — MongoDB Atlas ping & connection status

Auth:
- `GET/POST /api/auth/[...nextauth]` — NextAuth (Google OAuth)
- `GET /api/auth/me?clientId=` — session info + account/progress linking

Course:
- `GET /api/course?clientId=`
- `POST /api/course/certificate`
- `GET /api/topics/[slug]?clientId=`
- `GET /api/topics/[slug]/code?clientId=`
- `GET /api/topics/[slug]/quiz?clientId=` · `POST /api/topics/[slug]/quiz`
- `PUT /api/topics/[slug]/read`
- `GET /api/questions/[id]/check` (quiz answer check)
- `GET /api/challenges/[id]/solution?clientId=`
- `POST /api/challenges/[id]/run` (Java evaluation — runs locally in Node, no external judge API)

Progress:
- `GET/PUT /api/learner/[clientId]`
- `GET /api/profile/[clientId]?clientId=`
- `PUT /api/progress/[clientId]`
- `PUT /api/sheet/[key]`
- `GET /api/daily?clientId=`
- `GET /api/practice?clientId=`
- `POST /api/preview/skip` · `POST /api/preview/finish-all`

Public:
- `GET /api/certificates/[code]` — certificate verification

Admin (require `ADMIN_KEY`):
- `POST /api/admin/check` · `GET /api/admin/stats` · `GET /api/admin/usage` · `GET/POST /api/admin/github`

Java code execution note: challenge runs are evaluated by the built-in `src/lib/java-evaluator.ts` (no JVM on Vercel's free functions). If you later want real compilation, wire in a free-tier Judge0 self-host or an external sandbox — nothing is required to deploy today.

---

## 7. How Google sign-in ties to progress

1. On first visit, the browser assigns an anonymous `clientId` and persists progress in MongoDB (`learner_states`).
2. On first Google sign-in, the server links that `clientId` to the user document in MongoDB (`users.clientId`).
3. Signing in on another device merges that device's progress into the account document in MongoDB and switches the browser to the account's `clientId`.
4. Signing out clears the browser's `clientId` so the next visitor starts fresh.
