# Source of the built files

## The tracking script

`assets/site.js` is built from `site-script/src/main.ts` (TypeScript, no libraries). With Node.js 20 or
newer, from `site-script`:

```bash
npm install
npx esbuild src/main.ts --bundle --minify --format=esm --target=es2020 --legal-comments=none --outfile=dist/site.js
```

Copy `dist/site.js` to the plugin's `assets/site.js`. It holds three placeholders, `__R__`, `__F__` and
`__H__`, which the plugin fills in from the site's connection code when it serves the script
(`Nahnu_Analytics_Connector_Proxy::script()`).

# Source of the in-WordPress dashboard

`assets/view/view.js` and `assets/view/view.css` are built from these files (React and TypeScript),
the same dashboard Nahnu Analytics shows in its client portal. 74 files, under the paths they have in
the Nahnu Analytics repository: `apps/portal/src` (the view's entry, `src/view.tsx`) and `apps/admin/src`
(the dashboard's parts, imported as `@admin`).

## Build

With Node.js 20 or newer, from `apps/portal`:

```bash
npm install
npx vite build -c vite.view.config.ts
```

The build writes `view.js` and `view.css` to `workers/edge/dist-view/` (as in the repository); copy them to
the plugin's `assets/view/`. Libraries come from npm: React and React DOM (MIT), with Vite and
@vitejs/plugin-react to build. Everything here is GPL-2.0-or-later, like the plugin.
