# pdf-measure

Measure pipe lengths on PDF floor plans, entirely in your browser.

- App: https://rqalgo.github.io/pdf-measure/
- Development version, may be unfinished: https://rqalgo.github.io/pdf-measure/dev/
- [User guide](docs/GUIDE.md)
- [Plan, decisions and changes](docs/PLAN.md)
- [Architecture](docs/ARCHITECTURE.md)

## Develop

```
npm install            # test tools only; the app itself has no dependencies
npm run serve          # http://127.0.0.1:<port>/
npm run fixtures       # generate the made-up test drawings (tests/fixtures/out)
npm test               # unit tests, then end-to-end tests in Chromium (set PW_CHROMIUM to a Chromium binary)
```
