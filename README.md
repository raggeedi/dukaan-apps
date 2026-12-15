# Dukaan

An offline-first shop app (sell, stock, credit book) for small shops.
It runs in the browser as an installable app (PWA) and keeps working with no internet.

Architecture plan: local SQLite on the phone → PowerSync → Supabase, hosted on Cloudflare.

## Run it on your computer

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install      # download the libraries listed in package.json
npm run dev      # start the app at http://localhost:5173
```

To try it offline: run `npm run build` then `npm run preview`, open the page once,
then in Chrome DevTools → Network choose **Offline** and reload. The app still opens
and the products are still there.

No Supabase or PowerSync account is needed yet: the app only uses its local database.

## How the code is organised

| File | What it does |
| --- | --- |
| `index.html` | The single web page. It has an empty `<div id="root">` that React fills in. |
| `src/main.tsx` | Runs first. Opens the local database, adds demo products, then draws the app. |
| `src/App.tsx` | The frame: shows the current screen and the bottom tab bar. |
| `src/db/schema.ts` | Lists the local tables and their columns. Must match Supabase. |
| `src/db/database.ts` | Creates the local SQLite database and the demo products. |
| `src/screens/SellScreen.tsx` | The Sell screen: search, category chips, product grid, cart. |
| `src/components/ProductCard.tsx` | One product tile in the grid. |
| `src/components/CartSheet.tsx` | The cart panel that slides up from the bottom. |
| `src/components/BottomNav.tsx` | The dark tab bar (Sell, Credit, Stock, Report, More). |
| `src/cart/useCart.ts` | Cart logic: add, remove, clear, total. |
| `src/lib/money.ts` | Formats numbers as money, e.g. `UGX 5,500`. |
| `src/styles.css` | All the colours, spacing and layout. |
| `supabase/migrations/…sql` | The cloud database tables and security rules, for later. |
| `vite.config.ts` | Build tool settings, including the offline service worker. |

## Setting up the cloud (later)

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste the file in `supabase/migrations/`, and run it.
3. Create a free instance at [powersync.com](https://www.powersync.com) and connect it to
   your Supabase project (follow their Supabase guide).
4. We will then add a connector so the local database syncs. Before that, we remove
   the demo products so they do not get uploaded.
