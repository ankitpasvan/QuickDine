🍽️ QuickDine — Multi-Restaurant Table Booking Platform

<p align="center">
<img src="docs/images/quickdine-banner.png" alt="QuickDine Project Banner" width="100%" />
</p>

<p align="center">
**Discover. Reserve. Dine.**
<br />
A Full-Stack MERN Platform for Seamless Multi-Restaurant Table Reservations.
</p>

<p align="center">
<img src="https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react&logoColor=black" />
<img src="https://img.shields.io/badge/Node.js-Backend-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" />
<img src="https://img.shields.io/badge/Express.js-API-000000?style=for-the-badge&logo=express&logoColor=white" />
<img src="https://img.shields.io/badge/MongoDB-Database-47A248?style=for-the-badge&logo=mongodb&logoColor=white" />
<img src="https://img.shields.io/badge/Redis-Cache-DC382D?style=for-the-badge&logo=redis&logoColor=white" />
</p>

<p align="center">
<img src="https://img.shields.io/badge/Project-Full%20Stack-blue?style=flat-square" />
<img src="https://img.shields.io/badge/Authentication-JWT-orange?style=flat-square" />
<img src="https://img.shields.io/badge/Payments-Razorpay-2B5CAA?style=flat-square" />
<img src="https://img.shields.io/badge/Deployment-Ready-success?style=flat-square" />
</p>

📖 About The Project

QuickDine is a full-stack multi-restaurant table reservation platform built using the MERN stack.

The platform provides a centralized experience where customers can discover restaurants, explore menus, check table availability, and reserve tables online.

Restaurant owners can manage their restaurants, tables, and reservations, while administrators maintain platform quality through restaurant approvals and centralized management.

The project is developed from scratch as an independent implementation, inspired by the general workflow of modern restaurant reservation platforms.

🎯 Project Goals
Simplify restaurant discovery and table reservations.
Provide restaurant owners with an easy management dashboard.
Prevent duplicate table reservations.
Implement secure role-based authentication.
Support online payments and automated refunds.
Build a scalable backend with caching and modular APIs.
✨ Key Features
👤 Customer Features
Browse approved restaurants.
Search and filter by cuisine, location, and price.
View restaurant details, menus, and available tables.
Book tables with date, time slot, and guest count.
Add special requests to reservations.
View and cancel personal bookings.
Submit restaurant reviews and ratings.
Join restaurant waitlists.
Receive in-app notifications.
Make payments through Razorpay.
🏪 Restaurant Owner Features
Register and submit restaurants for approval.
Manage owned restaurant information.
Add and manage tables.
Categorize tables as Indoor, Outdoor, or VIP.
View incoming customer reservations.
Confirm or decline booking requests.
Manage restaurant menu items.
Upload restaurant images.
Monitor restaurant booking activity.
🛡️ Admin Features
Admin dashboard with platform statistics.
Approve or reject restaurant registrations.
View registered users.
View all restaurants and reservations.
Monitor pending restaurant approvals.
Manage platform users and administrators.
🚀 Advanced Features — Phase 2
Feature	Description
JWT Authentication	Secure login with role-based access
Session Management	Automatic logout based on token expiry
Razorpay Payments	Test Mode-ready online payment integration
Refund Management	Full refund initiation on confirmed booking cancellation
Redis Caching	Restaurant list, details, and table data caching
Cache Invalidation	Automatic invalidation after relevant updates
Reviews & Ratings	1–5 star ratings with average recalculation
Menu Management	Restaurant-specific menu CRUD
Waitlist	Automatic promotion of earliest waiting entry
Notifications	Booking, payment, review, and waitlist notifications
Email Notifications	Best-effort email delivery when SMTP is configured
Image Uploads	Multer with Cloudinary and local storage fallback
🖼️ Application Preview
Add your actual application screenshots in docs/images/ and update the paths below.
Home Page

<p align="center">
<img src="docs/images/home.png" alt="QuickDine Home Page" width="90%" />
</p>

Restaurant Listing

<p align="center">
<img src="docs/images/restaurants.png" alt="Restaurant Listing" width="90%" />
</p>

Restaurant Details & Table Booking

