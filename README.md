# mcxiaoshan's personal site

[mcxiaoshan.ccwu.cc](https://mcxiaoshan.ccwu.cc) runs on Astro 5 and Cloudflare Workers. The home and about pages are built as static assets. The journal, guestbook API, and administrator dashboard run on the Worker. Cloudflare D1 stores guestbook messages, journal entries, and uploaded journal images.

## Site guides

- [Administrator login](docs/admin-login.md)
- [Guestbook](docs/guestbook.md)
- [Journal management](docs/journal-management.md)

## Project structure

- `src/pages/` contains the public pages, administrator dashboard, and API routes.
- `src/components/` and `src/styles/` contain shared interface components and styles.
- `src/server/` contains authentication, guestbook, and journal logic.
- `migrations/` contains the D1 schema and the migration that imports the original Markdown article.
- `src/content/blog/` retains the original Markdown article. Published journal pages read from D1.
- `public/` contains static assets such as fonts and the site background.

## Commands

Run these commands from the project root with Node.js 22 or later.

| Command                           | Action                                           |
| :-------------------------------- | :----------------------------------------------- |
| `npm ci`                          | Install dependencies from the lockfile           |
| `npm run dev`                     | Start Astro at `localhost:4321`                   |
| `npm run build`                   | Build the site into `dist/`                       |
| `npm run preview`                 | Build and preview the site with Wrangler         |
| `npm run check`                   | Build, type-check, and run a deployment dry run   |
| `npm run build && npm run deploy` | Deploy the built site to Cloudflare Workers       |
| `npx wrangler tail`               | Follow logs for the configured Worker            |

## Credit

This theme is based off of the lovely [Bear Blog](https://github.com/HermanMartinus/bearblog/).
