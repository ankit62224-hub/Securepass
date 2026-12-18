# SecurePass — Zero-Knowledge Password Manager & AI Phishing Shield

SecurePass is a full-stack, zero-knowledge credential vault and browser security suite. All sensitive data—including website passwords, secure notes, identity documents, certificates, and encrypted image attachments—is encrypted and decrypted strictly on the client side before ever leaving the browser. Authentication uses **Argon2id** key derivation paired with the **SRP-6a** (Secure Remote Password) PAKE protocol, while a **TF-IDF + Linear SVM** URL classifier powers real-time phishing protection inside the **Manifest V3** browser extension.

---

## Key Capabilities

- **Zero-Knowledge Client-Side Vault**: Encrypts credentials, notes, documents, and images in-browser with **AES-256-GCM** using fresh 12-byte random IVs (`crypto.getRandomValues`). The server never sees plaintext master passwords, master keys, or vault contents.
- **Adaptive Argon2id Key Derivation**: Benchmarks device performance during registration and password changes to calibrate `memoryCost`, `timeCost`, and `parallelism` parameters, with PBKDF2-HMAC-SHA256 fallback for legacy accounts.
- **Passwordless Wire Authentication (SRP-6a)**: Implements a 2048-bit MODP Group 14 (RFC 5054) challenge-response handshake (`A`, `B`, `M1`, `M2`) so neither the master password nor a static verifier crosses the wire during login.
- **Email-OTP Account Recovery**: Supports zero-knowledge recovery via a 6-digit time-limited email OTP (with optional Gmail SMTP delivery) and a client-side encrypted recovery key blob (`encrypted_key_recovery`), enabling vault re-encryption under a new master password.
- **Real-Time AI Phishing Defense**: Uses a scikit-learn `LinearSVC` classifier with character n-gram (`3–5`) TF-IDF features trained on URL datasets (`Dataset/phishing_site_urls.csv`) to detect phishing URLs, warn users, block autofill, and redirect unsafe navigation.
- **Manifest V3 Browser Extension**: Connects directly to the unlocked SecurePass web session to provide domain-matched autofill, credential capture prompts, popup quick-copy actions, and real-time URL scanning.
- **Admin RBAC & Audit Console**: First registered user receives admin privileges (`is_admin`), with role management, session revocation, account lockout controls, system metrics, and audit log inspection.
- **Vault Health & Password Generator**: Real-time entropy scoring, weak/reused password detection, and a configurable cryptographically random password generator.

---

## Security Architecture

### 1. Zero-Knowledge Trust Boundary

| Data Category | Client (Browser / Extension) | Server / Database |
| :--- | :--- | :--- |
| Master Password & Master Key (`MK`) | Derived in memory; never persisted | Never received or stored |
| Plaintext Vault Entries & Files | Decrypted only while unlocked | Stored strictly as `iv_b64.ciphertext_b64` |
| Authentication Secret | Computes SRP-6a ephemeral `A` and proof `M1` | Stores public `salt`, KDF params, and SRP verifier `v` |
| Recovery Key Material | Encrypts `MK` client-side prior to upload | Stores `encrypted_key_recovery` and hashed recovery token |

### 2. Cryptographic & Protocol Stack

1. **Key Derivation (`frontend/src/utils/argon2.js`, `crypto.js`)**:
   - Generates a 64-byte random salt (`generateSalt()`).
   - Runs `benchmarkArgon2Parameters` to calibrate Argon2id parameters (`timeCost`, `memoryCost`, `parallelism`).
   - Derives a 256-bit `AES-GCM` `CryptoKey` (`MK`).
2. **SRP-6a Authentication (`frontend/src/utils/srp.js`, `backend/app/auth.py`)**:
   - **Registration**: Computes `x = H(salt || MK)` and verifier $v = g^x \bmod N$, sending only `(email, salt, v, kdf_params, encrypted_vault, encrypted_key_recovery, recovery_codes_hash)`.
   - **Challenge (`/api/auth/srp/challenge`)**: Client sends ephemeral $A = g^a \bmod N$; server responds with $B = (k \cdot v + g^b) \bmod N$, `salt`, and `kdf_params`. Non-existent accounts receive deterministic fake challenge values to prevent user enumeration.
   - **Authenticate (`/api/auth/srp/authenticate`)**: Client derives session key `K` and sends proof `M1`; server verifies `M1`, issues a 60-minute HS256 JWT stored as a SHA-256 hash in `sessions`, and returns mutual proof `M2` alongside `encrypted_vault`.
3. **Brute-Force & Rate-Limiting Controls**:
   - Tracks `login_failed` / `login_failed_srp` activity logs per user and returns `HTTP 429` after 5 failed attempts within 1 hour.
   - Locks accounts for 15 minutes (`HTTP 423`) after 10 consecutive failed attempts (`failed_attempts >= 10`).

### 3. AI Phishing Classifier (`backend/train_svm.py`, `backend/plot_learning_curve.py`)

