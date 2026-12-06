# Mountain Hut

Mountain Hut is a web application for booking meals at a mountain hut. Visitors can check availability for a date, meal service, and party size. Hikers can reserve seats, add dietary requirements, receive booking confirmations by email, and manage their reservations. Hut staff can configure dining tables and meal slots, take bookings on behalf of hikers, and copy weekly schedules.

The project is developed as part of the Software Engineering II course at Politecnico di Torino (academic year 2026–2027).

## Table of contents

- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Repository structure](#repository-structure)
- [Installation and startup](#installation-and-startup)
  - [Startup options](#startup-options)
    - [Option A: Docker](#option-a-docker)
      - [Docker Compose](#docker-compose)
      - [Docker Hub release deployment](#docker-hub-release-deployment)
    - [Option B: Local development](#option-b-local-development)
  - [First booking and demo accounts](#first-booking-and-demo-accounts)
- [Sprint 3 workflows](#sprint-3-workflows)
  - [Staff menu management (MH-10)](#staff-menu-management-mh-10)
  - [Public meal menus (MH-11)](#public-meal-menus-mh-11)
  - [Staff occupancy (MH-12)](#staff-occupancy-mh-12)
  - [Staff reservation changes (MH-13)](#staff-reservation-changes-mh-13)
- [Environment configuration](#environment-configuration)
- [Tests and code checks](#tests-and-code-checks)
- [Project specifications](#project-specifications)
- [Contributors](#contributors)
- [License](#license)

## Technology stack

- **Frontend:** React 19, Vite 8, React Router, Bootstrap 5, React Bootstrap, Bootstrap Icons.
- **Backend:** Node.js, Express 5, Passport with `passport-local`, `express-session`.
- **Database:** SQLite via `sqlite3`.
- **Email:** Resend for booking notifications and account access emails.
- **Tests and checks:** Vitest, Supertest, ESLint, and TypeScript for type checking JavaScript.
- **Deployment:** Docker and Docker Compose.

## Architecture

Mountain Hut follows a client–server architecture consisting of three main components:

- **Frontend (`client/`):** A React application built with Vite that provides the user interface for hikers and staff.
- **Backend (`server/`):** A Node.js application that uses Express to expose the REST API and handle authentication, reservations, and dining capacity.
- **Database (`server/mountain-hut-schema.sql`):** SQLite stores user accounts, reservations, meal slots, and table assignments.

## Repository structure

```text
mountain-hut/
├── client/                # React/Vite frontend
├── server/                # Express API, SQLite schema, services, and tests
├── retrospective/         # Team retrospective materials
├── .env.example           # Environment configuration template
├── Dockerfile             # Instructions for building the application image
├── docker-compose.yml     # App configuration and persistent SQLite volume
├── LICENSE
└── README.md
```

## Installation and startup

### Startup options

Choose [Docker](#option-a-docker) to run Mountain Hut in a container, or [local development](#option-b-local-development) to run the frontend and backend directly on your machine. Once the application is running, follow [First booking and demo accounts](#first-booking-and-demo-accounts) to configure availability and make your first booking.

#### Option A: Docker

With a local copy of the repository, follow [Docker Compose](#docker-compose). To run the published image without cloning the repository, follow [Docker Hub release deployment](#docker-hub-release-deployment).

##### Docker Compose

**Prerequisite:** Install Docker with Docker Compose and start Docker. Run the commands below from the repository root. To run the published image without cloning the repository, see [Docker Hub release deployment](#docker-hub-release-deployment).

1. **Prepare the `.env` file.**

   If you received a configured `.env` file, place it in the same directory as `docker-compose.yml` and continue to step 2.

   Otherwise, copy `.env.example` from the repository root to a new file named `.env`, then open `.env` in a text editor.

   **Windows PowerShell**

   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```

   **macOS, Linux, or Git Bash**

   ```bash
   cp .env.example .env
   ```

   Set `SESSION_SECRET` to a long, random value. To create the demo accounts, set `SEED_DEMO_ACCOUNTS=true`. To enable email delivery, configure `RESEND_API_KEY` and `EMAIL_FROM`. Keep `.env` private.

2. **Start the application.** Choose one option:
   - **Build from the local source** to run the version in your checkout:

     ```bash
     docker compose up --build -d
     ```

   - **Use the published Docker Hub image** to run the release:

     ```bash
     docker compose pull app
     docker compose up --no-build -d
     ```

3. **Open Mountain Hut** at <http://localhost:8080>. The container serves both the frontend and the API.

4. **Stop the application** when you are finished:

   ```bash
   docker compose down
   ```

   **Warning:** Run the following command only if you also want to permanently delete the SQLite database, including accounts, bookings, and schedules:

   ```bash
   docker compose down -v
   ```

##### Docker Hub release deployment

Use the [published Mountain Hut image](https://hub.docker.com/r/lorebosso/mountain-hut) to run the application without cloning the repository. The image includes the backend and the compiled frontend.

**Prerequisite:** Install and start Docker Desktop on Windows or macOS, or Docker Engine on Linux. To verify that Docker is running, open a terminal and run:

```bash
docker info
```

1. **Prepare the `.env` file.** If you received a deployment ZIP, extract the supplied `.env` file. Otherwise, download [`.env.example`](.env.example), save it as `.env`, and configure it as described in [Environment configuration](#environment-configuration). Keep this file private.

2. **Download the image.** Open PowerShell on Windows or a terminal on macOS/Linux in the folder containing `.env`, then run:

   ```bash
   docker pull lorebosso/mountain-hut:latest
   ```

   **First installation:** Continue to step 3.

   **Updating an existing installation:** Once the download succeeds, stop and remove the `mountain-hut` container created by this guide. The SQLite database stays in its named volume.

   ```bash
   docker stop mountain-hut
   docker rm mountain-hut
   ```

3. **Start Mountain Hut.** Run the following command from the same folder:

   ```bash
   docker run -d --name mountain-hut --env-file .env -e CLIENT_ORIGIN=http://localhost:8080 -p 8080:8080 -v mountain_hut_sqlite_data:/app/data lorebosso/mountain-hut:latest
   ```

   Docker loads the configuration from `.env` and creates the `mountain_hut_sqlite_data` volume on first use. When you update an existing installation, the new container reuses that volume with your saved bookings and schedules.

4. **Verify the deployment.** Open <http://localhost:8080/api/health> to check that the backend responds, then open <http://localhost:8080> to use the application. Follow [First booking and demo accounts](#first-booking-and-demo-accounts) to configure availability and make a reservation.

   If the application does not open, check the container status and startup logs:

   ```bash
   docker ps -a --filter name=mountain-hut
   docker logs mountain-hut
   ```

5. **Stop and restart the application.** To stop it, run:

   ```bash
   docker stop mountain-hut
   ```

   To start the same container again, run:

   ```bash
   docker start mountain-hut
   ```

6. **Optional cleanup.** Use this step only when you want to remove the installation and delete its saved data.

   Stop the container if it is running, then remove it:

   ```bash
   docker stop mountain-hut
   docker rm mountain-hut
   ```

   **Warning:** The following command permanently deletes the SQLite database, including accounts, bookings, and schedules:

   ```bash
   docker volume rm mountain_hut_sqlite_data
   ```

#### Option B: Local development

**Prerequisite:** Install Node.js 24 LTS and npm. Open two terminals at the repository root.

1. **Set up the backend in Terminal 1.**

   ```bash
   cd server
   npm ci
   ```

   To test email delivery locally, set `RESEND_API_KEY` and `EMAIL_FROM` in this terminal before starting the server. The backend's `npm run dev` command does not automatically load the `.env` file from the repository root. See [Environment configuration](#environment-configuration).

2. **Start the backend.**

   For normal development, run:

   ```bash
   npm run dev
   ```

   **Demo accounts:** If you want to create demo accounts in a new local database, use the command for your shell instead:
   - **macOS, Linux, or Git Bash**

     ```bash
     SEED_DEMO_ACCOUNTS=true npm run dev
     ```

   - **Windows PowerShell**

     ```powershell
     $env:SEED_DEMO_ACCOUNTS = "true"
     npm run dev
     ```

   The backend initializes SQLite on startup and listens at <http://localhost:3000> by default. Once created, the demo accounts remain in the local database and you can use `npm run dev` on subsequent runs.

3. **Start the frontend in Terminal 2.**

   From the repository root, run:

   ```bash
   cd client
   npm ci
   npm run dev
   ```

4. **Open Mountain Hut** at <http://localhost:5173>. Vite forwards `/api` requests to the backend at <http://localhost:3000>, as configured in `client/vite.config.js`. Keep both terminals running while using the application.

### First booking and demo accounts

When `SEED_DEMO_ACCOUNTS=true`, the backend creates any missing demo accounts. The steps below use the default credentials.

1. **Choose how to set up the booking schedule.**
   - **Use the demo data.** Set `SEED_DEMO_ACCOUNTS=true` and
     `SEED_DEMO_DATA=true` before starting with a fresh database. Demo data
     is created at the first startup. The dates below are relative to that
     startup. Restarting with the same database preserves those dates and
     any saved changes.
     - **My bookings.** The demo hiker starts with 3 upcoming lunches
       (1, 7, and 9 days after startup), 3 past lunches (3, 6, and 9 days
       before startup), and 3 cancelled lunches (3, 6, and 12 days after
       startup).
     - **Tables & Slots.** **Demo table A** seats 2 and **Demo table B**
       seats 4. Two days after startup, **Lunch** starts with 4 of 6 seats
       booked. Seven days after startup, **Lunch** is fully booked and
       **Dinner (19:00–20:00)** starts with 6 free seats across both tables.
     - **Menu.** Menus with dish photos are available for **Lunch** one day
       after startup and **Dinner** seven days after startup.
     - **Reservations.** **Lunch (12:00–13:00)** two days after startup has
       4 confirmed and 8 cancelled reservations. The seed includes 10 hikers
       named Anna. Anna Riva’s demo contact details are
       `anna.riva@example.com` and `+39000000043`.

     Continue to step 3 to use the application with demo data.

   - **Configure the schedule yourself.** Leave `SEED_DEMO_DATA=false`.
     Continue to step 3 to set up your schedule and use the application.

2. **Before continuing to step 3, keep these account and email details in mind.**
   - If you use the demo hiker account (`hiker@example.com` /
     `HikerTest123!`), you won’t receive booking emails. This account is
     available when `SEED_DEMO_ACCOUNTS=true`.
   - If you want to test booking emails, use an email address whose inbox
     you can access. If staff created your account, use the temporary
     password you received by email. You can also create your own account
     with **Sign up**.

   If you enabled demo data, check the meal dates in step 1 before
   continuing to step 3.

3. **Use the application.**
   - **If you started with demo data**

     **As a hiker**, sign in with the account described in step 2.
     - **My bookings.** Review your upcoming, past, and cancelled bookings.
     - **Book a meal.** Try booking **Dinner** seven days after the first
       startup for 6 guests across two tables.
     - **Menu.** Browse **Lunch** one day after startup and **Dinner**
       seven days after startup.

     **As an employee**, select **Sign in**, then **Are you an employee? Log in
     here**. Use `employee@example.com` and `EmployeeTest123!`.
     - **Tables & Slots.** Open **Table occupancy** for **Lunch** two days
       after startup to see 4 of 6 seats booked. Check **Lunch** seven days
       after startup for a fully booked slot.
     - **Staff Booking.** Search for **Anna Riva (Demo)** and try booking
       **Dinner** seven days after startup for 6 guests. Saving this booking
       fills the dinner slot used in the hiker example.
     - **Menu.** Review the menus for **Lunch** one day after startup and
       **Dinner** seven days after startup.
     - **Reservations.** Open **Lunch (12:00–13:00)** two days after startup.
       Filter or sort reservations, or search for `Anna`, Anna Riva’s email,
       or her phone number.
       - Open **View details** for **Anna Riva (Demo)** and expand
         **Previous table allocation**.
       - Edit **Anna Rossi (Demo)**. Open **Table allocation** and move the
         guest from **Demo table A** to **Demo table B**. With 3 guests, assign
         2 to A and 1 to B. Try 4 guests to see the capacity limit. New
         allocations use the fewest tables with the smallest total available
         capacity and fill all but one assigned table.
         Start each example with the original allocation.
       - Edit **Anna Conti (Demo)** to change an existing allergy or
         **Anna Costa (Demo)** to add a dietary requirement.

   - **If you started without demo data**

     **As a hiker**, sign in by following the instructions in step 2 once
     the employee has set up the schedule.
     - **Book a meal.** Search for availability on a configured date,
       select a meal slot, and confirm your reservation.
     - **My bookings.** Review your reservation.
     - **Menu.** Browse the menus added to the configured meal slots.

     **As an employee**, sign in with your employee account. If demo accounts
     are enabled, you can use the employee credentials above.
     - **Tables & Slots.** Create dining tables, configure meal slots, and
       assign tables to each slot. Use **Table occupancy** to check booked
       and remaining seats.
     - **Staff Booking.** Select **Existing** to book for a hiker already in
       the system, or **Temporary** to book for someone without a sign-in
       account. To register a hiker, select **New**, enter their details,
       and select **Create account**. With email delivery configured, the
       hiker receives a temporary password and changes it at first sign-in.
     - **Menu.** Use **Add menu** or **Edit menu** on a meal slot in
       **Tables & Slots** to manage its dishes and photos.
     - **Reservations.** Filter or sort reservations, search by hiker, and
       view booking details. Before the meal starts, edit a confirmed
       reservation to change its party size, table allocation, or dietary
       requirements.

## Sprint 3 workflows

These workflows cover staff menu management, the public meal menu page, staff occupancy, and staff reservation changes. Start the application using the [Docker Compose](#docker-compose) or [local development](#option-b-local-development) instructions above. For ready-made examples, enable both `SEED_DEMO_ACCOUNTS=true` and `SEED_DEMO_DATA=true` **before the first startup of a fresh database**, then use the [demo accounts and relative dates](#first-booking-and-demo-accounts). The examples below also work with meal slots and bookings created manually.

### Staff menu management (MH-10)

1. Sign in as an employee or warden and open **Tables & Slots** (`/staff/capacity`). Select the date containing the meal slot to manage.
2. Select **Add menu** for a slot without a menu, or **Edit menu** for one that already has one. Each menu belongs to a specific meal slot and date.
3. Choose **Set menu** or **À la carte**, enter dishes and ingredients, optionally add allergens and dish photos, and use **Menu notes** for formatted text (including bold, italic, lists, and nested lists).
4. Check **Public preview** before selecting **Save menu**. Reopen the same slot to edit or delete its saved menu before the meal service starts.
5. To reuse an earlier menu, open the destination slot, expand **Previous menu**, choose a matching previous slot and select **Reuse menu**. Review and save the copied draft. Changes to the destination menu do not change the source menu.

### Public meal menus (MH-11)

1. Open **Menu** (`/menu`) without signing in.
2. Select **By date** to search for menus on a selected date and meal service, or **By dish** to search by dish name or text. Optional exclusion filters allow visitors to exclude ingredients or allergens.
3. Select **Show menus** to view the matching meal services, times, dishes, ingredients, photos, and menu notes. Use **Edit search** to change the criteria.
4. Menus are associated with their respective meal slots and dates. The public page requests meal slot data with menu content using `GET /api/meal-slots?includeMenu=true`; inactive slots are excluded from public results.

### Staff occupancy (MH-12)

1. Sign in as staff and open **Tables & Slots** (`/staff/capacity`). Select the date to inspect.
2. Open **Table occupancy** for a configured meal slot. Compare each assigned table's total seats, booked seats, and remaining seats. Across the slot, the remaining seats equal the total minus confirmed booked seats.
3. To verify changes, make or cancel a reservation for that slot and reload the staff view. The booked and remaining seat counts update to reflect the active bookings; cancelling a booking releases its occupied seats.
4. Select another date to inspect that day's configured meal slots and occupancy. A slot with no confirmed bookings should show zero booked seats and all assigned seats remaining; a fully booked slot should show zero remaining seats.

### Staff reservation changes (MH-13)

1. Sign in as staff and open **Reservations** (`/staff/reservations`). Select a date and meal service, then filter, sort, or search for the relevant hiker or booking.
2. Use **View details** to inspect the reservation and its table allocation. Choose **Edit** on a confirmed reservation before its meal service begins.
3. Update the guest count and/or dietary requirements. Expand **Table allocation** to distribute the guests across available tables. The assigned total must equal the guest count and respect table capacity. New allocations use the fewest tables possible and, among those combinations, the smallest total available capacity; they fill all but at most one assigned table. When only dietary requirements change, an existing allocation may remain unchanged, provided its tables and seats are still available.
4. Select **Save changes**. The update is validated and persisted together with its table assignments; unavailable or conflicting allocations are rejected rather than partially applied. The application attempts to email the hiker about the change and reports the result. The update remains saved if the email cannot be sent or the hiker has no email address.
5. Return to **Tables & Slots** (`/staff/capacity`) for the same date and open **Table occupancy**. Confirm that the saved reassignment is reflected in the per-table booked and remaining seats.

## Environment configuration

1. **Prepare the configuration.** If you received a configured `.env` file, use it as provided. Otherwise, copy [`.env.example`](.env.example) to `.env` and replace the placeholder values. Keep `.env` private. Never commit it or include it in a Docker image.

2. **Choose how to load the settings.**
   - **Docker Compose** reads `.env` from the directory containing `docker-compose.yml` by default. To use a file in another location, set `ENV_FILE` to its path.
   - **Docker Hub deployment** uses `docker run --env-file` to load the file. See [Docker Hub release deployment](#docker-hub-release-deployment) for the full command.
   - **Local development** with `npm run dev` does not automatically load `.env`. Set the variables in the terminal before starting the backend, or define them in your IDE’s run configuration.

3. **Configure sessions and demo data.** Set `SESSION_SECRET` to a long, random value. Choose the demo settings for your first startup:
   - `SEED_DEMO_ACCOUNTS=true` creates any missing demo accounts.
   - `SEED_DEMO_DATA=true` adds sample tables, meal slots, and bookings to an empty schedule. Enable both flags to try the prepared demo. Leave `SEED_DEMO_DATA=false` to configure the schedule yourself.

   See [First booking and demo accounts](#first-booking-and-demo-accounts) for the default credentials and booking examples.

4. **Enable email delivery.** Set `RESEND_API_KEY` to a valid Resend API key and `EMAIL_FROM` to a sender address authorized for that key. Mountain Hut uses email for booking confirmations, password resets, and first-login credentials for staff-created hiker accounts. A booking remains valid even if its confirmation email cannot be delivered.

## Tests and code checks

Run the following commands from the repository root. If you have not installed the dependencies yet, run `npm --prefix server ci` and `npm --prefix client ci` first.

**Backend**

```bash
npm --prefix server test
npm --prefix server run typecheck
```

To generate the backend test coverage report, run `npm --prefix server run test:coverage`. Unit and integration tests are in `server/tests/unit/` and `server/tests/integration/`.

Backend test runs in the same checkout share a test database. Do not run them concurrently, including coverage runs, as they can interfere with each other.

**Frontend**

```bash
npm --prefix client test
npm --prefix client run lint
npm --prefix client run typecheck
npm --prefix client run build
```

To generate the frontend test coverage report, run `npm --prefix client run test:coverage`. Frontend unit and integration tests are in `client/tests/unit/` and `client/tests/integration/`.

## Project specifications

[Official Mountain Hut project specifications](https://github.com/SE2-Polito/AY26-27-Mountain-Hut)

## Contributors

[![Mountain Hut contributors](https://contrib.rocks/image?repo=SE2-26-Team4/mountain-hut)](https://github.com/SE2-26-Team4/mountain-hut/graphs/contributors)

## License

GNU General Public License v3.0 (GPL-3.0). See [LICENSE](LICENSE).
