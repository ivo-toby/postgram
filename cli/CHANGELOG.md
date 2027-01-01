## [1.43.0](https://github.com/ivo-toby/postgram/compare/cli-v1.42.0...cli-v1.43.0) (2027-01-01)

### Features

* **ui:** add a 3D knowledge graph mode to the projector ([c1566ac](https://github.com/ivo-toby/postgram/commit/c1566ac7260f05fe02d7b3c542f3c775a56fb72c))
* **ui:** add graph hub/path and live activity client ([4aacc2e](https://github.com/ivo-toby/postgram/commit/4aacc2e6c9e7a9c0188be1dae7245dbac6f798b4))
* **ui:** scope admin API keys to tags ([22d5812](https://github.com/ivo-toby/postgram/commit/22d581217c3bef0b1ff37443ef27558fc6ccc617))
* **ui:** show live activity receipts and pulse touched nodes ([2a37c23](https://github.com/ivo-toby/postgram/commit/2a37c2359569f0b23aefe16bbd60768765695a2c))
* **ui:** turn the graph view into an interactive HUD ([c26e75d](https://github.com/ivo-toby/postgram/commit/c26e75de5f2d8f05cfa0ad2fc34ced978802aa5b))

### Bug Fixes

* **ui:** keep the live graph correct and tidy up review findings ([c1b5a0d](https://github.com/ivo-toby/postgram/commit/c1b5a0d81e0602c9d87c04a7a1886130bd6916fb))

## [1.42.0](https://github.com/ivo-toby/postgram/compare/cli-v1.41.2...cli-v1.42.0) (2027-01-01)

### Features

* add graph hubs/path, live activity SSE, and API-key tag scoping ([63314ff](https://github.com/ivo-toby/postgram/commit/63314ffe2aa93c5e5bc887c63daf8c53fd21fc48))

### Bug Fixes

* **activity:** scope the feed and end streams that should stop ([cf21c85](https://github.com/ivo-toby/postgram/commit/cf21c85fe7347158b6878a3988203b428b5733f8))
* **auth:** enforce the tag limit on every path ([a0fccb6](https://github.com/ivo-toby/postgram/commit/a0fccb6bc24a363efcf25c10f1c94fd46eeee424))

### Performance Improvements

* speed up graph hubs and shortest path ([3ac164d](https://github.com/ivo-toby/postgram/commit/3ac164daadbb2e334e39f36679079a350a068e4f))

## [1.41.2](https://github.com/ivo-toby/postgram/compare/cli-v1.41.1...cli-v1.41.2) (2026-11-12)

### Bug Fixes

* **skill:** quote SKILL.md description so the frontmatter is valid YAML ([b65f85e](https://github.com/ivo-toby/postgram/commit/b65f85e3889b18f90f90581fec7bdf233bc7597d))

## [1.41.1](https://github.com/ivo-toby/postgram/compare/cli-v1.41.0...cli-v1.41.1) (2026-11-05)

### Bug Fixes

* **ui:** never cache a missing asset for a year ([569f102](https://github.com/ivo-toby/postgram/commit/569f102f19f79245ab3d6ec11cf2e8303c653ea5))
* **ui:** stop browsers from keeping an old index.html after a deploy ([b57eaff](https://github.com/ivo-toby/postgram/commit/b57eaff965c7346c40dbf8a1bdb16f56e3bbadbe))

## [1.41.0](https://github.com/ivo-toby/postgram/compare/cli-v1.40.1...cli-v1.41.0) (2026-11-05)

### Features

* **ui:** add the read-only Where page and its tab ([bd49f59](https://github.com/ivo-toby/postgram/commit/bd49f5949ae3110d9d35ad059ec6d89cc3716ce3))
* **ui:** add the where types, resume rendering and the useWhere hook ([85f7ffe](https://github.com/ivo-toby/postgram/commit/85f7ffebdd3ca6d86d79dc1f1aa681c417458510))
* **ui:** make the Where page easier to read ([d4f63cb](https://github.com/ivo-toby/postgram/commit/d4f63cb2fe7b1309bfff91b443c5daba51bc3dab))
* **ui:** show the Where page as swimlanes per project ([2635fa0](https://github.com/ivo-toby/postgram/commit/2635fa03765d50edd24884544988a29b1d686118))

## [1.40.1](https://github.com/ivo-toby/postgram/compare/cli-v1.40.0...cli-v1.40.1) (2026-11-05)

### Bug Fixes

* **api:** reject a non-UUID entity id as VALIDATION instead of INTERNAL ([6652ef0](https://github.com/ivo-toby/postgram/commit/6652ef0f705a27f035ec50858e3e711210f8fc45))
* **tasks:** keep features out of task lists ([9996d6c](https://github.com/ivo-toby/postgram/commit/9996d6c880821e2c79a61f6e9abff74ec28c0967))
* **tracking:** do not register directories outside git ([0b5b5e4](https://github.com/ivo-toby/postgram/commit/0b5b5e40cca714e6bdb9c45904a4284cd81d9304))
* **tracking:** offer and link only open features in pgm scan ([af17454](https://github.com/ivo-toby/postgram/commit/af17454f63b5bdd4714797d6c0375772de1749a9))
* **tracking:** require a feature id in feature done and feature sync ([83bf889](https://github.com/ivo-toby/postgram/commit/83bf88971bc1ecf92a26392511c1d86e11642754))

## [1.40.0](https://github.com/ivo-toby/postgram/compare/cli-v1.39.0...cli-v1.40.0) (2026-11-05)

### Features

* **tracking:** add ignore_paths to ~/.pgmrc and honour it in pgm here ([7accfc0](https://github.com/ivo-toby/postgram/commit/7accfc07728f4b6a2b065c36bd17f41ce828b9c5))
* **tracking:** add pgm feature done and pgm feature sync ([9aa1bea](https://github.com/ivo-toby/postgram/commit/9aa1bea7a68fc549c6ef5306ec7e740782c3fc54))
* **tracking:** add pgm scan --json and --apply, fail cleanly without a terminal ([e55e26d](https://github.com/ivo-toby/postgram/commit/e55e26d27aba85736f4058629aaf1d6c923dec18))
* **tracking:** add pgm workspace prune ([5a2755a](https://github.com/ivo-toby/postgram/commit/5a2755a1b8b0b1005109d75e9b7510199f10e769))
* **tracking:** add pgm worktree rm ([0b67a9d](https://github.com/ivo-toby/postgram/commit/0b67a9d1b6075e54708193e33579d2443758f4bf))
* **tracking:** compact pgm where per feature with --expand and tail-preserving paths ([b826abc](https://github.com/ivo-toby/postgram/commit/b826abcaa130141aa11e8ba790dca8751a7728cd))
* **workspaces:** add workspace delete endpoint and MCP tool ([3906ed5](https://github.com/ivo-toby/postgram/commit/3906ed559baecf00dc86fbe68800c833c49afcad))

## [1.39.0](https://github.com/ivo-toby/postgram/compare/cli-v1.38.3...cli-v1.39.0) (2026-11-04)

### Features

* **cli:** add pgm here, pgm hooks and the pi extension ([f5e9a3b](https://github.com/ivo-toby/postgram/commit/f5e9a3b868dee56edbaa4ffbaea46446296788af))
* **cli:** add pgm where, feature, machine, repo, worktree and scan ([ca90f10](https://github.com/ivo-toby/postgram/commit/ca90f103ffe22b89de9e0362767129f2d7f648fb))
* **cli:** add the tracking config, API client and local git helpers ([6510201](https://github.com/ivo-toby/postgram/commit/651020159941da54e920f2f533562160c004f398))
* **cli:** wire the tracking commands into pgm ([d9fe69c](https://github.com/ivo-toby/postgram/commit/d9fe69c9fa1bf1d6d6a58241d6956d51790a76b5))
* **config:** add WORKSPACE_DORMANT_AFTER_DAYS ([1bfb32d](https://github.com/ivo-toby/postgram/commit/1bfb32dd5d348f02aceac83699dda74587697d7a))
* **features:** add feature stage and pull request rules ([b115dfd](https://github.com/ivo-toby/postgram/commit/b115dfdceedd660af053a725c9149f20ca29ec5d))
* **features:** attach pull requests and derive the stage ([3dd9ce5](https://github.com/ivo-toby/postgram/commit/3dd9ce5486a57cba75c744b12f3bcd3e33e3ced9))
* **features:** create features, resolve feature ids and store repository settings ([76cd901](https://github.com/ivo-toby/postgram/commit/76cd9012e3be838c975db1ede3d3b77e6cfbed36))
* **features:** set a feature stage by hand ([cd97e0d](https://github.com/ivo-toby/postgram/commit/cd97e0d0dfe41c0a82e8a90aecab3df282aed602))
* **mcp:** add workspace, feature and where tools ([0a4cb08](https://github.com/ivo-toby/postgram/commit/0a4cb088368642549a4725e437191145d55e2b4c))
* **rest:** add workspace, machine, feature and where routes ([c3c0384](https://github.com/ivo-toby/postgram/commit/c3c0384d905e907617c2fe26611debdce9f4bbdf))
* **server:** register the where API and pass the dormancy setting ([81bfff1](https://github.com/ivo-toby/postgram/commit/81bfff1133117615ddad5748a0faaa90fdfd081f))
* **tasks:** normalize feature metadata in createTask and updateTask ([d327617](https://github.com/ivo-toby/postgram/commit/d3276173085325167dcea05e86a264485af601f5))
* **where:** list, look up and update workspaces and build the where views ([eda7041](https://github.com/ivo-toby/postgram/commit/eda70419a25c223384e19369fc5144e1d2a33aca))
* **workspaces:** add the reportWorkspace transaction ([653cab2](https://github.com/ivo-toby/postgram/commit/653cab28a55c88eab3bf6f0be3fe99576554ef86))
* **workspaces:** add workspace tracking schema and row types ([3c8b59f](https://github.com/ivo-toby/postgram/commit/3c8b59ffe4bb72117132060578ca860b01be06e5))
* **workspaces:** normalize git remotes to host/owner/repo ([03e1353](https://github.com/ivo-toby/postgram/commit/03e13538562eec2c941d39f3119bcbd2029a7ed6))
* **workspaces:** project workspace rows into the report view ([fb3eae7](https://github.com/ivo-toby/postgram/commit/fb3eae7a6693b5b23ec381ff5a767d74af78414b))
* **workspaces:** store agent sessions and apply the reboot rule ([ffd27e0](https://github.com/ivo-toby/postgram/commit/ffd27e0763b07997fc242ad2f12bfb5b89bd141b))
* **workspaces:** store machines, workspaces and feature links ([9bc4dee](https://github.com/ivo-toby/postgram/commit/9bc4dee95d94d65bc9beb1646693cd67198d7bf5))
* **workspaces:** validate workspace report input ([4cd5756](https://github.com/ivo-toby/postgram/commit/4cd575618ad5d3c6ae19e60aa3388be7c193972b))

## [1.38.3](https://github.com/ivo-toby/postgram/compare/cli-v1.38.2...cli-v1.38.3) (2026-11-02)

### Bug Fixes

* **db:** handle idle and checked-out pg client errors to prevent unhandled crash ([#115](https://github.com/ivo-toby/postgram/issues/115)) ([197c451](https://github.com/ivo-toby/postgram/commit/197c4517b5c8b671e40d83702640a22249744ac2))

## [1.38.2](https://github.com/ivo-toby/postgram/compare/cli-v1.38.1...cli-v1.38.2) (2026-10-31)

### Bug Fixes

* **enrichment:** don't re-queue graph extraction on re-embed of unchanged content ([#121](https://github.com/ivo-toby/postgram/issues/121)) ([0364ddc](https://github.com/ivo-toby/postgram/commit/0364ddc5bd2665bc11bf7e488c73517476cdc394)), closes [#120](https://github.com/ivo-toby/postgram/issues/120)

## [1.38.1](https://github.com/ivo-toby/postgram/compare/cli-v1.38.0...cli-v1.38.1) (2026-10-31)

### Bug Fixes

* **llm:** normalize JSON schemas for OpenAI strict structured outputs ([#118](https://github.com/ivo-toby/postgram/issues/118)) ([58fc7c7](https://github.com/ivo-toby/postgram/commit/58fc7c70fd5e352f3a7c9d13d4d20d778272be32))

## [1.38.0](https://github.com/ivo-toby/postgram/compare/cli-v1.37.3...cli-v1.38.0) (2026-10-31)

### Features

* support Mistral-style OpenAI-compatible providers ([#119](https://github.com/ivo-toby/postgram/issues/119)) ([c8f5997](https://github.com/ivo-toby/postgram/commit/c8f5997b55fc9c42447a748dfb959dc368f169f3))

## [1.37.3](https://github.com/ivo-toby/postgram/compare/cli-v1.37.2...cli-v1.37.3) (2026-10-14)

### Bug Fixes

* retrieve keyword candidates with chunk rank fusion [[#114](https://github.com/ivo-toby/postgram/issues/114)] ([#116](https://github.com/ivo-toby/postgram/issues/116)) ([f027e8a](https://github.com/ivo-toby/postgram/commit/f027e8ad3da2db8d084b41b5dafed7d3a84d76b9))

## [Unreleased]

### Changed

* **search:** Scores now use relative RRF values, typically about `0.008`–`0.033`,
  and can shift when vector or keyword branch membership and ranks change.
  `--threshold` is a cosine similarity floor rather than a fused-score
  threshold; below-floor keyword matches require at least half of the retained
  distinct query terms, rounded up. Existing stored thresholds may return looser
  results, so retune clients during migration.

## [1.37.2](https://github.com/ivo-toby/postgram/compare/cli-v1.37.1...cli-v1.37.2) (2026-10-08)

### Bug Fixes

* **chunking:** never split surrogate pairs or emit lone surrogates ([#110](https://github.com/ivo-toby/postgram/issues/110)) ([a81d4aa](https://github.com/ivo-toby/postgram/commit/a81d4aaf5dd9d953799820b7d3a928c38144cead))

## [1.37.1](https://github.com/ivo-toby/postgram/compare/cli-v1.37.0...cli-v1.37.1) (2026-09-03)

### Bug Fixes

* **skill:** remove personal identifiers ([7924b77](https://github.com/ivo-toby/postgram/commit/7924b77e992c3f444cc40c784250a4ba3cb3f6c4))

## [1.37.0](https://github.com/ivo-toby/postgram/compare/cli-v1.36.1...cli-v1.37.0) (2026-09-02)

### Features

* make search retrieval chunk-first [] ([#106](https://github.com/ivo-toby/postgram/issues/106)) ([8f0a2d1](https://github.com/ivo-toby/postgram/commit/8f0a2d16a8d1dca9384a6ac7342e84a0cd1517ef))

## [1.36.1](https://github.com/ivo-toby/postgram/compare/cli-v1.36.0...cli-v1.36.1) (2026-09-02)

### Performance Improvements

* reduce search latency [] ([#105](https://github.com/ivo-toby/postgram/issues/105)) ([813826d](https://github.com/ivo-toby/postgram/commit/813826d0d2e4d301b36cb7293a77c669a8d1aed4))

## [1.36.0](https://github.com/ivo-toby/postgram/compare/cli-v1.35.1...cli-v1.36.0) (2026-07-26)

### Features

* **perf:** cache query embeddings instead of racing them ([#102](https://github.com/ivo-toby/postgram/issues/102)) ([194e730](https://github.com/ivo-toby/postgram/commit/194e73088560ca094337579b8b31503d8caf08f9))

## [1.35.1](https://github.com/ivo-toby/postgram/compare/cli-v1.35.0...cli-v1.35.1) (2026-07-15)

### Bug Fixes

* **admin:** repair container config workflow ([#101](https://github.com/ivo-toby/postgram/issues/101)) ([9678404](https://github.com/ivo-toby/postgram/commit/967840455cb1ed7a13eb6df8b78cc0a0958e789e))

## [1.35.0](https://github.com/ivo-toby/postgram/compare/cli-v1.34.1...cli-v1.35.0) (2026-07-12)

### Features

* publish Postgram to MCP Registry ([#99](https://github.com/ivo-toby/postgram/issues/99)) ([ceb09d2](https://github.com/ivo-toby/postgram/commit/ceb09d243281eeda19694c86ea35030d4ae6921d))

## [1.34.1](https://github.com/ivo-toby/postgram/compare/cli-v1.34.0...cli-v1.34.1) (2026-07-10)

### Bug Fixes

* **admin-pass:** docker external postgres bootstrap ([#96](https://github.com/ivo-toby/postgram/issues/96)) ([ca03c8e](https://github.com/ivo-toby/postgram/commit/ca03c8e123582a76f490ef0fea9b86626e54999c))

## [1.34.0](https://github.com/ivo-toby/postgram/compare/cli-v1.33.3...cli-v1.34.0) (2026-07-10)

### Features

* safe admin configuration frontend ([#94](https://github.com/ivo-toby/postgram/issues/94)) ([28f11cd](https://github.com/ivo-toby/postgram/commit/28f11cdf7037246078e4c4376b3ddd14f1b5636d))

## [1.33.3](https://github.com/ivo-toby/postgram/compare/cli-v1.33.2...cli-v1.33.3) (2026-06-17)

### Bug Fixes

* **extraction:** reject overclaimed relation shapes ([f0c8755](https://github.com/ivo-toby/postgram/commit/f0c87559d6ed707e42d36aacd2f1ca47af08c984))

## [1.33.2](https://github.com/ivo-toby/postgram/compare/cli-v1.33.1...cli-v1.33.2) (2026-06-17)

### Bug Fixes

* **extraction:** reject incompatible edge targets ([937cccc](https://github.com/ivo-toby/postgram/commit/937cccc97f6fafcefbb8cb6a54db4c2dfda60538))

## [1.33.1](https://github.com/ivo-toby/postgram/compare/cli-v1.33.0...cli-v1.33.1) (2026-06-17)

### Bug Fixes

* **extraction:** reject unsupported relations ([87be042](https://github.com/ivo-toby/postgram/commit/87be0427531cf5ad12d32163fcac07c826f48ce2))

## [1.33.0](https://github.com/ivo-toby/postgram/compare/cli-v1.32.1...cli-v1.33.0) (2026-06-17)

### Features

* apply durable memory grooming ([#75](https://github.com/ivo-toby/postgram/issues/75)) ([eca2d2a](https://github.com/ivo-toby/postgram/commit/eca2d2a8f88695a1c84d862093ec4342d027571b))

## [1.32.1](https://github.com/ivo-toby/postgram/compare/cli-v1.32.0...cli-v1.32.1) (2026-06-14)

### Bug Fixes

* Fix MCP input coercion ([#69](https://github.com/ivo-toby/postgram/issues/69)) ([cc67afe](https://github.com/ivo-toby/postgram/commit/cc67afe9d9df44991b197dd76b28be9735740b2a))

## [1.32.0](https://github.com/ivo-toby/postgram/compare/cli-v1.31.0...cli-v1.32.0) (2026-06-09)

### Features

* **ui:** add bulk task transitions ([46a84f9](https://github.com/ivo-toby/postgram/commit/46a84f9904de7fc768a6108a985676cffa539a64))
* **ui:** add direct task status actions ([383be74](https://github.com/ivo-toby/postgram/commit/383be74d12207d9397a5c8851660c7665dd2d5d5))
* **ui:** add focused task editing drawer ([ba3f380](https://github.com/ivo-toby/postgram/commit/ba3f380ac59fb3525adbfbe55dba337e35d579b0))
* **ui:** add GTD task model helpers ([1407c6f](https://github.com/ivo-toby/postgram/commit/1407c6f97a7da8ca6bcd4cd829ce549bf09405f7))
* **ui:** add responsive tasks navigation ([314c362](https://github.com/ivo-toby/postgram/commit/314c3626ce746b684219ac0cc0c52113a9f8ab84))
* **ui:** add task API helpers ([d947f36](https://github.com/ivo-toby/postgram/commit/d947f36ca50f6cf092302d6b94fcb3599ab07f12))
* **ui:** render GTD task board ([c5e57c9](https://github.com/ivo-toby/postgram/commit/c5e57c92238714e2124ef14c61ba923004d9d74e))

## [1.31.0](https://github.com/ivo-toby/postgram/compare/cli-v1.30.1...cli-v1.31.0) (2026-06-07)

### Features

* **cli:** add version flag ([#64](https://github.com/ivo-toby/postgram/issues/64)) ([6117de6](https://github.com/ivo-toby/postgram/commit/6117de6e36eb18c2399982111eb500eef360597b))

## [1.30.1](https://github.com/ivo-toby/postgram/compare/cli-v1.30.0...cli-v1.30.1) (2026-06-07)

### Bug Fixes

* **cli:** satisfy duration parser build typing ([#59](https://github.com/ivo-toby/postgram/issues/59)) ([eaa674a](https://github.com/ivo-toby/postgram/commit/eaa674a18a7c450bb96505def862b659b9e2e047))

## [1.30.0](https://github.com/ivo-toby/postgram/compare/cli-v1.29.0...cli-v1.30.0) (2026-06-07)

### Features

* optimize MCP and CLI output formats for agent consumption (dense output and toonformat output) ([df0f644](https://github.com/ivo-toby/postgram/commit/df0f644e50c86135159ea16f49633183c46528a5))

## [1.29.0](https://github.com/ivo-toby/postgram/compare/cli-v1.28.1...cli-v1.29.0) (2026-06-02)

### Features

* **bin:** add codex-local-postgram and pgm-local scripts for environment management ([fce0343](https://github.com/ivo-toby/postgram/commit/fce03437f3a1e4aac25103fc79f112d017e3ee77))

## [1.28.1](https://github.com/ivo-toby/postgram/compare/cli-v1.28.0...cli-v1.28.1) (2026-05-31)

### Bug Fixes

* **cli:** trigger trusted publishing release ([fc80699](https://github.com/ivo-toby/postgram/commit/fc806998ff95a5c3f1e1fb62fc13e50f546a4350))

## [1.28.0](https://github.com/ivo-toby/postgram/compare/cli-v1.27.0...cli-v1.28.0) (2026-05-31)

### Features

* add skip extraction flag ([fcd82e2](https://github.com/ivo-toby/postgram/commit/fcd82e287127490b51e8f0a488f206a0baa643a8))

## [1.27.0](https://github.com/ivo-toby/postgram/compare/cli-v1.26.0...cli-v1.27.0) (2026-05-31)

### Features

* **auth:** add stable client identity to API keys ([4961f08](https://github.com/ivo-toby/postgram/commit/4961f081a83a4964f0bd6d97c97e4cd5c4cc7e81))
* **cli:** expose session context memory commands ([2f0b5ce](https://github.com/ivo-toby/postgram/commit/2f0b5ce6087cf30e02d9b1facd7d050a16e39974))
* **enrichment:** skip graph extraction for session context ([ee9d023](https://github.com/ivo-toby/postgram/commit/ee9d02365e5c61217919ad3b3198d6342e976b10))
* **mcp:** add scoped session context memory ([9bc8077](https://github.com/ivo-toby/postgram/commit/9bc8077d2c1f7db49356dc972510f4c0743f9a17))
* **memory:** add session context grooming preview ([fa5dff9](https://github.com/ivo-toby/postgram/commit/fa5dff9496fe35b9d7e86ee922d56eafff0a1544))
* **memory:** add session context role helpers ([4ead826](https://github.com/ivo-toby/postgram/commit/4ead8268d8233560264a27004c9e3c756af38c9f))
* **memory:** promote session context through groomer ([7053551](https://github.com/ivo-toby/postgram/commit/705355143127087cf052a0ff3f31de803072b312))

### Bug Fixes

* **memory:** enforce session context grooming boundaries ([f027e0f](https://github.com/ivo-toby/postgram/commit/f027e0f3c64ddc925f08b86c8f6c5d41e4313036))

## [1.26.0](https://github.com/ivo-toby/postgram/compare/cli-v1.25.1...cli-v1.26.0) (2026-05-31)

### Features

* support openai-compatible extraction ([018f945](https://github.com/ivo-toby/postgram/commit/018f9459f2de10d1755d86da35c4fa1af420633b))

### Bug Fixes

* bootstrap clean embedding configuration ([2af9168](https://github.com/ivo-toby/postgram/commit/2af9168922db6bc6ae19b0af456eb31eaff131b6))
* pass extraction base url through compose ([de10d0f](https://github.com/ivo-toby/postgram/commit/de10d0fed3c08edfba2c2f559cf6c23e8adcf88f))

## [1.25.1](https://github.com/ivo-toby/postgram/compare/cli-v1.25.0...cli-v1.25.1) (2026-05-07)

### Bug Fixes

* **extraction:** omit temperature for OpenAI reasoning models ([b5b17a3](https://github.com/ivo-toby/postgram/commit/b5b17a322b4dfd949da4637640200aede44c23eb))
* **extraction:** only forward reasoning_effort to OpenAI reasoning models ([90f0a17](https://github.com/ivo-toby/postgram/commit/90f0a17960d563a4653a8d2bc4faa1ffa820625f))

## [1.25.0](https://github.com/ivo-toby/postgram/compare/cli-v1.24.0...cli-v1.25.0) (2026-05-06)

### Features

* **extraction:** semantic neighbor linking pass ([c7d69a8](https://github.com/ivo-toby/postgram/commit/c7d69a8114706004ea5c77b26ad1f89aefe7cc69))

### Bug Fixes

* **extraction:** address P1/P2 review issues ([d9ad038](https://github.com/ivo-toby/postgram/commit/d9ad038f4a2f540e3869e8e865b03e2c8fdfc9d4))
* **extraction:** lower semantic-neighbor default threshold to 0.65 ([db4cd93](https://github.com/ivo-toby/postgram/commit/db4cd93d9aff659cc2ba2011ec027c88256e477d))
* **extraction:** lower semantic-neighbor default threshold to 0.70 and add --dry-run ([2aa11dc](https://github.com/ivo-toby/postgram/commit/2aa11dcd670220637e68edb3ee652e1effaf462a))
* **ui:** guard against duplicate directed edges in graph view ([10477d3](https://github.com/ivo-toby/postgram/commit/10477d3f5dfae9176fdcf632f425d0c80c79ffd3))

## [1.24.0](https://github.com/ivo-toby/postgram/compare/cli-v1.23.0...cli-v1.24.0) (2026-05-05)

### Features

* **admin:** add --no-edges-only flag, sql command, and fix Anthropic max_tokens ([d7b3db6](https://github.com/ivo-toby/postgram/commit/d7b3db6ec1651144298e3b160bfa6c1c3eb482ea))

## [1.23.0](https://github.com/ivo-toby/postgram/compare/cli-v1.22.0...cli-v1.23.0) (2026-05-05)

### Features

* **docker-compose:** add EXTRACTION_DEBUG_LOG environment variable for enhanced logging control ([547c5c8](https://github.com/ivo-toby/postgram/commit/547c5c8cb8992089f5a4f729caeafe1ee98c9eef))

## [1.22.0](https://github.com/ivo-toby/postgram/compare/cli-v1.21.0...cli-v1.22.0) (2026-05-05)

### Features

* **ui:** add copy UUID button to sidebar and search results ([15a1521](https://github.com/ivo-toby/postgram/commit/15a1521d7bb5fcee22f23d36b307d8ba70114c3b))

## [1.21.0](https://github.com/ivo-toby/postgram/compare/cli-v1.20.0...cli-v1.21.0) (2026-05-05)

### Features

* **admin:** add purge command to permanently delete archived entities ([1c4d98f](https://github.com/ivo-toby/postgram/commit/1c4d98f1d8fc35ffe7327f0f7266d78acffbbb93))
* **cli:** add --include-archived flag to list, search, and task list commands ([830eb8a](https://github.com/ivo-toby/postgram/commit/830eb8aa5a931160d4f9905181b364de0b07e830))
* **entity-service:** exclude archived entities by default in listEntities ([9414d51](https://github.com/ivo-toby/postgram/commit/9414d515f0c0a34fd047e7a5d19e67565c721ca9))
* **mcp:** add include_archived param to search and task_list tools ([ac44715](https://github.com/ivo-toby/postgram/commit/ac447150818e38ec5a63ec388aac7382110a0084))
* **rest:** add include_archived param to list and search endpoints ([b6da76a](https://github.com/ivo-toby/postgram/commit/b6da76af1ec384f339854d2d182708888f00ea57))
* **search-service:** exclude archived entities by default in searchEntities ([c267b43](https://github.com/ivo-toby/postgram/commit/c267b43127df90fd26d348fc7449b9997b965fba))
* **task-service:** exclude archived tasks by default in listTasks ([3889bc8](https://github.com/ivo-toby/postgram/commit/3889bc8a90fc3d80625a6ff45494b07e53d8200e))
* **ui:** exclude archived entities by default, add Show archived toggle ([9a489bc](https://github.com/ivo-toby/postgram/commit/9a489bcb85b6363591f68aa18aeafa789319aaa8))

### Bug Fixes

* **admin:** strengthen parseDuration bounds check, export for testability, add --older-than test ([b5d1663](https://github.com/ivo-toby/postgram/commit/b5d166314d3c5ed6300acb44d77bb26cba0d0140))
* **services:** explicit status='archived' filter implicitly opts in to includeArchived ([08d07db](https://github.com/ivo-toby/postgram/commit/08d07db6631590970fed7a0620ec3efd017f8c5c))
* **test:** assert softDeleteEntity result in archived exclusion tests ([6af67fe](https://github.com/ivo-toby/postgram/commit/6af67fe439e2017be524f637608c8d65ff9f2261))
* **ui:** remove misleading include_archived: false from ProjectorPage listEntities call ([4c11e45](https://github.com/ivo-toby/postgram/commit/4c11e458f1600d41762b05da04511e3cd767d94b))

## [1.20.0](https://github.com/ivo-toby/postgram/compare/cli-v1.19.0...cli-v1.20.0) (2026-05-01)

### Features

* **cli:** finer reextract control + new improve-graph command ([#31](https://github.com/ivo-toby/postgram/issues/31)) ([7439d03](https://github.com/ivo-toby/postgram/commit/7439d03b653f35730f17cf6bc90de47061c9d68e))
* **extraction:** gated debug logging for extraction decisions ([#31](https://github.com/ivo-toby/postgram/issues/31)) ([82b6f9c](https://github.com/ivo-toby/postgram/commit/82b6f9c6ca4fbf9a92e1795fe88318333786ccfb))
* **extraction:** improve-graph runs through worker with per-entity model override ([#31](https://github.com/ivo-toby/postgram/issues/31)) ([e3599e8](https://github.com/ivo-toby/postgram/commit/e3599e8595ab47badc23a2297a1daa0ab568ffbc))

### Bug Fixes

* **extraction:** improve graph extraction quality ([#31](https://github.com/ivo-toby/postgram/issues/31)) ([804e297](https://github.com/ivo-toby/postgram/commit/804e2979129c36159967a6fa1e3fec0ec0fd4f67))

## [1.19.0](https://github.com/ivo-toby/postgram/compare/cli-v1.18.0...cli-v1.19.0) (2026-04-27)

### Features

* **extensions/firefox:** add web-ext sign + lint scripts ([11975e8](https://github.com/ivo-toby/postgram/commit/11975e8b0784daae95b75774b9b6d64f83b095a4))
* **extensions:** add Chrome and Firefox web clippers ([487dbe7](https://github.com/ivo-toby/postgram/commit/487dbe771d3fd8867c045b36cccf21b5976d3dcd))

### Bug Fixes

* **extensions/firefox:** make sign/lint scripts work without npm install ([e781cbc](https://github.com/ivo-toby/postgram/commit/e781cbcbe3b0e2a5f64d43108b8c3fdc910ec1a8))
* **extensions/firefox:** raise strict_min_version to 140.0 ([0d2b56c](https://github.com/ivo-toby/postgram/commit/0d2b56c83750ef074a408b3f167f37e558fad539))
* **extensions:** drop port from match patterns + Firefox AMO compliance ([7bea897](https://github.com/ivo-toby/postgram/commit/7bea89728dfb9befa175d38d36b72f85a19d665a))
* **extensions:** strip header/footer/aside, not just `header footer` ([0b843e1](https://github.com/ivo-toby/postgram/commit/0b843e17f2e1bb1a557d5d2a7c7bcffa820bc527))

## [1.18.0](https://github.com/ivo-toby/postgram/compare/cli-v1.17.1...cli-v1.18.0) (2026-04-27)

### Features

* add --show-skipped to reextract for guardrail visibility ([e295b8f](https://github.com/ivo-toby/postgram/commit/e295b8f20a839de689c7dc40b82c1fcd93c4180b))

## [1.17.1](https://github.com/ivo-toby/postgram/compare/cli-v1.17.0...cli-v1.17.1) (2026-04-26)

### Bug Fixes

* forward EXTRACTION_REASONING_EFFORT to validate-edges command ([fc15ca8](https://github.com/ivo-toby/postgram/commit/fc15ca83a372d6a986ed23ab59a19cb8c7f543af)), closes [#28](https://github.com/ivo-toby/postgram/issues/28)

## [1.17.0](https://github.com/ivo-toby/postgram/compare/cli-v1.16.1...cli-v1.17.0) (2026-04-26)

### Features

* add EXTRACTION_REASONING_EFFORT for OpenAI-style reasoning models ([20d344e](https://github.com/ivo-toby/postgram/commit/20d344ee1efe98aa3c6b97144c5ea6d2c8e74f11))

## [1.16.1](https://github.com/ivo-toby/postgram/compare/cli-v1.16.0...cli-v1.16.1) (2026-04-26)

### Bug Fixes

* pass LLM_REQUEST_TIMEOUT_MS through to mcp-server container ([cd1ab1d](https://github.com/ivo-toby/postgram/commit/cd1ab1da9b1865d91e1b52608a43bb4dab016d01))

## [1.16.0](https://github.com/ivo-toby/postgram/compare/cli-v1.15.0...cli-v1.16.0) (2026-04-26)

### Features

* **extraction:** semantic target matching replaces ILIKE ([d0d2dac](https://github.com/ivo-toby/postgram/commit/d0d2dac5118d02f938bb549c1a538815d6856db9))

## [1.15.0](https://github.com/ivo-toby/postgram/compare/cli-v1.14.0...cli-v1.15.0) (2026-04-24)

### Features

* **sync:** add ignore-file support (.pgmignore, .noindex) ([f7eeade](https://github.com/ivo-toby/postgram/commit/f7eeade745d09fcaa371ed35e23974e372fb52e9))

### Bug Fixes

* **tests:** make resolvePgmConfig tests env-independent ([e019c98](https://github.com/ivo-toby/postgram/commit/e019c987e94cd63d228ca2f03b1f92f9d1c3657e))

## [1.14.0](https://github.com/ivo-toby/postgram/compare/cli-v1.13.0...cli-v1.14.0) (2026-04-24)

### Features

* **pgm-admin:** add --only-failed to reextract and reembed ([727e7c6](https://github.com/ivo-toby/postgram/commit/727e7c6fb8f9f085c307b4d44d9ddccf49baa805))

## [1.13.0](https://github.com/ivo-toby/postgram/compare/cli-v1.12.0...cli-v1.13.0) (2026-04-23)

### Features

* **extraction-service:** enhance LLM caller to accept an optional schema parameter for structured outputs ([0cdd604](https://github.com/ivo-toby/postgram/commit/0cdd604d3dcedb0c40be2797398e3fe9e973e573))
* **ui:** add favicon and wire postgram logo into the web UI ([7b87d84](https://github.com/ivo-toby/postgram/commit/7b87d84f99045665c2547c880865261a47faa4e2))

### Bug Fixes

* **extraction:** require target_type in structured-output schema ([45cfd16](https://github.com/ivo-toby/postgram/commit/45cfd1690ae5aedd85d279db27c0615d6d13d6f8))

## [1.12.0](https://github.com/ivo-toby/postgram/compare/cli-v1.11.0...cli-v1.12.0) (2026-04-23)

### Features

* **extraction:** EXTRACTION_DISABLE_THINKING env + ollama think:false ([70ac069](https://github.com/ivo-toby/postgram/commit/70ac0698971bcb6a46dd5a6b281992b6ffc53354))

## [1.11.0](https://github.com/ivo-toby/postgram/compare/cli-v1.10.0...cli-v1.11.0) (2026-04-23)

### Features

* **web-ui:** WYSIWYG editor, resizable sidebars, projector/graph UX fixes ([a7fed8c](https://github.com/ivo-toby/postgram/commit/a7fed8c2b154334f013eb30bbfdf0b86cf447e25))

## [1.10.0](https://github.com/ivo-toby/postgram/compare/cli-v1.9.0...cli-v1.10.0) (2026-04-23)

### Features

* **projector:** add 3D embedding projector page ([92f5a64](https://github.com/ivo-toby/postgram/commit/92f5a64e5d78ec17d8ee453b944d74a306c5839c))
* **ui:** shared entityTitle helper; projector shows embedding data ([08ded89](https://github.com/ivo-toby/postgram/commit/08ded898ab2d4e8a760f84ed13b94bed2aeeff10))
* **web-ui:** search-as-editor with WYSIWYG markdown, task metadata, advanced linking ([37a471e](https://github.com/ivo-toby/postgram/commit/37a471e4db1a56b02a5a3819793914f059a95658))

### Bug Fixes

* **projector:** clicks on points now select reliably ([5a217a6](https://github.com/ivo-toby/postgram/commit/5a217a667c7d41d7fb30e1f218475a8923cf988a))
* **projector:** detect taps at the DOM wrapper so OrbitControls can't eat them ([105db43](https://github.com/ivo-toby/postgram/commit/105db43c603639e41ba7382e54100e2d7e60b35c))
* **projector:** tap detection works on desktop + landscape ([e0954e6](https://github.com/ivo-toby/postgram/commit/e0954e65239693bd03bf3e2660f865f3ad1517e2))
* **projector:** usable hover + real titles + full entity viewer ([b6f4f1e](https://github.com/ivo-toby/postgram/commit/b6f4f1e52675a02392081284a135b15053d11a43))
* **web-ui:** hide archived entities from graph and recover sidebar load ([645d35d](https://github.com/ivo-toby/postgram/commit/645d35d405fd2d244f2afabb6a8c535f46151829))

## [1.9.0](https://github.com/ivo-toby/postgram/compare/cli-v1.8.0...cli-v1.9.0) (2026-04-22)

### Features

* **extraction:** graph maintenance + error visibility + auto-create ([32f5930](https://github.com/ivo-toby/postgram/commit/32f5930276fc61f39a2c55bc2aa16e28d4b5478c))

### Bug Fixes

* **extraction:** exclude auto-created entities from extraction queue ([c94e6b9](https://github.com/ivo-toby/postgram/commit/c94e6b9e0cbee5c1c0efb9c2b44c2af7e090e1f6))
* **review:** address P1 + P2 Codex feedback on dce88e3 ([a07765d](https://github.com/ivo-toby/postgram/commit/a07765d3597d50b59a563bdb52f3df097d548579))
* **review:** address P1 + P2 Codex feedback on PR [#17](https://github.com/ivo-toby/postgram/issues/17) ([89262b3](https://github.com/ivo-toby/postgram/commit/89262b35eda3c2d1ba95b1e24b083e005bb04dd8))
* **review:** address remaining Codex P1s on PR [#17](https://github.com/ivo-toby/postgram/issues/17) ([dce88e3](https://github.com/ivo-toby/postgram/commit/dce88e331bb2ad85cd20403ddac209cef46c692c))

## [1.8.0](https://github.com/ivo-toby/postgram/compare/cli-v1.7.0...cli-v1.8.0) (2026-04-21)

### Features

* **docs:** update README to reflect new sync API endpoints and usage ([d85593f](https://github.com/ivo-toby/postgram/commit/d85593f2e54c822d69d456b312f322b5fb0dd0d7))

## [1.7.0](https://github.com/ivo-toby/postgram/compare/cli-v1.6.0...cli-v1.7.0) (2026-04-21)

### Features

* **semantic-layout:** implement 2D semantic layout mode ([90b3fac](https://github.com/ivo-toby/postgram/commit/90b3fac51703a375091e5078de30f7eb22b9d591))

### Bug Fixes

* **embeddings:** switch endpoint from GET to POST to avoid 414 ([d43a95f](https://github.com/ivo-toby/postgram/commit/d43a95fe099327aacac5f2bf153a88c1829a2c40))

## [1.6.0](https://github.com/ivo-toby/postgram/compare/cli-v1.5.0...cli-v1.6.0) (2026-04-21)

### Features

* **web-ui:** add advanced search page as default view ([0b227ae](https://github.com/ivo-toby/postgram/commit/0b227ae65ec1ced1b9860189e14cdb6bf6084844))
* **web-ui:** drag neighbours along kinetically when pulling a node ([a42ec88](https://github.com/ivo-toby/postgram/commit/a42ec88dcc328861922dce96218062bddc21739d))
* **web-ui:** lazy-load search results with infinite scroll ([cfb7e5b](https://github.com/ivo-toby/postgram/commit/cfb7e5b0a638ce31fc010fdedb0e3074a0363927))

### Bug Fixes

* **web-ui:** navigate to fetched entities from search detail; zoom in more ([68f6f08](https://github.com/ivo-toby/postgram/commit/68f6f0804e795d8532f9bd87668d6a92fb4e7470))

## [1.5.0](https://github.com/ivo-toby/postgram/compare/cli-v1.4.0...cli-v1.5.0) (2026-04-20)

### Features

* **web-ui:** add auth gate with LoginScreen and localStorage key storage ([08dce3b](https://github.com/ivo-toby/postgram/commit/08dce3ba46a5c92c01655044ebf5c96d1e808299))
* **web-ui:** add Docker + nginx packaging, add postgram-ui service to compose ([7a43c40](https://github.com/ivo-toby/postgram/commit/7a43c4080b2e435163f95efa41ebc23c7a5d9041))
* **web-ui:** add entity actions — add note, link, delete ([002b16b](https://github.com/ivo-toby/postgram/commit/002b16b89811ad64f99489d498833e4ea68ebb9c))
* **web-ui:** add entity detail panel with markdown, inline edit, edge list ([5c1f3a8](https://github.com/ivo-toby/postgram/commit/5c1f3a81626ef0cca81143174cf282626c849b4e))
* **web-ui:** add graphology graph model and node style helpers ([2be8127](https://github.com/ivo-toby/postgram/commit/2be8127b74c21c919b689010fcc9f2ff4c288eb6))
* **web-ui:** add layout shell with TopBar, LeftPanel, RightPanel, MainLayout and useApi hook ([6ebad63](https://github.com/ivo-toby/postgram/commit/6ebad63df5d22fbf0cc4703c7e8c9d4c0778f491))
* **web-ui:** add layout switching — ForceAtlas2, radial, hierarchy ([c149515](https://github.com/ivo-toby/postgram/commit/c149515d17401791cf44e11e9e9bf44728ad4c4b))
* **web-ui:** add queue status polling and StatusWidget ([b0c3c5d](https://github.com/ivo-toby/postgram/commit/b0c3c5d502e2844cb6a3ccbdce7a23a7d4ed7e09))
* **web-ui:** add redraw button and zoom-to-node on search result click ([0430f90](https://github.com/ivo-toby/postgram/commit/0430f9069065373a70d7e3f887070bfdd1c0bd3f))
* **web-ui:** add search, entity filters, relation chips, depth slider ([2d9aa57](https://github.com/ivo-toby/postgram/commit/2d9aa57a2e9c6be5b8688b3ee659b7787b04f914))
* **web-ui:** add Sigma.js graph canvas with entity loading ([e1c43f6](https://github.com/ivo-toby/postgram/commit/e1c43f6f91bfdc3b5b159785e38177891b15f8bf))
* **web-ui:** add typed API client and shared types ([c9ab9d4](https://github.com/ivo-toby/postgram/commit/c9ab9d44527bb494717a8c55217e747e90a2b106))
* **web-ui:** disable hierarchy for large graphs, markdown previews, edge names, draggable nodes ([ebc2634](https://github.com/ivo-toby/postgram/commit/ebc2634de62d2781bc0d6d5d2ae4789af6f8619d))
* **web-ui:** scaffold Vite + React 19 + Tailwind project ([a068218](https://github.com/ivo-toby/postgram/commit/a06821874fea98fd1c8f46b6ca43c25237812079))

### Bug Fixes

* **docker:** change default host port to 3101 to avoid conflict with existing MCP container ([2d0ab6b](https://github.com/ivo-toby/postgram/commit/2d0ab6b4b1dd95060fded7a7daf0f0aea53536c0))
* **docker:** revert service rename back to mcp-server to avoid duplicate extraction containers ([45af4be](https://github.com/ivo-toby/postgram/commit/45af4be2718d11c350e743a8cbd1bacbffb44229))
* **web-ui:** add .dockerignore, fix port binding, improve nginx proxy headers ([8466a9b](https://github.com/ivo-toby/postgram/commit/8466a9bb8d5b8ffea0e0cfcf7f30380c51970826))
* **web-ui:** fix event listener leak, expand lock, loading state, draft reset, edge navigation ([344752a](https://github.com/ivo-toby/postgram/commit/344752a72c62a39bc5ca716f91f2d871c7c49da2))
* **web-ui:** fix vite config types, exclude ui from root tsconfig ([9ff6210](https://github.com/ivo-toby/postgram/commit/9ff621048afd6a97ef82be7e6d7df7772a85b2b3))
* **web-ui:** install @tailwindcss/typography so prose classes actually render markdown ([dc41e17](https://github.com/ivo-toby/postgram/commit/dc41e171e92e9f9def34c946766af9fd8164bd48))
* **web-ui:** remove unused EntityType, throw on non-JSON responses ([f26fbc2](https://github.com/ivo-toby/postgram/commit/f26fbc27650a307eb0e752b584dc076be16a8f88))
* **web-ui:** use entityType attribute instead of type to avoid Sigma renderer conflict ([7dd5d27](https://github.com/ivo-toby/postgram/commit/7dd5d27777b34cea9bffebdbfce4831ff389fd50))
* **web-ui:** use SyntheticEvent instead of deprecated FormEvent ([b774e5a](https://github.com/ivo-toby/postgram/commit/b774e5a9c138e48532a9bae6fd4f898fea25b0e5))

## [1.4.0](https://github.com/ivo-toby/postgram/compare/cli-v1.3.0...cli-v1.4.0) (2026-04-20)

### Features

* **cli:** add --expand-graph flag to pgm search for knowledge graph traversal ([685638f](https://github.com/ivo-toby/postgram/commit/685638fa24653646933e42672c46200023993e65))

### Bug Fixes

* **cli:** narrow related entity type to match actual wire shape ([1c9a723](https://github.com/ivo-toby/postgram/commit/1c9a72327958676cb45603a727d99b7be5c3dd7a))

## [1.3.0](https://github.com/ivo-toby/postgram/compare/cli-v1.2.0...cli-v1.3.0) (2026-04-20)

### Features

* **mcp:** add queue tool to MCP server ([e7172e9](https://github.com/ivo-toby/postgram/commit/e7172e9c298e3b55b812d2536f520bc990583619))
* **pgm:** add queue command to pgm CLI via REST API ([67647fc](https://github.com/ivo-toby/postgram/commit/67647fcc5f275873380af804f544930fc49ba722))

## [1.2.0](https://github.com/ivo-toby/postgram/compare/cli-v1.1.0...cli-v1.2.0) (2026-04-20)

### Features

* **admin:** add pgm-admin queue command for enrichment/extraction visibility ([e016786](https://github.com/ivo-toby/postgram/commit/e01678617c4aafa9aeba46f71a07820133fcc566))
* **db/pool.ts:** add connection pool configuration options for timeout and max connections to enhance database performance ([4006ddc](https://github.com/ivo-toby/postgram/commit/4006ddc19ec80279fb0e88ca1df132f285775d40))

### Bug Fixes

* replace setInterval with sequential worker loop to prevent pool exhaustion ([7bc1099](https://github.com/ivo-toby/postgram/commit/7bc10992e2f8b79b92e6d8d50e72f851e0bc45c4))
* **search:** cap DB result set to prevent OOM on large corpora ([6665693](https://github.com/ivo-toby/postgram/commit/66656933c2edb61df96fefb0f0dae2aafb3e90c1))

## [1.1.0](https://github.com/ivo-toby/postgram/compare/cli-v1.0.6...cli-v1.1.0) (2026-04-19)

### Features

* **mcp:** replace deprecated SSE transport with Streamable HTTP ([6156b72](https://github.com/ivo-toby/postgram/commit/6156b72d8f75e075bce61b640115861281876f11))

## [1.0.6](https://github.com/ivo-toby/postgram/compare/cli-v1.0.5...cli-v1.0.6) (2026-04-19)

### Bug Fixes

* package issues ([c842a85](https://github.com/ivo-toby/postgram/commit/c842a85924e1e561b971a5af5a7f08b242cad3e2))

## [1.0.5](https://github.com/ivo-toby/postgram/compare/cli-v1.0.4...cli-v1.0.5) (2026-04-19)

### Bug Fixes

* **cli:** use dedicated build tsconfig so tests are not compiled into dist ([182fd94](https://github.com/ivo-toby/postgram/commit/182fd949dd4bc4a254192109ebbb4711adfb6da1))

## [1.0.4](https://github.com/ivo-toby/postgram/compare/cli-v1.0.3...cli-v1.0.4) (2026-04-19)

### Bug Fixes

* **cli:** exclude test output from published package ([33fb722](https://github.com/ivo-toby/postgram/commit/33fb722421dd5364acd5c07ce18b42f64d8d54ce))

## [1.0.3](https://github.com/ivo-toby/postgram/compare/cli-v1.0.2...cli-v1.0.3) (2026-04-19)

### Bug Fixes

* **ci:** switch to NPM_TOKEN for reliable publishing ([7133a30](https://github.com/ivo-toby/postgram/commit/7133a302ba5f70c96e2eba69c5c3fb9748966627))

## [1.0.2](https://github.com/ivo-toby/postgram/compare/cli-v1.0.1...cli-v1.0.2) (2026-04-19)

### Bug Fixes

* **ci:** remove registry-url from setup-node to unblock OIDC npm publish ([036b27e](https://github.com/ivo-toby/postgram/commit/036b27e147be3023c4b0bacb9b333f810748d36f))

## [1.0.1](https://github.com/ivo-toby/postgram/compare/cli-v1.0.0...cli-v1.0.1) (2026-04-19)

### Bug Fixes

* **cli:** simplify release rules so conventional commits actually fire ([60a309e](https://github.com/ivo-toby/postgram/commit/60a309e16b363a3d85572aa5dec6043e880f33b5))
* **cli:** trigger first CI-driven release ([e379823](https://github.com/ivo-toby/postgram/commit/e37982358befe42854414916d1933511b60cf13e))

## 1.0.0 (2026-04-19)

### Features

* add async enrichment and semantic search ([f674bec](https://github.com/ivo-toby/postgram/commit/f674bec64e8e864150d8a5fd84a6169620902e44))
* add audit logging and stabilize test fixtures ([0e06285](https://github.com/ivo-toby/postgram/commit/0e062852cf97bbcc88198666aa3ed7579537c842))
* add database migrations and API key auth foundation ([47c41b0](https://github.com/ivo-toby/postgram/commit/47c41b0e3b9997d46e712e0e46ae989f3a455967))
* add document_sources table for sync tracking ([0f59353](https://github.com/ivo-toby/postgram/commit/0f59353b0de8fe4f6a99c7d3ada1c49108a5b169))
* add edge REST endpoints, MCP tools, and CLI commands ([06b849b](https://github.com/ivo-toby/postgram/commit/06b849b0b1cd8da04a139ba58c5bd49f7507b0c8))
* add edges table, extraction_status, and extraction config ([a8390cf](https://github.com/ivo-toby/postgram/commit/a8390cfdd68620a96da6d3e6465cda69977bd570))
* add entity service and REST CRUD routes ([c125b45](https://github.com/ivo-toby/postgram/commit/c125b45bdb7bf263c531486db3a46db6d7f841ea))
* add error primitives and structured health responses ([53533eb](https://github.com/ivo-toby/postgram/commit/53533eb7997e41d9f90a7613d0d71f3c297b1431))
* add expand_graph option to search for 1-hop graph neighbors ([cbc55cf](https://github.com/ivo-toby/postgram/commit/cbc55cf477ef3779be1035c6b3c8db0c9f0cea8a))
* add HTTP error handling and auth middleware ([4961f82](https://github.com/ivo-toby/postgram/commit/4961f829aa9f038d9e11ff9796d656f6ce677c13))
* add LLM provider abstraction (OpenAI, Anthropic, Ollama) and update README ([3d6c69b](https://github.com/ivo-toby/postgram/commit/3d6c69b2d8c9b2d71df752bde2e2f8bb20087ed0))
* add MCP transport and runtime validation support ([bc03855](https://github.com/ivo-toby/postgram/commit/bc03855153d19bca5e044acdbb5235ba1334d803))
* add migration for tsvector column and enrichment_attempts ([e17c250](https://github.com/ivo-toby/postgram/commit/e17c250171022179a5b8709e5e3fcb34da736495))
* add Ollama Cloud API key support ([135e508](https://github.com/ivo-toby/postgram/commit/135e5088d7e4b61decf42524230d2598dd4b6918))
* add pgm list command for listing entities ([0886cdb](https://github.com/ivo-toby/postgram/commit/0886cdbeb28874dcd636330f433d3241c308a615))
* add pgm sync command for local directory sync ([36a17aa](https://github.com/ivo-toby/postgram/commit/36a17aa3e984116dc65c5df68664b3888a308892))
* add pgm-admin reembed command ([f52a869](https://github.com/ivo-toby/postgram/commit/f52a8694683b42b8700c85ebe56fd9c3ee11abb0))
* add REST endpoints and MCP tools for document sync ([af8a097](https://github.com/ivo-toby/postgram/commit/af8a09769fb968975dd6d004fd3022901ba93ae1))
* add talon migration slice ([c3f7e5e](https://github.com/ivo-toby/postgram/commit/c3f7e5e2bfe186fbc815a5c28105bd08816e3ba2))
* add task service and REST endpoints ([a24dcc5](https://github.com/ivo-toby/postgram/commit/a24dcc5d98f21a6c813abd50b1845c64efc3c72d))
* **client.ts:** add owner property to StoredEntityResponse type for better entity management ([455fe6e](https://github.com/ivo-toby/postgram/commit/455fe6ea6cfe8d600107c79f81bc3ac3a3aaf508))
* **embeddings:** add Ollama provider with independent host + dimension migration ([4ba3c39](https://github.com/ivo-toby/postgram/commit/4ba3c39c853305a3b67d6556523c6c85b0850c0d))
* **embeddings:** add Ollama provider with independent host + dimension migration ([87164aa](https://github.com/ivo-toby/postgram/commit/87164aa99cd3128a0967ea2a466e9565bb6fab16))
* enrichment worker retries failed entities with backoff ([2e340ba](https://github.com/ivo-toby/postgram/commit/2e340ba0ef276c79f5acfdfd57044d2d1d248043))
* extract pgm CLI as standalone @postgram/cli npm package ([1eb2921](https://github.com/ivo-toby/postgram/commit/1eb29219763a8f50581bf4d60867546462dfd062))
* **findings.md:** add review findings document to capture issues and recommendations from the audit ([3423ddf](https://github.com/ivo-toby/postgram/commit/3423ddfe3cada86ba378ade2d90501e9f2ff36d6))
* hybrid BM25+vector search with scoring functions ([8989505](https://github.com/ivo-toby/postgram/commit/89895056130c5630655463b8f0cfb0f0f2410dcb))
* implement edge service with CRUD and graph traversal ([714f121](https://github.com/ivo-toby/postgram/commit/714f12116e8c542f1cbc1c6b37bc26e769f540e9))
* implement LLM extraction service with entity matching ([622c4eb](https://github.com/ivo-toby/postgram/commit/622c4ebe27e71f69a26dbca65129113afe951178))
* implement sync service with manifest comparison ([eb1fc79](https://github.com/ivo-toby/postgram/commit/eb1fc7935922f7869e84c727b2ff11270014c57c))
* **package:** add bin entry for pgm CLI tool to enable command line usage ([3ef5a25](https://github.com/ivo-toby/postgram/commit/3ef5a256804e8a28f8f2ca107cadbbeb25dd20b6))
* update packagelock and trigger release ([e8e13f9](https://github.com/ivo-toby/postgram/commit/e8e13f954c3b83451e9c2f8b1a15610546ac25d9))
* validate embedding service on startup ([31096b2](https://github.com/ivo-toby/postgram/commit/31096b21f8a507f8ec07d94d3faa3ead6b665b9f))
* wire LLM extraction into enrichment worker ([870cd18](https://github.com/ivo-toby/postgram/commit/870cd1803096206baf16fbf036338c79a9de24ad))

### Bug Fixes

* add undefined to optional property types for exactOptionalPropertyTypes ([aa9a358](https://github.com/ivo-toby/postgram/commit/aa9a358571c125252358226bd3c371a00156f87f))
* address PR review findings ([f4bd49e](https://github.com/ivo-toby/postgram/commit/f4bd49eb22261dd6acd491a4b6a60334524146eb))
* address round-2 review — confidence validation, batched graph expansion, auth types, entity matching order ([c48a085](https://github.com/ivo-toby/postgram/commit/c48a085b7812ad13e1a244791e9e512eac77b94a))
* **compose:** forward EMBEDDING_* and EXTRACTION_* env vars to mcp-server ([5789709](https://github.com/ivo-toby/postgram/commit/57897099ddfeb9617dca05b9da53c7ba20eeca17))
* enforce auth on edge operations, snake_case responses, input validation ([eb62b58](https://github.com/ivo-toby/postgram/commit/eb62b589334586aeeb7e93067e0e8f5847d5ab46))
* **enrichment-worker:** use advisory locks for extraction to avoid FK deadlock ([b34b49a](https://github.com/ivo-toby/postgram/commit/b34b49a40a387794abea3980bebf4f2d73551ea0))
* ExtractionOptions callLlm type for exactOptionalPropertyTypes ([a0d8e47](https://github.com/ivo-toby/postgram/commit/a0d8e47d69595224db66da1274dcf92ef886412c))
* filter edges by visible endpoints, handle OpenAI JSON object wrapper ([8cea79c](https://github.com/ivo-toby/postgram/commit/8cea79c815133d070db97b61bfeaac18e93924a9))
* fix package.json ([4512e68](https://github.com/ivo-toby/postgram/commit/4512e68cf278ff6fd4681945d09c6d6cb07faab7))
* **llm-provider:** accept OpenAI-shape responses from llama.cpp's /api/chat ([1d7004c](https://github.com/ivo-toby/postgram/commit/1d7004cbd58a42bac6a3955d8dcb2e01faa27e33))
* **llm-provider:** add request timeout + disable Qwen3 thinking for Ollama ([6be37ec](https://github.com/ivo-toby/postgram/commit/6be37ec1f6c26d089c65d4ed13a630fc9de859c3))
* per-provider model defaults and JSON mode enforcement ([62e3054](https://github.com/ivo-toby/postgram/commit/62e30543078878ba98a75172e3b204b3a06e4497))
* recursive CTE graph traversal, type safety, ILIKE escaping, client types ([616f80a](https://github.com/ivo-toby/postgram/commit/616f80a328cf711698a2f2c15606368bba407479))
* resolve lint errors in sync tests ([1ef4397](https://github.com/ivo-toby/postgram/commit/1ef439784118aaa662d8d03ee4c950beecfd04d2))
* update contract tests for BM25 fallback behavior ([045d7c6](https://github.com/ivo-toby/postgram/commit/045d7c692d8f1a72e211d0e1ae59065e74780ea7))
* use Promise.resolve instead of async for mockLlm lint ([0fea02c](https://github.com/ivo-toby/postgram/commit/0fea02c6f42e717bde37917218f429f5dd17abac))
* wrap parseJsonObject SyntaxError and warn on insecure ~/.pgmrc permissions ([096e68c](https://github.com/ivo-toby/postgram/commit/096e68c56f1489f4f05757f7a9d2f9a86a9fa768))