- **Pipeline**: Normalizes URLs (lowercasing and stripping scheme/`www.`), vectorizes character 3–5 n-grams (`TfidfVectorizer(analyzer="char", ngram_range=(3, 5), min_df=2)`), and classifies via `LinearSVC`.
- **5-Fold Stratified CV Evaluation** (`backend/learning_curve_data.json` on 50,000 sampled URLs):
  - Final training accuracy: **99.96%**
  - Final validation accuracy: **96.17%**
- **Runtime Protection**: `/api/scan-url` performs strict hostname matching against `SAFE_DOMAINS_WHITELIST` before scoring unknown domains with `svm_model.pkl` and `vectorizer.pkl`. If `joblib`/ML libraries are unavailable, the API gracefully falls back without crashing.

---

## Project Structure

```text
SecurePass/
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── auth.py               # JWT, SRP-6a handshake, bcrypt helpers, recovery OTP & SMTP
│   │   ├── crud.py               # SQLAlchemy queries for users, sessions, logs, and admin ops
│   │   ├── database.py           # SQLAlchemy engine (PostgreSQL / SQLite fallback)
│   │   ├── main.py               # FastAPI application, CORS, middleware & API routes
│   │   ├── models.py             # ORM models: User, ActivityLog, Session
│   │   └── schemas.py            # Pydantic v2 request/response schemas
│   ├── Dockerfile                # Backend container definition (Python 3.9 slim)
│   ├── requirements.txt          # Python runtime dependencies
│   ├── test_security.py          # Security assurance test suite (7 test cases)
│   ├── test_admin.py             # Admin RBAC and management test suite
│   ├── train_svm.py              # Linear SVM phishing model training script
│   ├── plot_learning_curve.py    # Cross-validation learning curve generator
│   ├── generate_security_charts.py
│   ├── test_svm.py               # Interactive CLI tester for the SVM model
│   ├── svm_model.pkl             # Pre-trained LinearSVC model artifact
│   └── vectorizer.pkl            # Pre-fitted TF-IDF vectorizer artifact
├── frontend/
│   ├── index.html
│   ├── package.json              # React 19, React Router 7, Vite 8, ESLint 10
│   ├── vite.config.js
│   ├── eslint.config.js
│   └── src/
│       ├── App.jsx               # Routes (/register, /login, /vault, /settings, /admin)
│       ├── main.jsx
│       ├── index.css             # Glassmorphism dark theme & layout styles
│       ├── context/
│       │   └── AuthContext.jsx   # Session cookies, inactivity auto-logout, extension bridge
│       ├── pages/
│       │   ├── Register.jsx      # Master password strength meter & Argon2id registration
│       │   ├── Login.jsx         # SRP-6a login, vault unlock, and OTP account recovery
│       │   ├── Dashboard.jsx     # Multi-category vault workspace, health audit & generator
│       │   ├── Settings.jsx      # Password rotation, JSON export, logs & account deletion
│       │   └── Admin.jsx         # Metrics dashboard, user management & audit log viewer
│       └── utils/
│           ├── api.js            # Fetch wrapper for backend REST API
│           ├── argon2.js         # Pure-JS Argon2id implementation & device benchmarking
│           ├── crypto.js         # Web Crypto AES-256-GCM & recovery key helpers
│           └── srp.js            # BigInt SRP-6a client math
├── extension/
│   ├── manifest.json             # Manifest V3 extension configuration
│   ├── background.js             # Service worker: tab relay & real-time URL phishing scan
│   ├── content.js                # Form detection, autofill widget, save prompt & warnings
│   ├── popup.html / popup.js / popup.css
│   ├── warning.html / warning.js # Phishing interstitial warning & safe back navigation
│   └── icon.svg / icon128.png
├── Dataset/
│   └── phishing_site_urls.csv    # Training URL dataset
└── docker-compose.yml            # PostgreSQL 15 + FastAPI backend services
```

---

## Database Schema

Defined in `backend/app/models.py`:

- **`users`**: `id`, `email` (unique), `salt`, `verifier`, `kdf_type`, `kdf_params` (JSON), `encrypted_vault`, `encrypted_key_recovery`, `recovery_codes_hash`, `created_at`, `last_login`, `failed_attempts`, `locked_until`, `is_admin`.
- **`sessions`**: `id`, `user_id` (FK -> `users.id`, cascade delete), `token_hash` (SHA-256 of JWT), `expires_at`.
- **`activity_logs`**: `id`, `user_id` (FK -> `users.id`, cascade delete), `action`, `ip_address`, `user_agent`, `timestamp`.

---

## API Reference

