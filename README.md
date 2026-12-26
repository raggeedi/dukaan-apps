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
| `src/screens/SellScreen.tsx` | The Sell screen: search, scan, category chips, product grid (with a "+ New product" tile for the owner), cart. Opens the cart, then the checkout. |
| `src/components/CheckoutSheet.tsx` | Checkout: walk-in or client, Cash / Airtel Money / MTN MoMo, and change to give. |
| `src/components/MoneyBox.tsx`, `src/lib/useKeyboardRoom.ts` | The box for cash given (opens the phone's own number keyboard), and keeping the price, the change and Confirm in sight above that keyboard. |
| `src/sales/saveSale.ts` | Saves a finished sale: the receipt, its items and the stock taken out. |
| `src/sales/SaleSheet.tsx` | One sale (shop, Report → tap it): what was sold, and the owner's **Cancel or return items**. A cashier can only ask the owner. |
| `src/sales/saveReturn.ts`, `returnMoney.ts` | Saves a cancelled sale or items taken back, and works out the credit taken off and the money to give back. |
| `src/customers/customerActions.ts` | Adds a new client. |
| `src/lib/payments.ts` | Every way to pay (Cash, MTN MoMo, EVC Plus, Salaam Bank ...); each shop switches on its own. |
| `src/screens/CreditScreen.tsx` | The Credit tab: who you demand money from, and who demands money from you. |
| `src/components/CustomerSheet.tsx` | One client's page in the book: balance, Record payment, history. |
| `src/components/NewClientSheet.tsx` | Form to add a client from the Credit tab. |
| `src/lib/dates.ts` | Shows saved times in the phone's own time zone, and works out where "today" starts. |
| `src/db/demoSales.ts` | Fake clients and 30 days of fake sales for learning. Runs only when there are no sales. Remove its call in `main.tsx` for a real shop. |
| `src/screens/ReportScreen.tsx` | The Report tab: sales, profit, money in by method, credit, top sellers, recent sales. |
| `src/screens/StockScreen.tsx` | The Stock screen: how many of each product you have, red when running low. |
| `src/components/RestockSheet.tsx` | Panel to add a delivery (in sacks: kiish 50 kg, ½ kiish 25 kg), fix the count, and open Edit. |
| `src/components/ProductForm.tsx` | The New product form, and the same form to edit or delete a product. |
| `src/components/NameSheet.tsx` | Makes a product's name by tapping: what is it → which company → what size. |
| `src/lib/productNames.ts` | The companies and sizes to tap, and how a name is written ("Dasani water 500ml", "Biyo Dasani 500ml"). Add a company here. |
| `src/stock/stockActions.ts` | Every write that changes stock: deliveries, count fixes, sales, new products. |
| `src/lib/categories.ts` | The ready-made product categories (Food, Grains & flour, Carpets & fabric ...). Shops can add their own. |
| `src/lib/countries.ts` | The countries: each one's money and usual ways to pay (Uganda: UGX, MTN, Airtel; Somaliland: $, Sh.SL, Zaad, eDahab, banks). |
| `src/lib/shopMoney.ts` | The shop's money settings read once by App.tsx: other money taken and today's rates. |
| `src/settings/MoneySettings.tsx` | More → Money and payments: country, main money, other money and rates, ways to pay. |
| `src/components/MoneySign.tsx` | Money signs: a green $ for the dollar and small flags for the shillings. |
| `src/components/PicturePicker.tsx` | Choose a product's picture: an emoji, or a photo taken with the camera. |
| `src/components/CategoryPicker.tsx` | Choose a product's category, or add your own. |
| `src/components/ProductCard.tsx` | One product tile in the grid. |
| `src/components/CartSheet.tsx` | The cart panel that slides up from the bottom. |
| `src/components/BottomNav.tsx` | The dark tab bar (Sell, Credit, Stock, Report, More). |
| `src/cart/useCart.ts` | Cart logic: add, remove, clear, total. |
| `src/lib/money.ts` | Money: amounts are saved in the smallest unit (cents for the dollar), shown as `UGX 5,500` or `$6.50`, and changed between currencies at today's rate. |
| `src/receipts/receiptSettings.ts` | Receipts are optional: off until the owner switches them on in More → Receipts. Printer yes/no, paper 58/80 mm, shop phone, words at the bottom. |
| `src/receipts/receipt.ts` | One sale as a receipt: read from the database, written as rows (paper and screen) and as a WhatsApp message. Also a restaurant's bill: an order not paid yet. |
| `src/receipts/ReceiptSheet.tsx` | After a sale (or from Report → 🧾): print the receipt or send it on WhatsApp. The print page works with any printer, a USB receipt printer on a computer too, or PDF. |
| `src/receipts/escpos.ts`, `bluetoothPrinter.ts` | Small Bluetooth receipt printers (Chrome on Android or a computer): the receipt as printer bytes, sent over Bluetooth. |
| `src/lib/useScannerKeys.ts` | A USB barcode scanner on a computer: scanning anywhere on the Sell screen puts the product in the cart. |
| `src/styles.css` | All the colours, spacing and layout. |
| `src/costs/costTypes.ts` | Restaurant cost types: the ready-made ones (Market / food, Gas / charcoal, Staff pay, Rent, Water / power, Other) and the owner's own, saved on the shop. Monthly ones are spread 1/30 a day. |
| `src/costs/useCosts.ts` | A restaurant's profit after costs for a period: sales − food cost from the menu − costs written down − the share of monthly costs. |
| `src/costs/CostSheets.tsx` | Add a cost (type, how much × price each, paid to, day, paid from or owed, note, receipt photo) and New type of cost. |
| `src/costs/CostsScreen.tsx` | Report → See all costs: totals, where the money went, the food check, every cost, one cost with Change / Remove. |
| `src/costs/CostSettings.tsx` | More → Cost types and More → Monthly costs (Pay now). |
| `src/screens/MoreScreen.tsx` | The More tab: shop name, currency, staff and PINs, clear demo data. Settings are owner-only. |
| `src/components/SwitchUserSheet.tsx` | Pick who is using the phone and type their PIN. |
| `src/session/SessionContext.tsx` | Remembers who is using the app right now (owner or cashier). |
| `src/settings/settingsActions.ts` | Every write from the More tab: save shop, add/remove staff, set PIN, clear demo data. |
| `src/lib/pin.ts` | Turns a PIN into a scrambled code (hash) so the real PIN is never saved. |
| `src/components/BarcodeScanner.tsx` | The camera panel that reads a barcode (uses the ZXing library, works offline). Has a box to type the numbers if the camera can't read it. |
| `src/lib/meat.ts` | Meat shops: the ready list (cuts, chicken, fish, milk) and how the app knows a shop sells meat (its categories). Add a cut here, with its picture in `shopPhotos.ts`. |
| `src/meat/ReadyRows.tsx` | In a meat shop's Meat tab and New product: the meat and milk it doesn't sell yet, waiting for a price. |
| `src/meat/noStock.ts` | Which products of a meat shop have stock (chicken, fish, milk) and which don't: those are there or marked **finished** (`products.sold_out_on` = `finished`) until someone brings them back. |
| `src/meat/MeatScreen.tsx` | The **Meat** tab (in place of Stock): prices, new products, the switches for one meat or a whole animal, and the stock of chicken, fish and milk. |
| `src/meat/useMeatProfit.ts`, `src/meat/MeatReport.tsx` | A meat shop's profit: selling − buying price of chicken, fish and milk, and for the rest sales − what the animals and other costs were. Days before the first animal was written keep their old profit (from buying prices). |
| `src/meat/StartList.tsx` | An empty shop's Sell screen: "What do you sell?", and a meat shop's ready list, where the owner only types prices. |
| `src/i18n/i18n.ts` | Languages (English / Somali). `t('Sales today')` shows the text in the phone's language; the choice is saved on each phone. |
| `src/i18n/so.ts` | The Somali words, one line per English sentence. Fix a Somali word here. |
| `src/i18n/LanguagePicker.tsx` | The English / Soomaali buttons on the More tab and the Welcome screen. |
| `supabase/migrations/…sql` | The cloud database tables and security rules, for later. |
| `wrangler.jsonc` | Cloudflare settings: upload `dist`, open the app for any address, preview links for PRs. |
| `vite.config.ts` | Build tool settings, including the offline service worker. |

## How stock is counted

The app never stores "we have 12 bread". Instead, every change is a new row in
`stock_moves`: `+24` when a delivery arrives, `-2` when two are sold, `-1` after
counting the shelf. Stock on hand is the sum of those rows. Rows are never edited,
so two phones selling offline at the same time can never overwrite each other.

## How credit works

Like stock, a client's balance is never stored as one number. Every change is a
row in `credit_entries`, and the balance is the sum of their rows:

- `+4,500` when a client pays less than the total: **you demand** it from them.
- `-2,000` when they pay you back, or pay extra and leave it with you.
- Below zero means **the client demands** that money from you. It is taken off
  their next purchase automatically. That is saved as its own `+` entry marked
  `paid_by = 'usedcredit'`: it is not new credit, so the Report's "Sold on
  credit", the receipt's "Still to pay" and the client's "Owes" leave it out.
- The shop can **give that money back**: on the client's page, **Give money back**
  saves a `+` entry with no sale. The Report counts it as money that left the drawer.
- The owner can fix a client's name or phone with **✏️ Edit** on the client's page.
- **Old debts from a paper book** (owner only): Credit → **Write in old debts** copies the book one client
  after another; one client's old debt is added or fixed on their own page. Saved as an entry with
  `paid_by = 'olddebt'` and no sale: it is owed, but it is not a sale, profit or money in. A fix saves the
  difference as one more entry. Code: `src/components/OldDebtsSheet.tsx`, `OldDebtBox.tsx`. No SQL needed.
- Walk-in buyers have no book: they pay in full and get their change.

## How the report works

Every number on the Report tab is worked out from the sales saved on the phone,
so it works offline. Profit = (selling price − buying price) × quantity, using the
buying price saved with each sale. Products with no buying price are left out of
profit (the Report says how many).

## Cancelling a sale and taking items back

Shops only. Sales are never changed or deleted. Cancelling adds a second sale
with minus amounts (`returns_sale_id` says which sale it takes back), its items
with minus quantities, the stock put back, and a line in the credit book if the
client owed for it. Reports add everything up, so they come out right.

- It counts on the day it is cancelled, so a day already closed does not change.
- Only the owner can do it; the database refuses anyone else. A cashier can ask,
  and the owner sees the question at the top of the Report.
- A client's credit comes off first, and only the rest is money to give back
  (or to keep in the book for next time).
- *Broken or spoiled* items do not go back in stock, and what they cost is lost.
- Two owner phones cancelling the same sale with no internet: only the first counts.

## Meat shop: with and without stock

A meat shop sells in two ways (`src/meat/noStock.ts` says which product is which):

- **Goat, beef, camel (and duck, turkey): no stock.** Parts are cut and weighed as they are sold, so the app only knows what was sold. The scale sheet on Sell and the switches on the **Meat** tab mark a meat (or a whole animal) finished. It can't be sold until someone brings it back, also the next day. Workers can do this too. The app can't tell when such meat goes missing.
- **Chicken, fish and milk: stock, as in every shop.** Deliveries, "Weighed what is left?", low-stock warnings and a buying price. All of it is on the **Meat** tab: **Buy soon** on top, and a tap on a product opens its stock.
- **New goat came:** the owner writes what it cost with **Report → Add a cost** (Goat, Beef, Camel, Transport…). Chicken, fish and milk are not offered there: their buying price counts.
- **Profit** = selling price less buying price of the chicken, fish and milk, plus the sales of the other meat less the costs. An animal is bought in one day and sold over several, so a single day shows the 7 days up to it (a shop with only chicken, fish and milk sees the day itself). The costs count from the day of the first animal written; earlier days keep the profit they had.
- Every sale saves its stock moves, also of goat (never shown).
- Online: no new SQL and no new sync rules.

## Restaurant costs

Only the owner sees and writes costs; waiters and cashiers see no costs, no profit and no Add a cost button.

Costs come in two kinds, added the same way:

- **Daily**: market, charcoal, water, transport ... bought as you go.
- **Monthly**: rent, staff pay, power ... paid once a month.

- **Report → ＋ Add a cost**: Daily or Monthly → what for (a ready-made one, or **＋ Other** to type a name, which is kept for next time) → how much → paid from (cash or mobile money: MTN MoMo, Airtel Money ...) → a note → the day (or, for a monthly cost, the month).
- **Profit after costs** = sales − daily costs − the share of monthly costs. Each day carries its month's monthly costs ÷ the days in that month, so the day you pay rent doesn't look like a loss. Dishes have no cost.
- **Report → See all costs**: a **Daily** tab (today, 7 days, 30 days or a picked day, with how much was cash and how much mobile money) and a **Monthly** tab (one month at a time, with what it is a day).
- Costs paid in cash come off **Cash in hand** and **Should be in the drawer**. Costs paid by mobile money show in **Today's summary** under Mobile money: sales by mobile money, paid by mobile money, and what is left on the phone from today.
- Costs written by an older version keep working: their type is guessed from the note, and what they had (how much × price, who was paid, a receipt photo, *owed*) still shows when one is opened. A cost that was *owed* and is paid later comes out of the drawer on the day it is paid.
- Online: nothing new to run if `supabase/migrations/20270108000000_restaurant_costs.sql` and the `powersync/sync-config.yaml` with `shops.cost_types` are already in (owners get `shops.cost_types`; workers never do, and of the costs they only get the amount and time of those paid in cash, for Cash in hand).

## Live site and previews

- Live: every merge to `main` is deployed by Cloudflare Workers Builds.
- Previews: every pull request gets its own copy. Find the **Preview URL** in the
  Cloudflare comment on the PR, or under dukaan-apps → **Deployments** in Cloudflare.
  Preview builds use the **Previews Base** build settings: build command
  `npm run build`, preview command `npx wrangler preview` (this needs the
  `previews` block in `wrangler.jsonc`).

## Setting up the cloud (later)

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste each file in `supabase/migrations/` (oldest first), and run it.
3. Create a free instance at [powersync.com](https://www.powersync.com) and connect it to
   your Supabase project (follow their Supabase guide).
4. We will then add a connector so the local database syncs. Before that, we remove
   the demo products so they do not get uploaded.

## Staff and settings

- The first person is the **Owner**. The owner can add **cashiers** in More, each with a 4–6 digit PIN.
- A cashier can sell, restock and use the credit book, but cannot see profit, buying prices or settings.
- **Switch user** on the More tab changes who is using the phone. A PIN is asked if that person has one.
- PINs are saved as a hash (a scrambled code), never as the real digits.
- **Clear demo data** deletes the fake sales, clients and stock. Tick the box to also delete the demo products. It cannot be undone.

## Barcode scanning

- Tap 📷 next to the Sell search, point the back camera at a barcode, and that product goes straight into the cart.
- If no product has that barcode, the app says so. Add it in Stock → New product, where 📷 next to Barcode fills the box for you.
- The phone asks for camera permission the first time. The camera only works on `https://` sites or `localhost`.

## Look and colours

- The app uses the **Fresh green** look and the **Plus Jakarta Sans** font. The font is saved inside the app, so it works offline.
- All colours live at the top of `src/styles.css` as variables. The app is always light, even when the phone is in dark mode.
- Each colour has one job: near-black for names and totals, grey for small labels, green for profit, money in and "You demand", amber for money sold on credit, red for low stock, "Client demands" and going down. MTN MoMo is yellow and Airtel is red only in payment charts.

## Online backup and sync (Supabase + PowerSync)

The app always works offline first. Logging in (More → Online backup) links the phone to an online shop:

- **Supabase** keeps the real database online and handles logins.
- **PowerSync** copies changes between Supabase and the SQLite database on each phone.

| File | What it does |
|---|---|
| `src/sync/supabase.ts` | Reads the 3 public settings (`VITE_...`) and makes the Supabase client. |
| `src/sync/connector.ts` | Sends changes made on the phone up to Supabase, and gives PowerSync the login token. |
| `src/sync/account.ts` | Log in, create account, log out, and link the phone to the online shop. |
| `src/components/OnlineSync.tsx` | The "Online backup" card on the More tab. |
| `supabase/migrations/20261221000000_online_sync.sql` | Lets the owner delete rows (for Clear demo data) and makes the `powersync` publication. |
| `supabase/all-migrations.sql` | Every migration in one file, to paste into a new Supabase project once. |
| `powersync/sync-config.yaml` | Which rows PowerSync sends to each phone: everything of the logged-in person's shop. |
| `.env.example` | The 3 settings the app needs. Copy to `.env.local` on your computer. |
| `.env.production` | The shop's real 3 public settings, used by every Cloudflare build (preview and live). |

The first phone that logs in sends everything on it up and becomes the online shop. Another phone that logs in with the same account gets the online shop's data, and its own data is replaced.

The 3 settings are public values. Never put the Supabase secret / `service_role` key or the database password in the app, in `.env` files that get committed, or in chat.

The real settings live in `.env.production`, so every build gets them. (Cloudflare's own Build variables did not reach PR preview builds, so we keep them in the code instead.) If the More tab says "Online backup is not set up", it lists which setting is missing: check that file.

## Workers on their own phones

On an online shop, a worker can log in on their own phone:

1. The owner adds them under **More → Staff** with their email.
2. On their phone, the worker opens the app, goes to **More → Online backup** and makes an account with that same email.
3. They join the shop as a cashier. Their phone never receives buying prices or PINs, and "Switch user" is hidden there.
4. Removing them from Staff takes their access away.

| File | What it does |
|---|---|
| `supabase/migrations/20261222000000_staff_logins.sql` | `join_shop_by_invite()` (a worker joins by email), removes access when a worker is removed, fills in the buying price for workers' sales, hides buying prices and PINs from workers in Supabase. |
| `powersync/sync-config.yaml` | Two streams: `owner_shop` (everything) and `cashier_shop` (no buying prices or PINs). |
| `src/sync/account.ts` | After login: join by invite, or find/make the shop, and remember the role. |
| `src/session/SessionContext.tsx` | On a worker's phone, the person is always that worker, as a cashier. |

## Who made each sale

Every sale, credit payment and stock change remembers who made it (`staff_id`): the worker logged in on their own phone, or whoever is picked under **Switch user**. The owner sees **Report → Sales by staff**, and each recent sale shows what was sold (like "2× Bread, 1× Soda +1 more") and says "by Amina". Sales from before this change show as "Unknown".

On a worker's own phone, Supabase sets `staff_id` to that worker, whatever the phone sends (`supabase/migrations/20261223000000_staff_on_sales.sql`).

## Today's summary

**Report → 📄 Today's summary** opens one page for the end of the day: total sales (and profit for the owner), money in by cash / Airtel / MoMo, sold on credit, the cash that should be in the drawer, sales by staff (owner only), and every item sold. **Share on WhatsApp** opens WhatsApp with the summary as a text message, and you pick who gets it. **Print / PDF** prints only the summary page. The code is in `src/components/DaySummarySheet.tsx`.

## Shop approval and monthly payment

- A new shop opens the app, makes an account (shop name, WhatsApp phone, email, password) and then **waits for approval**. Nothing goes online until then.
- The MarketPro admin approves it on the admin page (**More → MarketPro shops**, or the app address ending in `#admin`). Approving starts a **free month**.
- In the last 5 days a reminder sits on top of the Sell screen. When the month ends the whole app locks and shows how to pay. The data stays safe.
- When a shop pays, tap **Paid · +1 month** on the admin page. Workers follow their shop's status.
- Run `supabase/migrations/20261224000000_shop_approval.sql` once in the Supabase SQL editor, then make yourself the admin (the SQL is at the top of that file). Shops that already exist get one free month from that day.
- The payment number and WhatsApp number are in `src/access/renewInfo.ts`. The app shows no price.
- The online database also refuses changes from shops that are waiting, or locked for more than 7 days, so the lock can't be skipped by changing the app.

## Selling by weight (kg)

- In **New product**, pick **Sold by: Weight (kg)** for things like maize, rice or beans. The price is the price of **1 kg**, and starting stock and the low-stock warning are in kg. Old products stay "Piece" and work as before.
- On **Sell**, tapping a kg product opens **How much?**: quick buttons (¼, ½, ¾, 1, 1½, 2, 5, 10 kg), a box to type the weight, or a box to type the money the buyer gives (UGX 1,000 at 3,000/kg = 0.333 kg). In the cart, − and + change by ¼ kg and tapping the weight lets you type it again.
- Each line's money is rounded to whole money units (½ kg at 4,850/kg = 2,425).
- **Stock** shows kg ("24.5 kg"). A delivery adds kg (a 50 kg sack) and **Weighed what is left?** fixes the number.
- Receipts, the credit history, WhatsApp messages, Today's summary and the Report write "0.5 kg Maize" or "½ kg".
- Code: `src/lib/units.ts` (kg helpers), `src/components/WeighSheet.tsx` (How much?).
- **Online shops:** run `supabase/migrations/20261227000000_sell_by_weight.sql` once in the Supabase SQL editor, and paste the new `powersync/sync-config.yaml` into PowerSync (Sync Streams → Validate → Deploy). Phones should update the app before selling by weight: an old app version shows ½ kg as 0.

## Restaurant mode

One app and one database for shops and restaurants. Each business has a **business type** (`shops.business_type`: `shop` or `restaurant`), picked on the signup screen and changeable in **More → Shop name and money**.

It works the way a Somali restaurant works: the client orders, the waiter takes the order and collects the money right away. There are no tables and no kitchen screen.

- A restaurant's tabs are **Sell, Credit, Menu, Report, More** (Menu takes the place of Stock).
- **Sell** is the shop's Sell screen. The waiter taps the food the client wants. Rice, pasta and meat are sold **by the plate**: tapping one asks how much (¼, ½, ¾, 1, 1½, 2… plates) and the price works itself out. Chapati, tea and sambuus are counted one by one with + and −. The client can mix anything on one bill (½ rice, ½ pasta, ¼ goat meat, 2 chapati).
- **Payment** is the shop's checkout: a walk-in pays cash, MoMo or Airtel and gets change; a client can pay now, pay part, or leave it in the credit book. The sale is saved under the waiter's name. Food is not taken out of stock.
- **Menu:** each dish has a price (of a full plate, or of one piece), a rough cost (owner only), and is sold **by plate** or **one by one**. One switch marks a dish **sold out today**; it is greyed out on Sell and comes back the next day.
- **Report:** a restaurant also sees **Profit after costs** (owner only, see Restaurant costs above) and **Money each waiter took**.
- **By the plate** is saved as unit `kg`, so no database change was needed; in a restaurant every screen says "plate" / "saxan" instead of "kg" (`setPlateMode` in `src/lib/units.ts`).
- **Demo data:** More → **Restaurant demo** → **Fill with demo data** adds a menu sold by the plate, two waiters (nobody can log in as them), regular clients, two weeks of bills (some on credit), daily costs and this month's rent, staff pay and power. It works on a real online restaurant too: the phone remembers every row it added, and **Remove demo data** deletes exactly those rows. Code: `src/restaurant/demoRestaurant.ts`.
- Code: `src/restaurant/`. Dishes are rows in `products`; paid bills are rows in `sales`.
- **Online shops:** run `supabase/migrations/20261228000000_restaurant_mode.sql` once in the Supabase SQL editor, and paste `powersync/sync-config.yaml` into PowerSync (Sync Streams → Validate → Deploy). Already done if Restaurant mode was set up before; the tables and orders tables it made are no longer used.

## Automatic tests

Every pull request runs three sets of tests in GitHub Actions (`.github/workflows/tests.yml`).
A red ✗ on the PR means something broke: open **Details** to see which test and why.
Don't merge a PR with a red ✗.

| Command | What it checks | Where the tests are |
| --- | --- | --- |
| `npm test` | Money, weight and sale maths, error reports | `src/**/*.test.ts` |
| `npm run test:db` | The online database on a real Postgres: every security rule (other shops, workers, locked shops, admin), pay-later orders, error reports, and that the phone, PowerSync and Supabase have the same tables and columns | `supabase/tests/` |
| `npm run test:e2e` | A real browser on a phone-sized screen taps through the app: sell (cash, MoMo, by weight), credit, stock and barcode, pay-later orders, cashier PIN, offline, Somali, error reports | `e2e/` |

- `npm run test:db` needs Postgres. On a computer with Docker:
  `docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:17`
  (or set `DATABASE_URL`). It makes its own `dukaan_test` database each run.
- `npm run test:e2e` needs Playwright's browser once: `npx playwright install chromium`.
- **When you add a feature, add a test for it** in the same PR. When a migration adds a table, the
  database tests already check it has Row Level Security and that the phone's columns exist online.

## Error reports from phones

When something goes wrong on a phone in a shop, the phone sends a short report to our own Supabase
(free, no other service). The admin sees them on the admin page → **🐞 Problems from phones**:
what went wrong, how many times, in which shops, the app version, and the code line.

- Sent: a screen that crashed, the app failing to start, a change Supabase refused, a sale or order
  that could not be saved, and any other error nobody caught. Nothing personal is sent.
- Offline phones keep up to 30 reports and send them when they get internet. The same error is sent
  once with a count.
- Code: `src/lib/errorReports.ts`; admin list: `src/screens/AdminScreen.tsx`.
- **Online shops:** run `supabase/migrations/20270106000000_error_reports.sql` once in the Supabase
  SQL editor. Until then, phones keep their reports and send them after it is run.

## Cash and mobile money on one bill

Checkout → **Cash and mobile money together**: type what came by phone, and the rest is taken in cash.

- Saved on the sale: `paid_by` is `cash`, and `mobile_by` / `mobile_amount` hold the phone part (in the
  shop's money). Every sum of money by method goes through `moneyInSql` in `src/sales/saleMoney.ts`.
- The cash part can be in other money (Zaad in dollars, cash in Sh.SL). Change is given in cash only.
- A sale taken back gives each part back the way it came (cash first when only some items come back), or
  all in cash: `splitBack` in `src/sales/returnMoney.ts`.
- **Online shops:** run `supabase/migrations/20270112000000_cash_and_mobile_together.sql` once in the
  Supabase SQL editor before the new version goes live. PowerSync needs no change.

## Joining a client who was added twice

Credit → the client → Edit → **Join with another client** (owner only): sales, credit and payments of the other
one move to this client. The other row stays, hidden, with `customers.joined_to` set, so a phone that had no
internet can still send what it made for it: the online database moves it over.

- **Online shops:** run `supabase/migrations/20270113000000_join_clients.sql` once in the Supabase SQL editor.
  PowerSync needs no change. Until it is run, the joined client comes back in the list with nothing on it.

## Barcode names shared between shops

When one shop saves a product with a barcode, other shops that scan the same barcode get its **name**
filled in on the New product form (the picture then follows from the name). They can change it.

- Shared: only the barcode and the name. Never the shop, its prices, stock, sales or photos.
- Two shops use different names: the name most shops use wins, then the oldest one. When shops rename or
  delete the product, the shared name follows.
- Not shared: barcodes with a wrong check digit, a shop's own labels and scale labels (numbers starting
  with 2), and names that are only numbers or hold a phone number, a link or an email.
- **Offline:** each phone keeps a copy of the list and downloads only what changed (when the app opens,
  when internet comes back, every 6 hours, and when a scanned barcode is not in its copy). A new name
  reaches other shops after about 30 seconds.
- **Admin page → 🏷️ Barcode names**: correct a wrong name, or hide a rude one from every shop.
- Code: `src/lib/barcodeNames.ts`, `src/components/ProductForm.tsx`.
- **Online shops:** run `supabase/migrations/20270109000000_shared_barcode_names.sql` once in the
  Supabase SQL editor. PowerSync needs no change. Until it is run, the app works as before, with no
  names filled in. It also adds the barcodes shops saved before.
