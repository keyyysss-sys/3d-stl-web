# Fettle

**Hobbyists helping hobbyists.** A marketplace for 3D printing and design in Australia. People pick a ready-made design, upload a file, or have a part designed for them. Somebody nearby with a printer makes it and posts it.

![The home page: a search box and three ways to start, beside a half-printed gear](docs/images/home.jpg)

**It is built and tested, and it is not open for business.** Nothing outside is connected yet. No card is charged and no email leaves until you add your own accounts. [Where things stand](docs/STATUS.md) says what was checked, what was not, and what only you can decide. "Fettle" is a working name.

## See it on your own computer

You need [Docker](https://docs.docker.com/get-started/get-docker/) and about 15 GB of free disk space. The first start downloads several gigabytes, because the program that works out prices is big.

```bash
docker compose -f compose.demo.yaml up --build
```

When the messages settle, open <http://localhost:3000>. The makers and designers in it are made up and labelled "Demo", payments are pretend, and no email is sent. Prices for the ready-made designs fill in over the first ten minutes or so, because each one is really sliced for every printer.

Sign in with the password `local-demo-only`:

| Email | Who that is |
| --- | --- |
| `customer@fettle.test` | Somebody who buys. You can also buy without signing in |
| `maker@fettle.test` | Merri Creek Prints in Melbourne, a printer owner. `maker2@` is Inner West Layers in Sydney, `maker3@` Torrens Print Room in Adelaide, `maker4@` West End Workshop in Brisbane, `maker5@` Freo Fabrication in Perth, `maker6@` Derwent Parts in Hobart, and `maker7@` Dickson Print Desk in Canberra |
| `designer@fettle.test`, `designer2@` to `designer4@` | People who design parts. `designer@` and `designer3@` are students |
| `admin@fettle.test` | Staff who can do everything |
| `support@fettle.test` | Staff who can help, but cannot move money or change who does what |

To follow one order from start to finish:

1. Press **Print this** on a design, type a suburb, then **Order this print** and pay with the pretend button.
2. The order page names the maker who was asked. Sign in as them in a private window, accept the job, say you started printing, then that you posted it.
3. Back on the order page, say it arrived.

Ctrl+C stops it. The same command without `--build` carries on where you left off.

This was tested on Linux with an Intel or AMD processor. The images it is built from also exist for ARM, which newer Macs use, but nobody has tried that.

## Work on the code

You need Node 22, PostgreSQL 16 and OrcaSlicer 2.5.4.

1. Make a database. The tests make their own beside it, so the role has to be allowed to.

   ```bash
   sudo -u postgres psql -c "create role fettle login createdb password 'fettle'" -c "create database fettle_dev owner fettle"
   ```

2. Get the slicer from the image this project is pinned to, and the libraries it loads. This is for Ubuntu 24.04. If you keep it somewhere else, set `ORCA_BIN` and `ORCA_LIB_DIR`.

   ```bash
   docker create --name orca linuxserver/orcaslicer:v2.5.4-ls60
   ```

   ```bash
   sudo docker cp orca:/opt/orcaslicer /opt/orcaslicer
   ```

   ```bash
   sudo apt-get install -y libegl1 libglu1-mesa libopengl0 libsecret-1-0 libsm6 libwayland-server0 libwebkit2gtk-4.1-0
   ```

3. Copy the settings. Set `PAYMENTS=simulated` and `SHOW_DEMO=true`, and leave the rest. Every `npm run` command reads this file.

   ```bash
   cp .env.example .env.local
   ```

4. Fill the database: tables, printers, plastics, suburbs, slicer profiles, our own designs, then the demo people.

   ```bash
   npm ci && npm run setup && npm run demo:seed
   ```

5. Start the site, and in a second terminal the worker, which does the slicing.

   ```bash
   npm run dev
   ```

   ```bash
   npm run worker
   ```

The tests are described in the [runbook](docs/RUNBOOK.md#tests).

## The other documents

| Read | To find out |
| --- | --- |
| [STATUS](docs/STATUS.md) | What was checked and how, what was not, and the decisions that are yours |
| [RUNBOOK](docs/RUNBOOK.md) | How to put it online, back it up, and what to do when something is wrong |
| [INTEGRATIONS](docs/INTEGRATIONS.md) | How to connect Stripe, email, file storage and Australia Post, step by step |
| [LEGAL-CHECKLIST](docs/LEGAL-CHECKLIST.md) | What to ask a lawyer and an accountant before opening |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | How it works inside, and why it was built that way |
| [DESIGN](docs/DESIGN.md) | What the colours, type and shapes are for |
