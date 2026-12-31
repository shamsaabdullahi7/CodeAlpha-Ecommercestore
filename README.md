# CodeAlpha E-commerce Store

AURELLE is a responsive e-commerce storefront built for CodeAlpha Internship Task 1. Customers can browse beauty products, view product details, manage a shopping cart, create an account, and place orders. The application uses an Express.js API and SQLite database; checkout works without an online payment gateway.

## Features

- Product catalog with categories, search, filtering, sorting, and product detail views
- Shopping cart with quantity updates, item removal, stock validation, and server-side persistence for signed-in customers
- Customer registration, login, profile, saved addresses, wishlist, and order history
- Checkout with delivery details, shipping options, order totals, and no online payment dependency
- Order processing with new orders set to **Pending**, saved customer and item details, and inventory reservation
- Admin dashboard for products, customers, inventory, and order status and delivery tracking management
- Product reviews for customers with eligible orders
- Responsive frontend with HTML, CSS, and vanilla JavaScript
- SQLite storage for products, users, carts, orders, order items, and related store data

## Technologies

- **Frontend:** HTML5, CSS3, vanilla JavaScript
- **Backend:** Node.js and Express.js
- **Database:** SQLite with `better-sqlite3`
- **Authentication:** Express sessions and `bcryptjs` password hashing
- **Configuration:** `dotenv`

## Project structure

```text
CodeAlpha_EcommerceStore/
├── backend/
│   ├── models.js       # SQLite schema and forward migrations
│   ├── seed.js         # Optional sample product catalog seed
│   └── server.js       # Express app, API routes, sessions, and order processing
├── frontend/
│   ├── app.js          # Storefront, cart, account, checkout, and admin interactions
│   ├── index.html      # Storefront and account/admin dialogs
│   └── styles.css      # Responsive application styles
├── .gitignore          # Excludes secrets, local database, dependencies, and uploads
├── package.json
├── package-lock.json
└── README.md
```

The SQLite database and administrator-uploaded product images are local runtime data. They are not included in GitHub so customer information and local data are not published. They remain on your computer.

## Requirements

- Node.js 18 or later
- npm

## Installation

1. Clone or download the repository and open a terminal in its folder.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Create your own `.env` file in the project root with a text editor. If `.env` already exists, keep it and do not replace or delete it. Configure the required settings and any optional settings you need:

   ```bash
   PORT=3000
   SESSION_SECRET=replace-with-your-own-private-random-value-of-at-least-32-characters
   ADMIN_EMAIL=your-admin-email@example.com
   NODE_ENV=development
   # DB_PATH=./backend/store.sqlite
   TAX_RATE=0
   ```

   Replace the sample session secret with your own private random value of at least 32 characters. Set `ADMIN_EMAIL` to the email address you will use for the administrator account. `PORT` defaults to `3000`; `NODE_ENV`, `DB_PATH`, and `TAX_RATE` are optional. Keep `.env` private; Git ignores it.

## Run locally

Start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser. To run without automatic restart, use `npm start` instead.

The server creates the SQLite schema and applies forward migrations when it starts. By default, the database is `backend/store.sqlite`; set `DB_PATH` in `.env` to use another location. Existing database files are not reset or deleted.

For a fresh installation that needs sample catalog products, run this once before starting the app:

```bash
npm run seed
```

The seed adds missing sample products and does not replace existing products. Do not run it if you do not want to add the sample catalog.

To create an administrator account on a fresh database, register using the email configured as `ADMIN_EMAIL`. New accounts using other email addresses are customer accounts.

## Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | Local HTTP port | `3000` |
| `SESSION_SECRET` | Private secret used to sign sessions; required in production and recommended locally | Development fallback |
| `ADMIN_EMAIL` | Email assigned administrator role when registering | No admin email |
| `NODE_ENV` | Runtime mode | Express development behavior |
| `DB_PATH` | Optional SQLite database file path | `backend/store.sqlite` |
| `TAX_RATE` | Optional tax percentage | `0` |

Never commit `.env`, SQLite files, customer data, passwords, or private API credentials.

## npm scripts

| Command | Description |
|---|---|
| `npm start` | Start the Express server |
| `npm run dev` | Start the server with Node watch mode |
| `npm run seed` | Add the optional sample product catalog |