<p align="center">
<img src="docs/images/restaurant-details.png" alt="Restaurant Details" width="90%" />
</p>

Customer Dashboard

<p align="center">
<img src="docs/images/customer-dashboard.png" alt="Customer Dashboard" width="90%" />
</p>

Owner Dashboard

<p align="center">
<img src="docs/images/owner-dashboard.png" alt="Restaurant Owner Dashboard" width="90%" />
</p>

Admin Dashboard

<p align="center">
<img src="docs/images/admin-dashboard.png" alt="Admin Dashboard" width="90%" />
</p>

🧰 Technology Stack
Frontend
React.js
Vite
React Router DOM
Axios
CSS
Backend
Node.js
Express.js
MongoDB
Mongoose
JSON Web Tokens (JWT)
Multer
Nodemailer
Database & Infrastructure
MongoDB — Primary Database
Redis — Optional Caching Layer
Docker & Docker Compose — Optional Containerization
Cloudinary — Optional Cloud Image Storage
Payment Integration
Razorpay — Online Payments and Refunds
🏗️ System Architecture
mermaid
flowchart TD
    A[Customer / Owner / Admin] --> B[React Frontend]
    B --> C[Axios API Client]
    C --> D[Express REST API]
    D --> E[JWT Authentication]
    E --> F[Controllers]
    F --> G[(MongoDB)]
    F --> H[(Redis Cache)]
    F --> I[Razorpay]
    F --> J[Cloudinary]
    F --> K[Email Notifications]

Backend Architecture

The backend follows a modular architecture with separate responsibilities:

Routes: API endpoints and middleware.
Controllers: Business logic and request handling.
Models: MongoDB schemas and relationships.
Middleware: Authentication, authorization, and file uploads.
Utils: Image processing, notifications, and email helpers.
Config: Database, Redis, and Cloudinary configuration.
🔐 Authentication & Authorization

QuickDine implements JWT-based authentication with three distinct user roles.

Role	Access
Customer	Browse, book, review, and manage personal reservations
Owner	Manage owned restaurants, tables, menus, and bookings
Admin	Manage users, restaurants, approvals, and platform data
JWT token expiry is configurable through JWT_EXPIRES_IN.
Default token lifetime: 2 hours.
Session endpoint: GET /api/auth/session.
Protected routes enforce authentication and role-based authorization.
📅 Booking System & Double-Booking Prevention

One of the most important parts of QuickDine is its reservation logic.

The backend validates:

Whether the requested restaurant table exists.
Whether the requested guest count is within table capacity.
Whether the same table is already reserved for the requested date and time slot.
Whether the booking request is valid for the authenticated customer.

Reservation rule:

The same table cannot be booked twice for the same date and time slot.

Availability validation uses live MongoDB data rather than Redis-cached availability information.

This helps prevent stale cache data from affecting booking decisions.

💳 Razorpay Payment Integration

QuickDine supports Razorpay payment integration.

Payment integration is designed for Razorpay Test Mode.
A booking is confirmed only after Razorpay reports a captured payment.
Cancellation of a confirmed booking initiates a full refund.
Real Razorpay API credentials are required before payments can be tested.

See RAZORPAY_SETUP.md for configuration instructions.

⚡ Redis Caching Strategy

Redis is an optional caching layer.

Cached endpoints:

GET /api/restaurants
GET /api/restaurants/:id
GET /api/restaurants/:id/tables

Cache configuration:

Cache strategy: Cache-aside.
Default TTL: 60 seconds.
Automatic invalidation after relevant restaurant and table updates.
Fail-open behavior when Redis is unavailable.

The core booking availability check always queries MongoDB directly.

🖼️ Image Upload System

QuickDine supports restaurant image uploads using Multer.

Upload workflow:

Receive image through multipart form-data.
Validate image MIME type.
Apply configurable upload size limits.
Attempt Cloudinary upload if configured.
Fall back to local storage if Cloudinary is unavailable.

Cloudinary requires:

CLOUDINARY_CLOUD_NAME
CLOUDINARY_API_KEY
CLOUDINARY_API_SECRET

These credentials are not included in the repository.

