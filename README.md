[![license: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Docker Stars](https://img.shields.io/docker/stars/treehouses/planet.svg?maxAge=604800)](https://store.docker.com/community/images/treehouses/planet)
[![Docker Pulls](https://img.shields.io/docker/pulls/treehouses/planet.svg?maxAge=604800)](https://store.docker.com/community/images/treehouses/planet)
[![Maintainability](https://qlty.sh/badges/d936229a-e812-4e3a-806e-4f5d7cd4ace5/maintainability.svg)](https://qlty.sh/gh/open-learning-exchange/projects/planet)
[![chat on discord](https://img.shields.io/discord/1079980988421132369?logo=discord&color=%237785cc)](https://discord.gg/BVrFEeNtQZ)

# **Planet Learning**

Planet Learning is a generic learning system built in Angular & CouchDB.

Link to [Angular Doc](https://angular.io/docs) and [Material Design](https://material.angular.io/).

## Planet Development Notes

For development, the following additional tools are required:

* Docker
* Git
* NPM v10
* Node.js v22.13 or later
* Angular CLI v21

The only other prerequisite is Docker Desktop. After cloning the repository, follow the steps below to set up the development environment using Docker:

Create a directory for planet development data:
```
mkdir -p ~/srv/planetdev && cd ~/srv/planetdev
```

Download the Docker Compose file:
For Linux:
```
wget https://raw.githubusercontent.com/ole-vi/planet-prod-configs/main/planet-dev.yml
```

For macOS/Windows:
```
curl https://gist.githubusercontent.com/xyb994/0d14dfe302df0df0d4e8d8df0d1d5feb/raw/planet-dev-mac.yml -o planet-dev.yml
```

Start the containers:
```
docker compose -f planet-dev.yml -p planet-dev up -d
```

Verify container status:
Run ```docker ps -a``` after a minute. You should see two containers running: chatapi and couchdb. The db-init container should have exited.

Configure CORS for CouchDB:
```
git clone https://github.com/pouchdb/add-cors-to-couchdb.git
cd add-cors-to-couchdb
npm install
while ! curl -X GET http://127.0.0.1:2200/_all_dbs ; do sleep 1; done
node bin.js http://localhost:2200
```

Clone and configure the Planet project (`--recurse-submodules` pulls in the shared agent skills under `.agents/skills/`; on an existing clone run `git submodule update --init --recursive` instead):
```
git clone --recurse-submodules https://github.com/open-learning-exchange/planet.git
cd planet
npm run couchdb-setup -- -p 2200
```

Install dependencies and serve the app:
```
npm install
ng serve
```

By default, Planet expects CouchDB on port `2200` and the gateway on port `5000`. To use different local values, add a `.env` file in the project root:

```
CHAT_PORT=5000
COUCH_PORT=2200
PARENT_PROTOCOL=https
```

Add only the values you need to override, then run:
```
npm run dev
```

`npm run dev` runs `dev-env.sh` before starting Angular. The script generates `src/environments/environment.dev.ts` from `src/environments/environment.template` so local development can point to the configured CouchDB and gateway ports. Both `.env` and `src/environments/environment.dev.ts` are local development files and should not be committed.

Visit localhost:3000 to access the Planet app.
If port 3000 is in use, try ```ng serve --port 3001``` or ```npm run dev -- --port 3001``` when using generated environment values.

The gateway only answers browsers on its own host or listed origins, and chat needs a signed-in Planet session. For AI chat under `ng serve`, add the app's origin to the chatapi service's `environment:` in `planet-dev.yml`, then run `docker compose -f planet-dev.yml -p planet-dev up -d` again:
```
      - CORS_ORIGINS=http://localhost:3000
```

## Gateway Notes

Configure the AI services through `manager dashboard -> AI Configurations`. Models, streaming and the chat prompt live in the `configurations` database. API keys are saved through the gateway into the admin-only `keys` database and are never shown again; a key edited directly in CouchDB applies only after the gateway restarts.

Supported models: *OpenAI*, *Perplexity*, *Deepseek*, *Gemini*, and *Claude*

For gateway development instructions, refer to the [gateway README](gateway/README.md).

## Project Guidelines

* Check out the project page for tasks.
* Before contributing also be sure to read our [contributing guidelines](.github/CONTRIBUTING.md) and [style guide](docs/STYLE_GUIDE.md).
* Please clone the repository rather than forking, unless you're from outside the organization. It's easier for us to collaborate from a new branch on the same repository.
* After cloning the repository please run `npm run install-hooks` to add the git hooks to your local repository.
* If you see something that needs work, please create an issue.  If the issue is on the frontend, please try to make it specific to one component.
* To work on an issue, create a new branch with a descriptive title.
* Please wait for at least two positive reviews before merging a PR into the master branch

## Locale Configuration

To run planet in development with a different locale, you can set the configuration to one of the supported language tags. For example, to run in Spanish, use:
```
ng serve --configuration spa
```
If you are using generated environment values from `.env`, run:
```
npm run dev:locale --locale=spa
```
Replace `spa` with any supported locale configuration, such as `eng`, `som`, `fra`, `nep`, `ara`, `por`, `hin`, or `swa`.
*You can use the short-hand `-c` in place of `--configuration` for direct `ng serve` commands.*

To update the source translation catalog, run:
```
npm run i18n:extract
```

This runs Angular extraction and then removes source file and line number metadata from all `src/i18n/messages*.xlf` catalogs, reducing noisy diffs after ordinary source edits.

To normalize existing translation catalogs without extracting new source messages, run:
```
npm run i18n:normalize
```

To validate extraction without changing the committed catalog, run:
```
npm run i18n:check
```

### Translation workflow

The source and translation catalogs use Angular's current decimal message IDs. Location metadata is stripped from committed catalogs to reduce review noise.

* Mark UI text with `i18n` / `$localize` per the Style Guide.
* Run `npm run i18n:extract` and commit the normalized `src/i18n/messages.xlf`.
* Crowdin ingests `src/i18n/messages.xlf`; translated catalogs return through the Crowdin PR workflow.
* Run `npm run i18n:check` any time to verify extraction succeeds without touching committed files.

## Tests

You can run tests directly from the host or within the development container.

### Unit Tests:
```
npm run test
```
Open `localhost:9876` once this is done compiling

### End-to-End Tests:

A small Playwright suite in `e2e/` covers signing in, taking a course with a test, uploading a resource and posting to a team. It needs Docker and, the first time, the gateway's dependencies and a browser:
```
npm ci --prefix gateway
npx playwright install chromium
```
Then run:
```
npm run e2e
```
Each run starts its own CouchDB container (port 2250), gateway (5100) and app (3100), and removes the container afterwards, so it never touches your development data or a real Nation. Use `npm run e2e -- login` for one file or `npm run e2e -- --ui` to step through a test.

## Additional Commands


Run: `ng serve`

Build: `ng build`

Lint: `ng lint`

This will fix any lint errors that TSLint can automatically fix:
`Fix Lint: ng lint --fix`


To serve the app in a different language, use the LNG variable:
`
LNG=es npm start
`

## Troubleshooting

### I switched branches and now I'm missing a dependency...

Run the following command to reinstall dependencies:
`
npm install
`

If issues persist, delete and reinstall dependencies:

```
rm -rf node_modules/*
npm install
````

### Missing database or authentication issues

Run the CouchDB setup script:
```
npm run couchdb-setup -- -u <admin-username> -w <admin-password>
```
### Cannot GET /

Reinstall packages:
```
rm -rf node_modules/*
rm package-lock.json
npm install
```
Restart the app:
`
ng serve
`

### Error on initial npm install

If your npm install fails on your first try, first check if you are using Node v22.13 or later. Older versions may not satisfy Angular's supported Node.js range.

This project is tested with [BrowserStack](https://www.browserstack.com/).
