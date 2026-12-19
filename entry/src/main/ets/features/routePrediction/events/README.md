# Route manifest extension point

This directory defines the versioned descriptor layer for future permanent and event maps.

The current 37-map `routes.json` atlas remains the runtime graph. A future map bundle can add a manifest entry with:

- `mapId` and optional `campaignId` / `difficulty`
- a versioned `topologyFile`
- a logical `ruleModule` key
- one or more `origins`
- ordered `stages`, optional gauge numbers and edge breakpoints
- a source and data version

`manifest.ts` validates and indexes descriptors without loading code dynamically or making network requests. Rule modules should be registered explicitly by the application. Old limited-time maps do not need to be bundled just to satisfy this schema. New regular maps can use the same descriptor format with `family: "regular"`.