📁 Project Structure
text
QuickDine/
│
├── backend/
│   ├── config/
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── tests/
│   ├── utils/
│   ├── server.js
│   ├── seed.js
│   ├── package.json
│   └── .env.example
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   ├── package.json
│   └── vite.config.js
│
├── docs/
│   └── images/
│
├── docker-compose.yml
├── DEPLOYMENT.md
├── GITHUB_SETUP.md
└── README.md

⚙️ Installation & Local Setup
Prerequisites

Make sure the following are installed:

Node.js v22.15.0 or compatible.
MongoDB Server 8.0 or compatible.
Git.
npm.
1. Clone the Repository
bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd QuickDine

2. Backend Setup
bash
cd backend
npm install


Create the environment file:

bash
copy .env.example .env


Configure the MongoDB connection and JWT secret in .env.

Example:

env
PORT=5000
MONGO_URI=mongodb://localhost:27017/quickdine
JWT_SECRET=your_long_random_secret
JWT_EXPIRES_IN=2h


Start the database seed:

bash
npm run seed


Start the backend:

bash
npm run dev


Backend URL:

text
http://localhost:5000


Health Check:

text
http://localhost:5000/api/health

3. Frontend Setup

Open a new terminal:

bash
cd frontend
npm install


Create the frontend environment file:

bash
copy .env.example .env


Start the development server:

bash
npm run dev


Frontend URL:

text
http://localhost:5173

👨‍💻 Demo Accounts

The following accounts are created by the backend seed script.

Role	Email	Password
Customer	demo@quickdine.in	Demo@1234
Owner	owner@quickdine.in	Owner@1234

Admin Account: No default admin account is seeded.

To create the first admin, configure ADMIN_EMAIL and ADMIN_PASSWORD in the backend environment file and rerun the seed script.

Important: These are development demo credentials. Change passwords and secure all secrets before production deployment.
🐳 Docker Setup (Optional)

QuickDine also supports an optional Docker Compose environment.

The compose configuration includes:

Backend
Frontend
MongoDB
Redis

Start the application:

bash
docker compose up --build


Stop the application:

bash
docker compose down


Remove persistent database and Redis volumes:

bash
docker compose down -v

🧪 Testing & Verification

Backend integration tests use Jest and Supertest.

Run:

bash
cd backend
npm test

Verification Summary
Component	Status
Frontend production build	Verified
Backend syntax checks	Verified
Backend dependency installation	Verified
Redis fail-open behavior	Verified
Multer validation	Verified
Local image upload fallback	Verified
Docker Compose configuration	YAML validated
Live MongoDB integration	Pending laptop verification
Razorpay live Test Mode flow	Pending credential configuration
Cloudinary upload	Pending real credentials
Full Phase 2 end-to-end testing	Pending laptop verification

Note: Verification reflects the development environment checks recorded on December 9, 2026. A successful build or syntax check does not imply complete production or end-to-end verification.

🚀 Deployment

The project includes a deployment guide covering:

Frontend deployment using Vercel.
Backend deployment using Render.
MongoDB Atlas configuration.
Production environment variables.
API URL configuration.

See DEPLOYMENT.md.

🔮 Future Improvements

Potential improvements for future releases:

Real-time table availability updates.
Email verification and password recovery.
Advanced restaurant recommendation system.
Google Maps integration.
Booking analytics for restaurant owners.
Improved mobile responsiveness.
Automated CI/CD pipeline.
Production monitoring and logging.
More comprehensive end-to-end testing.
📚 Inspiration & Acknowledgements

This project was independently implemented from scratch.

The general product workflow was inspired by:

GreatStack — Build & Deploy Full Stack Multi Restaurant Booking Platform | MERN Stack

Tutorial: https://youtu.be/Olj2fkG6Nf0
Reference platform: https://quickdineout.com

No paid source code was purchased, fetched, or copied.

👨‍💻 Author

QuickDine — Full Stack Development Project

Designed and developed with the goal of building a complete multi-restaurant reservation platform using modern web technologies.

<p align="center">
<b>Built with ❤️, MERN Stack, and a lot of hard work.</b>
<br />
<i>Discover. Reserve. Enjoy.</i>
</p>

<p align="center">
⭐ If you find this project interesting, consider giving it a star!
</p>
