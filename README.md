# PixelMart — Backend API

The backend service powering PixelMart, a digital product marketplace. It provides authentication, product management, seller management, shopping cart functionality, and payment processing infrastructure.

## 🌐 Live API

**Production API:** https://pixelmart-server-nine.vercel.app/

**Products Endpoint:** https://pixelmart-server-nine.vercel.app/api/v1/products

## ✨ Features

- RESTful API architecture.
- Email and password authentication.
- Google OAuth integration.
- Better Auth session management.
- Role-based access control (Buyer, Seller, Admin).
- Product management and approval workflow.
- Category management.
- Seller application and approval system.
- Shopping cart management.
- Payment integration architecture.
- Stripe test-mode support.
- SSLCommerz payment integration.
- Payment verification and webhook handling.
- Order creation and payment history infrastructure.
- Centralized error handling.
- Input validation using Zod.
- CORS configuration for production and development.
- Environment-based configuration.
- Production deployment with Vercel.

## 🛠️ Technology Stack

- **Runtime:** Node.js
- **Framework:** Express 5
- **Language:** TypeScript
- **Database:** MongoDB
- **ODM:** Mongoose
- **Authentication:** Better Auth
- **Validation:** Zod
- **Payment Gateway:** Stripe and SSLCommerz
- **Deployment:** Vercel

## 📁 Project Structure

```text
pixelmart-server/
├── src/
│   ├── config/
│   ├── middlewares/
│   ├── modules/
│   │   ├── auth/
│   │   ├── product/
│   │   ├── category/
│   │   ├── seller/
│   │   ├── cart/
│   │   ├── checkout/
│   │   ├── payment/
│   │   ├── order/
│   │   ├── webhook/
│   │   └── download/
│   ├── routes/
│   ├── utils/
│   └── server.ts
├── tests/
├── uploads/
├── .env
├── .vercelignore
├── vercel.json
├── package.json
└── README.md
```

## ⚙️ Installation & Setup

### 1. Clone the repository

```bash
git clone YOUR_SERVER_REPOSITORY_URL
cd pixelmart-server
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the project root.

```env
NODE_ENV=development

PORT=5000

DATABASE_URL=your_mongodb_connection_string

BETTER_AUTH_SECRET=your_auth_secret
BETTER_AUTH_URL=http://localhost:5000

CLIENT_URL=http://localhost:3000
PUBLIC_API_URL=http://localhost:5000

GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=

SSLCOMMERZ_STORE_ID=
SSLCOMMERZ_STORE_PASSWORD=
SSLCOMMERZ_SANDBOX=true

USD_PER_BDT=your_configured_conversion_rate
```

Use the actual environment variable names defined in the project's `src/config/env.ts` if they differ from these examples.

**Important:** Never commit `.env` files or expose secret keys in frontend code or public repositories.

## 🚀 Running the Server

### Development

```bash
npm run dev
```

The local API runs at:

```text
http://localhost:5000
```

### Type checking

```bash
npm run type-check
```

### Production build

```bash
npm run build
```

### Tests

```bash
npm test
```

## 🔗 API Endpoints

Base URL:

```text
/api/v1
```

| Module | Endpoint | Description |
|---|---|---|
| Products | `/products` | Browse approved products |
| Categories | `/categories` | Browse active categories |
| Sellers | `/sellers` | Seller application and management |
| Cart | `/cart` | Shopping cart operations |
| Checkout | `/checkout/session` | Initiate checkout |
| Orders | `/orders` | Order management |
| Payments | `/payments` | Payment history |
| Authentication | `/api/auth` | Better Auth endpoints |

Protected endpoints require appropriate authentication and role permissions.

## 💳 Payment Integration

PixelMart supports two payment gateway integrations:

### Stripe

- Test-mode integration.
- Checkout session creation.
- Webhook signature verification.
- Payment status verification.

### SSLCommerz

- Sandbox and live configuration support.
- Payment initialization.
- IPN handling.
- Transaction validation.

**Payment activation:** Payment providers remain disabled until valid credentials are configured. Real payment transactions must be tested with the respective provider credentials before production use.

## 🔒 Security

- Role-based authorization.
- Input validation using Zod.
- CORS origin allow-list.
- Secure authentication cookies in HTTPS production.
- Webhook signature and transaction validation.
- Centralized error handling.
- Environment-based secret management.

## 🚀 Deployment

The backend is deployed using Vercel.

Production API:

https://pixelmart-server-nine.vercel.app/

Vercel configuration is maintained in:

```text
vercel.json
```

Configure all required production environment variables in the Vercel dashboard before deployment.

## 👨‍💻 Author

**Md Adnan Hossen**

- GitHub: https://github.com/mdadnanhossen
- LinkedIn: https://www.linkedin.com/in/adnan35/

---

<p align="center">
  Built with ❤️ for the digital creator community.
</p>