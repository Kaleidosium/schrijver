# Effect 4 browser contract

Observed: 2026-10-16, Asia/Jakarta. Application snapshot: `277a1127aa509ea58d713e507e3521f979714eb9`.

This answers `Establish the Effect 4 browser contract` (`.scratch/effect-v4-fcis/issues/01-effect-v4-browser-contract.md` in the planning checkout). It establishes external facts and integration constraints; application modeling and migration sequencing remain decisions for the map. No application files or dependencies were changed.

## Release baseline

**Effect 4 is stable. The currently published `latest` release is `effect@4.0.5`.** The official release announcement dates Effect 4.0 to September 30, 2026. A direct read of the npm registry on the observation date returned these tags:

| npm tag | Version |
| --- | --- |
| `latest`, `staging` | `4.0.5` |
| `rc` | `4.0.0-rc.118` |
| `beta` | `4.0.0-beta.107` |
| `prev` | `3.22.3` |

The registry records `4.0.5` as published at `2026-10-15T01:27:07.583Z`. Both the current official API reference and the corresponding GitHub release agree on `4.0.5`. Sources: [release announcement](https://effect.website/blog/releases/effect/40), [npm metadata](https://registry.npmjs.org/effect), [version metadata](https://registry.npmjs.org/effect/4.0.5), [4.0.5 release](https://github.com/Effect-TS/effect/releases/tag/effect%404.0.5), [API version](https://effect.website/docs/v4/api/effect/ManagedRuntime).

**Do not use `effect-smol/main` or its beta warning as the current release authority.** Its package file still says `4.0.0-beta.98`. The published 4.0.5 package identifies `Effect-TS/effect` as its repository. Research below used the exact npm tarball, not remembered v3 APIs or old beta examples. Sources: [old repository package file](https://raw.githubusercontent.com/Effect-TS/effect-smol/main/packages/effect/package.json), [published package tarball](https://registry.npmjs.org/effect/-/effect-4.0.5.tgz), [tagged migration guide](https://github.com/Effect-TS/effect/blob/effect%404.0.5/MIGRATION.md).

For reproducibility, the planning baseline can pin `effect` to `4.0.5`, then recheck the registry before implementation. This is a proposal, not a dependency edit.

## Synchronous core APIs

| Concern | Verified 4.0.5 contract |
| --- | --- |
| Expected pure failures | `Result.Result<A, E>`, constructed with `Result.succeed(value)` / `Result.fail(error)`; variants are `Success.success` and `Failure.failure`. Narrow with `Result.isSuccess` / `isFailure`, or fold with `Result.match`. `Either` is absent. |
| Unknown input parsing | `Schema.decodeUnknownResult(schema)(input)` returns `Result<schema.Type, Schema.SchemaError>` synchronously for schema mismatches. `decodeUnknownEffect` handles effectful decoding. |
| Throwing parser | `Schema.decodeUnknownSync` throws on invalid input; it does not satisfy expected-errors-as-values by itself. |
| Smart construction | A schema's `.make` validates its type side and applies constructor defaults, but throws a generic `Error` on failure. `.makeOption` discards schema error detail. `.makeEffect` returns failures as `SchemaIssue.Issue`, **not** `SchemaError`. There is no `.makeResult` API. |
| Brands | `schema.pipe(Schema.brand("Name"))` adds a nominal TypeScript output type. Branding adds no runtime rule: put checks on the underlying schema. |
| Constraints and unions | `schema.check(Schema.isInt(), ...)`; `Schema.Union([A, B])`; `Schema.Literals(["a", "b"])`; `Schema.TaggedUnion(...)` is also available. These differ from older variadic examples. |
| Core/shell bridge | `Effect.fromResult(result)` lifts an explicit pure outcome. `Effect.result(effect)` captures typed failures as `Result`; it does not turn defects or interruption into ordinary domain failures. |

Sources: [Result source](https://github.com/Effect-TS/effect/blob/effect%404.0.5/packages/effect/src/Result.ts), [schema decoding reference](https://effect.website/docs/v4/schema/getting-started), [schema construction source](https://github.com/Effect-TS/effect/blob/effect%404.0.5/packages/effect/src/Schema.ts#L122-L280), [brand source](https://github.com/Effect-TS/effect/blob/effect%404.0.5/packages/effect/src/Schema.ts#L5254-L5306), [union source](https://github.com/Effect-TS/effect/blob/effect%404.0.5/packages/effect/src/Schema.ts#L4953-L5024), [Effect bridges](https://github.com/Effect-TS/effect/blob/effect%404.0.5/packages/effect/src/Effect.ts#L2655).

`decodeUnknownResult` only converts schema issues into `Failure`. Defects, interruption, and attempting asynchronous decoding through a synchronous interpreter can throw. Therefore the proposed synchronous core must restrict its schemas, checks, and transformations to deterministic synchronous work without services; using a Result-returning decoder does not prove arbitrary custom code cannot throw. A boundary smart constructor can wrap a service-free schema's Result decoder and map schema issues into domain errors. Source: [exact decoder implementation and documented limitations](https://github.com/Effect-TS/effect/blob/effect%404.0.5/packages/effect/src/Schema.ts#L1691-L1730).

For serialized JSON, `Schema.fromJsonString(schema)` combines JSON parsing and shape decoding. Whether to reject, preserve, migrate, or default legacy fields is still an application compatibility decision. Source: [schema transformations](https://effect.website/docs/v4/schema/transformations).

## Errors and shell services

`Data.TaggedError("Name")<{ readonly ... }>` remains available for typed tagged error values. Schema-backed errors use `class Name extends Schema.TaggedError<Name>()("Name", { ... }) {}`. `Schema.TaggedErrorClass` from earlier beta examples is absent. Tag matching uses `Effect.catchTag` / `catchTags`; the catch-all function is now `Effect.catch`, replacing `catchAll`. Sources: [Data error source](https://github.com/Effect-TS/effect/blob/effect%404.0.5/packages/effect/src/Data.ts#L1083-L1130), [Schema error constructor](https://github.com/Effect-TS/effect/blob/effect%404.0.5/packages/effect/src/Schema.ts#L16622-L16723), [catch migration](https://github.com/Effect-TS/effect/blob/effect%404.0.5/migration/error-handling.md).

The current module is **`Context`**, with **`Context.Service`**; `ServiceMap` is absent. Both `Context.Service<Shape>("id")` and `class Service extends Context.Service<Service, Shape>()("id") {}` are supported. Inject implementations with `Effect.provideService` / `provideContext`, or compose `Layer` values and `Effect.provide`. Browser capabilities belong in implementations instantiated in a browser lifetime. Sources: [services migration](https://github.com/Effect-TS/effect/blob/effect%404.0.5/migration/services.md), [Context API](https://effect.website/docs/v4/api/effect/Context).

The old `Runtime<R>` object is gone. Use Effect runners directly, their `*With(context)` variants, or `ManagedRuntime.make(layer)` for services reused across callbacks. ManagedRuntime builds layers lazily, caches their context, owns resources, and requires disposal. Source: [runtime migration](https://github.com/Effect-TS/effect/blob/effect%404.0.5/migration/runtime.md), [ManagedRuntime API](https://effect.website/docs/v4/api/effect/ManagedRuntime).

In stable v4, imports such as `effect/unstable/http` have become `effect/http`; old paths have no compatibility exports. Stability is declared by API annotations rather than directory names. This app's proposed parsing/runtime contract uses stable core APIs and does not itself require those larger subsystems. Source: [4.0.5 migration guide](https://github.com/Effect-TS/effect/blob/effect%404.0.5/MIGRATION.md#unstable-module-system).

## Lifetimes and browser constraints

- **Exceptions at I/O boundaries:** `Effect.try` maps synchronous exceptions, and `Effect.tryPromise({ try, catch })` maps thrown exceptions and promise rejection into typed failures. `Effect.sync` assumes the callback cannot fail; a throw there becomes a defect. The promise thunk is lazy. Sources: [Effect constructors](https://github.com/Effect-TS/effect/blob/effect%404.0.5/packages/effect/src/Effect.ts#L1000-L1560).
- **Cancellation is cooperative:** `tryPromise` supplies an `AbortSignal`; interruption only stops underlying work if that work observes the signal. `Effect.callback` integrates callbacks and can return interruption cleanup. The picker APIs accept no AbortSignal, so fiber interruption cannot be assumed to dismiss a dialog or undo a write. Sources: [promise/callback contracts](https://github.com/Effect-TS/effect/blob/effect%404.0.5/packages/effect/src/Effect.ts#L1441-L1861), [picker signatures](https://wicg.github.io/file-system-access/#api).
- **Resource ownership:** `Effect.acquireRelease` registers cleanup with a Scope; `Effect.scoped` closes it; `forkScoped` interrupts its fiber when the scope closes. The renamed child fork is `forkChild`; the detached variant is `forkDetach`. Cleanup must not accidentally commit a failed write: successful `close()` and failure `abort()` need deliberate handling in a future file adapter. Sources: [resource APIs](https://github.com/Effect-TS/effect/blob/effect%404.0.5/packages/effect/src/Effect.ts#L13251-L13371), [fork migration](https://github.com/Effect-TS/effect/blob/effect%404.0.5/migration/forking.md), [writable file contract](https://fs.spec.whatwg.org/#api-filesystemfilehandle-createwritable).
- **Picker user activation:** the browser checks transient activation when a file picker is invoked. Deferred forks, debounce, lazy runtime construction, or unrelated asynchronous work can delay that invocation. Proposal: invoke the picker directly in the synchronous user handler, immediately attach handling to its returned Promise, then use Effect to manage the outcome. A warm, synchronously started runtime is another possible route, but needs a real browser check. This is an integration proposal; the specification does not say every `await` immediately removes activation. Sources: [picker activation algorithm](https://wicg.github.io/file-system-access/#local-file-system-permissions), [transient activation](https://html.spec.whatwg.org/multipage/interaction.html#transient-activation).
- **Two files are not a transaction:** writable streams stage data until each individual stream closes. The API supplies no transaction spanning a Markdown file and a notes sidecar. Inference: typed partial-success outcomes and retained recovery are needed if either operation can fail; Effect scoping cannot make that pair atomic. Source: [file write semantics](https://fs.spec.whatwg.org/#api-filesystemfilehandle-createwritable).
- **Downloads have limited evidence:** an anchor's download action requests a download. HTML's completion hooks are for WebDriver BiDi, not a normal page callback confirming a file reached disk. Inference: report a requested export separately from an acknowledged filesystem write; do not clear recovery based on an invented completion signal. Source: [HTML download algorithm](https://html.spec.whatwg.org/multipage/links.html#downloading-resources).
- **Lifecycle recovery remains synchronous:** `localStorage` operations are synchronous. `pagehide` is unreliable, especially on mobile; returning a Promise from an event handler provides no lifetime extension. Proposal: keep the latest snapshot ready and retain a small synchronous flush adapter, with explicit storage failures, while checkpointing during normal operation. Async runtime disposal is not a guaranteed final persistence opportunity. Sources: [Web Storage](https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API), [pagehide limitations](https://developer.mozilla.org/en-US/docs/Web/API/Window/pagehide_event), [event listener interface](https://dom.spec.whatwg.org/#callbackdef-eventlistener), [ManagedRuntime disposal](https://effect.website/docs/v4/api/effect/ManagedRuntime).
- **CodeMirror remains synchronous:** its command contract returns `boolean`, and key bindings use that return value to decide whether to try another binding. Keep the immediate decision and editor transformation synchronous; start shell work separately and deliver completion through a later explicit event. Source: [CodeMirror command and key binding contracts](https://codemirror.net/docs/ref/#view.Command).
- **Static output still runs server rendering:** SvelteKit prerendering requires server-compatible components unless SSR is explicitly disabled. Instantiate browser services after mount, without evaluating `window`, storage, or picker calls during module loading or prerendering. `onMount` does not run during SSR, and its cleanup registration needs a synchronous callback. Sources: [SvelteKit rendering options](https://svelte.dev/docs/kit/page-options#ssr), [Svelte mount lifecycle](https://svelte.dev/docs/svelte/lifecycle-hooks#onMount).

## Verification and remaining decisions

Downloaded the official `effect-4.0.5.tgz` into a temporary directory, without installing it into the application. Its registry integrity is `sha512-BY4/28NlpOd99yzmV741xbVGmp+1U7tks4oB7F/Png64bTa5tm5eCA6W0RiXsnuLDDoJpjfVSo4Dnq4BZb/89Q==`. An isolated JavaScript smoke check passed for branded synchronous parsing, schema tagged errors, Result-to-Effect conversion, Context/Layer provisioning, and ManagedRuntime disposal. It confirmed that `Either`, `ServiceMap`, `Schema.TaggedErrorClass`, `Schema.decodeUnknownEither`, and `Schema.makeResult` are absent. This checks runtime API availability; it is not an application integration or TypeScript compile check.

The research leaves these product decisions open: exact save/partial-save/export outcomes; recovery retention and acknowledgement rules; document-operation serialization and stale completion handling; legacy-data migration policy; and the smallest useful browser service interface. The implementation plan should include a browser integration check for picker activation, cancellation with late completion, partial two-file failure, prerendering, and recovery flushing. No release-channel decision is waiting on Effect 4 becoming stable.

## Research branch

Disposable branch: `research/effect-v4-browser-contract`, based on the application snapshot above. Its tracked copy is `docs/research/effect-v4-browser-contract.md`. Per Wayfinder, this branch is an evidence asset, receives no PR, and is never merged. Commit and publication status are recorded in the parent ticket after publication.