| Group | Method & Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| **Auth** | `POST /api/auth/register` | Register account with SRP verifier and encrypted vault | Public |
| | `POST /api/auth/prelogin` | Fetch user salt and KDF parameters (anti-enumeration) | Public |
| | `POST /api/auth/srp/challenge` | Initiate SRP-6a challenge (`client_A` -> `server_B`) | Public |
| | `POST /api/auth/srp/authenticate` | Verify SRP proof `M1` and issue JWT + encrypted vault | Public |
| | `POST /api/auth/login` | Legacy PBKDF2 login fallback | Public |
| | `POST /api/auth/logout` | Invalidate active session token | Bearer |
| | `GET /api/auth/me` | Return current user email and `is_admin` flag | Bearer |
| | `POST /api/auth/change-password` | Rotate master password, re-encrypted vault & revoke sessions | Bearer |
| | `DELETE /api/auth/delete-account` | Permanently delete user account and cascade data | Bearer |
| **Recovery** | `POST /api/auth/recovery/initiate` | Generate 6-digit recovery OTP and fetch recovery blob | Public |
| | `POST /api/auth/recovery/verify` | Verify OTP/recovery code and update security credentials | Public |
| **Vault** | `GET /api/vault` | Fetch encrypted vault ciphertext | Bearer |
| | `PUT /api/vault` | Persist updated encrypted vault ciphertext | Bearer |
| | `GET /api/vault/export` | Export encrypted vault and record audit event | Bearer |
| **Logs** | `GET /api/logs` | Retrieve recent user activity logs | Admin |
| | `POST /api/logs` | Record allowed client-side security actions | Bearer |
| **Security** | `POST /api/scan-url` | Classify URL safety using whitelist + Linear SVM | Public |
| **Admin** | `GET /api/admin/stats` | System user, session, lockout, log & ML status counts | Admin |
| | `GET /api/admin/users` | List all users and active session counts | Admin |
| | `PUT /api/admin/users/{id}/role` | Promote or demote admin privileges | Admin |
| | `PUT /api/admin/users/{id}/lockout` | Lock or unlock a user account | Admin |
| | `POST /api/admin/users/{id}/revoke-sessions` | Terminate all active sessions for a user | Admin |
| | `DELETE /api/admin/users/{id}` | Delete a user account | Admin |
| | `GET /api/admin/logs` | Retrieve system-wide audit logs | Admin |

---

## Configuration & Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `DATABASE_URL` | `sqlite:///./securepass.db` | SQLAlchemy connection string (`postgresql://...` or SQLite) |
| `JWT_SECRET_KEY` | Development fallback string | HMAC-SHA256 signing secret (override in production) |
| `CORS_ORIGINS` | `http://localhost:5173,http://localhost:3000` | Comma-separated allowed origins (localhost & extension regex also enabled) |
| `SMTP_EMAIL` | *(unset)* | Optional Gmail address for sending recovery OTP emails |
| `SMTP_PASSWORD` | *(unset)* | Optional Gmail App Password for SMTP TLS (`smtp.gmail.com:587`) |

---

## Setup & Running Locally

### Prerequisites

- **Python**: 3.9+
- **Node.js**: 18+ and `npm`
- **Database**: SQLite (automatic local default) or PostgreSQL 15+ (via Docker Compose)

### 1. Backend Server

```bash
cd backend
python3 -m venv venv
source venv/bin/activate        # Windows: .\venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Interactive API documentation is available at `http://localhost:8000/docs`.

### 2. Frontend Web Application

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. The first registered account is automatically granted administrator privileges.

### 3. Docker Compose (PostgreSQL + Backend)

From the repository root:

```bash
docker-compose up --build
```

This starts PostgreSQL 15 on port `5432` (persisted via the `pgdata` volume) and the FastAPI backend on port `8000`.

### 4. Browser Extension (Chrome / Edge / Firefox)

1. Open `chrome://extensions/` (Chrome/Edge) or `about:debugging#/runtime/this-firefox` (Firefox).
2. Enable **Developer mode**.
3. Click **Load unpacked** (or **Load Temporary Add-on** in Firefox and select `manifest.json`).
4. Choose the `extension/` directory at the repository root.
5. Keep a SecurePass web tab (`http://localhost:5173`) open and unlocked for credential autofill and save prompts.

---

## Testing & Model Scripts

### Automated Backend Test Suites

```bash
cd backend
source venv/bin/activate
python test_security.py
python test_admin.py
```

- `test_security.py`: Verifies user registration, Argon2id parameter persistence, anti-enumeration pre-login salts, full SRP-6a handshake, 5-attempt/hour rate limiting, logout token invalidation, dual-factor recovery OTPs, vault CRUD, allowed log actions, password rotation, and URL scanning.
- `test_admin.py`: Verifies first-user admin assignment, RBAC `403` enforcement, role toggling, self-demotion protection, lockouts, and user deletion.

### Frontend Lint & Production Build

```bash
cd frontend
npm run lint
npm run build
```

### Retraining the Phishing Classifier (Optional)

Requires `pandas`, `scikit-learn`, `joblib`, and `matplotlib`:

```bash
cd backend
python train_svm.py
python plot_learning_curve.py
```
