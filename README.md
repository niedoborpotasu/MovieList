# MovieList

Full-stack web application for browsing movies and TV series (powered by TMDB), managing personal watchlists/rankings with ratings and reviews, and customizing user profiles.

## Tech Stack
- **Backend:** ASP.NET Core (.NET 9), Entity Framework Core + SQLite, JWT Bearer Authentication, TMDB API, Cloudinary
- **Frontend:** Vanilla HTML/CSS/SCSS/JavaScript

## Prerequisites
- [.NET 9 SDK](https://dotnet.microsoft.com/) (or newer SDK with .NET 9 runtime)
- A TMDB API Read Access Token (`BearerToken`)
- (Optional) Cloudinary credentials for avatar & banner uploads
- (Optional) `sass` CLI or VS Code Live Sass Compiler for editing `frontend/scss/`

## Configuration (Backend Secrets)
Sensitive API keys are stored via `.NET User Secrets` (never committed to git):

```powershell
cd backend
dotnet user-secrets set "Tmdb:BearerToken" "YOUR_TMDB_READ_ACCESS_TOKEN"
dotnet user-secrets set "Cloudinary:CloudName" "YOUR_CLOUD_NAME"
dotnet user-secrets set "Cloudinary:ApiKey" "YOUR_API_KEY"
dotnet user-secrets set "Cloudinary:ApiSecret" "YOUR_API_SECRET"
```

For production environments, also configure a strong signing key (`>= 32` characters) and allowed frontend origins:
- `Jwt:Key`
- `Cors:AllowedOrigins`

## Running Locally

### 1. Start the Backend
From the repository root (or inside `backend/`):
```powershell
dotnet run --project backend
```
- The API starts on `http://localhost:5131`.
- SQLite database `backend/movies.db` is automatically created/migrated on startup.

### 2. Start the Frontend
Serve the `frontend/` folder over HTTP (for example using **VS Code Live Server** on `http://127.0.0.1:5500` or `http://localhost:5500`), then open `index.html` (unauthenticated users are redirected to `login.html`).

> If you use a different local port for the frontend, add its origin to `Cors:AllowedOrigins` in `backend/appsettings.Development.json`.

### 3. Compiling SCSS (optional)
If you edit files in `frontend/scss/`:
```powershell
sass frontend/styles.scss frontend/styles.css
```

### 4. Creating EF Core Migrations
```powershell
cd backend
dotnet ef migrations add MigrationName
```
