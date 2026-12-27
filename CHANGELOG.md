Versions after 2.25.4 are not listed here. A release only sets a tag, see [all versions](https://github.com/lenneTech/deploy.party/tags) and [the changes since 2.25.4](https://github.com/lenneTech/deploy.party/compare/v2.25.4...main).

## [2.25.4](https://github.com/lenneTech/deploy.party/compare/v2.25.3...v2.25.4) (2026-12-26)


### Bug Fixes

* **backup:** keep starting when a stored cron expression is invalid ([15fcc5f](https://github.com/lenneTech/deploy.party/commit/15fcc5f1c1eff7a4c58845df4c39536888d7807d))
* **backup:** list the stored backups once instead of after every save ([c68efb6](https://github.com/lenneTech/deploy.party/commit/c68efb62f1fa4dda271e26aa022bbd89f38d193e))
* **backup:** offer existing backups for restore before the first successful run ([c6a9bd2](https://github.com/lenneTech/deploy.party/commit/c6a9bd2b6e8da109224220d2f5037997b277af49))
* **backup:** refuse an active volume backup without a path ([c79facd](https://github.com/lenneTech/deploy.party/commit/c79facd1967ebebf0ad2e83336b304da3fb4cd7e))
* **backup:** start the schedule of a new backup and date only successful runs ([4c0c966](https://github.com/lenneTech/deploy.party/commit/4c0c966a8647b04c67a817db0e8417e2fbe84b70))
* **backup:** start with the right type and keep what is typed while saving ([eccb7ef](https://github.com/lenneTech/deploy.party/commit/eccb7efc1d211dc0d78e680a0f2e3f105faead0c))

## [2.25.3](https://github.com/lenneTech/deploy.party/compare/v2.25.2...v2.25.3) (2026-12-26)


### Bug Fixes

* **terminal:** end the shell in the container when the terminal closes ([057e802](https://github.com/lenneTech/deploy.party/commit/057e802f88a75fba3a1072eb83165b2cc34af7f2))

## [2.25.2](https://github.com/lenneTech/deploy.party/compare/v2.25.1...v2.25.2) (2026-12-25)


### Bug Fixes

* **install:** current Traefik, MongoDB and Redis for new installations ([ddf0058](https://github.com/lenneTech/deploy.party/commit/ddf0058c624fbb7edf0c36f4e1cbfb6ee3095ca4))
* **install:** wait for the containers to start ([9d8b67b](https://github.com/lenneTech/deploy.party/commit/9d8b67b984f1050a4c4e689029ecdfd98ee20860))
* log output display ([3d3cc75](https://github.com/lenneTech/deploy.party/commit/3d3cc7572680dad21af0eaf19a084324b92d09a3))
* quieter startup ([d796f09](https://github.com/lenneTech/deploy.party/commit/d796f090a61da1a2c849196260a151daf25cda15))
* run reconfigure.sh and update.sh from any directory ([8f33ff6](https://github.com/lenneTech/deploy.party/commit/8f33ff62cabf152ea5ca38e36349843c6450da36))

## [2.25.1](https://github.com/lenneTech/deploy.party/compare/v2.25.0...v2.25.1) (2026-12-24)


### Bug Fixes

* **services:** keep Directus credentials when its env was emptied ([1b3ef2c](https://github.com/lenneTech/deploy.party/commit/1b3ef2ceb4c40269bbe14de7328ef40d84d51424))
* **services:** random start passwords for new services ([8729506](https://github.com/lenneTech/deploy.party/commit/87295062159929ac2a19e5e8a731da2af493e7bc))

# [2.25.0](https://github.com/lenneTech/deploy.party/compare/v2.24.1...v2.25.0) (2026-12-24)


### Bug Fixes

* **backup:** fail incomplete backups and restore in the background ([1cc987b](https://github.com/lenneTech/deploy.party/commit/1cc987b1d173f2542e4b001b9877ae924401751f))
* **backup:** notice stalled downloads, skipped runs and missing services ([b734aa2](https://github.com/lenneTech/deploy.party/commit/b734aa25d9550878cad4a0cd1fb980e14951c808))
* **backup:** upload backups from the API instead of the container ([fea278c](https://github.com/lenneTech/deploy.party/commit/fea278c6bd90a2403164051eba4b019f6090b580))
* **database:** keep the login on import and let older applications find new databases ([3ea216e](https://github.com/lenneTech/deploy.party/commit/3ea216eda73b4376f192248753571f60cb8f062d))
* **plausible:** install 3.2.2 by default and keep registration closed ([1fafe88](https://github.com/lenneTech/deploy.party/commit/1fafe88571a8bcfbc5dbebb53e79d1ad5240da19))


### Features

* **database:** copy the MongoDB connection string with the login ([24b7b3c](https://github.com/lenneTech/deploy.party/commit/24b7b3ccc6190ea3fcf2dc0494ba2e2631a80936))
* **database:** give new MongoDB containers a login and use it for backups ([9b5e73e](https://github.com/lenneTech/deploy.party/commit/9b5e73edba20ffd1f188e1067a914679d3858ee6))
* **network:** give every project its own network and keep new databases in it ([b3fffe9](https://github.com/lenneTech/deploy.party/commit/b3fffe999e8c48b5b66be337e93cb1a209512035))

## [2.24.1](https://github.com/lenneTech/deploy.party/compare/v2.24.0...v2.24.1) (2026-12-23)


### Bug Fixes

* **backup:** restore Directus backups without losing the database ([#22](https://github.com/lenneTech/deploy.party/issues/22)) ([1ee858d](https://github.com/lenneTech/deploy.party/commit/1ee858d5d51359fc67174f02cbd5a72a71728cfb))

# [2.24.0](https://github.com/lenneTech/deploy.party/compare/v2.23.2...v2.24.0) (2026-12-23)


### Features

* **backup:** encrypt backups before the upload ([#21](https://github.com/lenneTech/deploy.party/issues/21)) ([ad07e13](https://github.com/lenneTech/deploy.party/commit/ad07e1344ec519683987b9f444d96a799fd91c6c))

## [2.23.2](https://github.com/lenneTech/deploy.party/compare/v2.23.1...v2.23.2) (2026-12-23)


### Bug Fixes

* **security:** restrict secret fields and account roles ([a191434](https://github.com/lenneTech/deploy.party/commit/a1914343c577e9acb256e56e6b29988c9914e1e7))

## [2.23.1](https://github.com/lenneTech/deploy.party/compare/v2.23.0...v2.23.1) (2026-12-20)


### Bug Fixes

* **security:** end the session on logout ([77e3510](https://github.com/lenneTech/deploy.party/commit/77e3510353dd627e0d218f121286634d8b508e14))
* **security:** verify the terminal token and require ADMIN ([096d395](https://github.com/lenneTech/deploy.party/commit/096d395f9a8c226059e205f7c59053fd0739cdf7))

# [2.23.0](https://github.com/lenneTech/deploy.party/compare/v2.22.1...v2.23.0) (2026-12-20)


### Features

* **api-key:** scoped read-only API key for inventory tools ([#17](https://github.com/lenneTech/deploy.party/issues/17)) ([8395add](https://github.com/lenneTech/deploy.party/commit/8395addc74f32dfad6d9cd16f9d56f30caccfea3))

## [2.22.1](https://github.com/lenneTech/deploy.party/compare/v2.22.0...v2.22.1) (2026-12-19)


### Bug Fixes

* **security:** keep the template download for owner and maintainer ([7b336f9](https://github.com/lenneTech/deploy.party/commit/7b336f91779cff37a942260f8a5402d31db0b338))
* **security:** require ADMIN on the project and backup REST routes ([dd33996](https://github.com/lenneTech/deploy.party/commit/dd339965720c78eb2016dc785430dbcaad2fe80f))

# [2.22.0](https://github.com/lenneTech/deploy.party/compare/v2.21.5...v2.22.0) (2026-12-15)


### Bug Fixes

* **docker:** run api and app on Node 22.24.0 (security release) ([18a1f0c](https://github.com/lenneTech/deploy.party/commit/18a1f0c153d47c18ccf58d99cce5d397c0f680f3))


### Features

* **source:** clone from Git servers that only allow SSH ([6bff0ca](https://github.com/lenneTech/deploy.party/commit/6bff0ca294c655b80234cd5f337642ff4ad9e178))

## [2.21.5](https://github.com/lenneTech/deploy.party/compare/v2.21.4...v2.21.5) (2026-12-01)


### Bug Fixes

* **docker:** install docker-cli-buildx so compose builds keep using BuildKit ([7be7543](https://github.com/lenneTech/deploy.party/commit/7be7543ba9183f247805cbe8938da9975504fe89)), closes [#1](https://github.com/lenneTech/deploy.party/issues/1)

## [2.21.4](https://github.com/lenneTech/deploy.party/compare/v2.21.3...v2.21.4) (2026-12-01)


### Bug Fixes

* **docker:** run api and app on Node 22.23.5 instead of Node 21 (EOL) ([6b78e0d](https://github.com/lenneTech/deploy.party/commit/6b78e0d938f9002284213d2837640bbb891f022a))

## [2.21.3](https://github.com/lenneTech/deploy.party/compare/v2.21.2...v2.21.3) (2026-11-26)


### Bug Fixes

* **backup:** clean up /tmp after backups and keep the archive when the S3 upload fails (DEV-4397) ([#14](https://github.com/lenneTech/deploy.party/issues/14)) ([7c162fc](https://github.com/lenneTech/deploy.party/commit/7c162fc0cc693e0735e63852d957371c62796f01))

## [2.21.2](https://github.com/lenneTech/deploy.party/compare/v2.21.1...v2.21.2) (2026-11-07)


### Bug Fixes

* **security:** docker commands without a shell, internal port only from the host, Swagger off ([df09966](https://github.com/lenneTech/deploy.party/commit/df09966ac31ae71f391c85ac163681c05192db5b))

## [2.21.1](https://github.com/lenneTech/deploy.party/compare/v2.21.0...v2.21.1) (2026-11-07)


### Bug Fixes

* **deploy:** default healthcheck for NODE, rollback for CUSTOM composes (DEV-4068) ([d553ed1](https://github.com/lenneTech/deploy.party/commit/d553ed1e1160a18e352e13f342bb635bf6b6210c))
* **deploy:** do not show a crash loop as deployed and healthy (DEV-4068) ([0cf3db3](https://github.com/lenneTech/deploy.party/commit/0cf3db386adb6745c2b8758a4b552b00fa51da4f))
* **deploy:** fail the build when the new version does not come up (DEV-4068) ([f305f9f](https://github.com/lenneTech/deploy.party/commit/f305f9f793ca4b9510e211eb9c2e1a053eb0be8a))
* **deploy:** write build files from the container settings on every build (DEV-4068) ([e8a5f7c](https://github.com/lenneTech/deploy.party/commit/e8a5f7c487a540c1ff91d45fc78804fae27ac15d))
* **security:** clone without a shell, reject unsafe branch and tag names (DEV-4081) ([e3f2fa6](https://github.com/lenneTech/deploy.party/commit/e3f2fa6f6c353d1df1d43aaf0731bb937ddbfce9))
* **security:** registry on localhost, no clone token in images (DEV-4027) ([ea9560a](https://github.com/lenneTech/deploy.party/commit/ea9560a6f81640a2e35e6a008ffdb2ab48d02a10))
* **webhook:** build only for requests with the secret of the source (DEV-4068) ([88a9b11](https://github.com/lenneTech/deploy.party/commit/88a9b1117957a8bba843870df7f8ae492b13e459))

# [2.21.0](https://github.com/lenneTech/deploy.party/compare/v2.20.0...v2.21.0) (2026-07-06)


### Bug Fixes

* **directus:** create extensions folder before deploy so Swarm doesn't reject ([9b76b03](https://github.com/lenneTech/deploy.party/commit/9b76b0318810a93d30392e7a99006ea217bca670))


### Features

* **directus:** mount per-project extensions folder into Directus service ([84def3f](https://github.com/lenneTech/deploy.party/commit/84def3f5580af9b696f2467a2400b2ad2fc2ac22))

# [2.20.0](https://github.com/lenneTech/deploy.party/compare/v2.19.5...v2.20.0) (2026-03-03)


### Features

* expose env field in migration API container details ([825913d](https://github.com/lenneTech/deploy.party/commit/825913d2b4d1561862e5252a1792a823ae7b5fa0))

## [2.19.5](https://github.com/lenneTech/deploy.party/compare/v2.19.4...v2.19.5) (2026-03-03)


### Bug Fixes

* add RegistryModule and SourceModule to InternalMigrationModule ([a258d7b](https://github.com/lenneTech/deploy.party/commit/a258d7b286fe80a5cb56c782daed24ae4419ba04))

## [2.19.4](https://github.com/lenneTech/deploy.party/compare/v2.19.3...v2.19.4) (2026-03-03)


### Bug Fixes

* allow Docker bridge IPs in LocalhostGuard ([c3c0418](https://github.com/lenneTech/deploy.party/commit/c3c0418e1fe61f166c8b40f684e9a6849b5968b3))

## [2.19.3](https://github.com/lenneTech/deploy.party/compare/v2.19.2...v2.19.3) (2026-03-03)


### Bug Fixes

* make migration API reachable from host in Docker Swarm ([3843347](https://github.com/lenneTech/deploy.party/commit/384334769959a25f486f257cbc2202024e52e435))

## [2.19.2](https://github.com/lenneTech/deploy.party/compare/v2.19.1...v2.19.2) (2026-03-03)


### Bug Fixes

* expose internal migration API port 9090 on localhost ([8df07c1](https://github.com/lenneTech/deploy.party/commit/8df07c11ba9c1f4acce6ed6ebcae1e51cd532f5c))

## [2.19.1](https://github.com/lenneTech/deploy.party/compare/v2.19.0...v2.19.1) (2026-03-03)


### Bug Fixes

* add GraphQL scalars to InternalMigrationModule ([a9c7197](https://github.com/lenneTech/deploy.party/commit/a9c71977b0b85493b4243b15e3a9fb4e92f80cd4))

# [2.19.0](https://github.com/lenneTech/deploy.party/compare/v2.18.0...v2.19.0) (2026-03-03)


### Features

* add internal migration API for TurboOps integration ([bb5c867](https://github.com/lenneTech/deploy.party/commit/bb5c86708a8249dab8ef6e125f3b6a1642de2284))

# [2.18.0](https://github.com/lenneTech/deploy.party/compare/v2.17.0...v2.18.0) (2026-01-15)


### Features

* add adminerDefaultServer field to ServiceForm for Adminer type ([1f448c5](https://github.com/lenneTech/deploy.party/commit/1f448c5a5efd8b59cf26edc569097a4fb95272a7))

# [2.17.0](https://github.com/lenneTech/deploy.party/compare/v2.16.0...v2.17.0) (2026-01-15)


### Features

* **ServiceForm:** add support for additional networks input ([7fac10e](https://github.com/lenneTech/deploy.party/commit/7fac10e9b2dbb83902f51638a56955a47804d790))

# [2.16.0](https://github.com/lenneTech/deploy.party/compare/v2.15.0...v2.16.0) (2026-01-15)


### Features

* add support for CHouse UI in Docker service and UI ([77ff4b7](https://github.com/lenneTech/deploy.party/commit/77ff4b7d0b890597317c668273ea87dd9fbf18ed))

# [2.15.0](https://github.com/lenneTech/deploy.party/compare/v2.14.0...v2.15.0) (2026-01-14)


### Features

* add ClickHouse UI support in Docker service and UI ([0e17dd2](https://github.com/lenneTech/deploy.party/commit/0e17dd275ea5cf633274f2277c5165c0d3df63ff))

# [2.14.0](https://github.com/lenneTech/deploy.party/compare/v2.13.0...v2.14.0) (2025-12-11)


### Features

* add passHostHeader property to Container model and input ([5b8edc2](https://github.com/lenneTech/deploy.party/commit/5b8edc23c1e41de74878dabd1acbfa13574e292a))

# [2.13.0](https://github.com/lenneTech/deploy.party/compare/v2.12.1...v2.13.0) (2025-12-05)


### Features

* remove minio s3 ([a49a454](https://github.com/lenneTech/deploy.party/commit/a49a454a69055c1eebef1a978b2a1dc22d07e116))

## [2.12.1](https://github.com/lenneTech/deploy.party/compare/v2.12.0...v2.12.1) (2025-12-01)


### Bug Fixes

* enable metrics endpoint ([0757e1b](https://github.com/lenneTech/deploy.party/commit/0757e1ba6e9d252983e25582782fe1b3d3871247))

# [2.12.0](https://github.com/lenneTech/deploy.party/compare/v2.11.5...v2.12.0) (2025-11-28)


### Features

* add metrics enabled for traefik ([e66d7e5](https://github.com/lenneTech/deploy.party/commit/e66d7e50d21482e818b2636cf2da00e31e383531))

## [2.11.5](https://github.com/lenneTech/deploy.party/compare/v2.11.4...v2.11.5) (2025-11-28)


### Bug Fixes

* fix ([014aa7a](https://github.com/lenneTech/deploy.party/commit/014aa7a7c197bf346c06a3cfa5abc0fcc8067e03))

## [2.11.4](https://github.com/lenneTech/deploy.party/compare/v2.11.3...v2.11.4) (2025-11-28)


### Bug Fixes

* fix plausible service ([ab7a1d7](https://github.com/lenneTech/deploy.party/commit/ab7a1d7225b45132bf3d75bf445aae26ad9f2528))

## [2.11.3](https://github.com/lenneTech/deploy.party/compare/v2.11.2...v2.11.3) (2025-11-28)


### Bug Fixes

* fix plausible service ([e0314c6](https://github.com/lenneTech/deploy.party/commit/e0314c60ede6a99b0af409d6c6fe84e0ae9aa951))

## [2.11.2](https://github.com/lenneTech/deploy.party/compare/v2.11.1...v2.11.2) (2025-11-28)


### Bug Fixes

* fix plausible service ([17744fb](https://github.com/lenneTech/deploy.party/commit/17744fbacfcee8fe40b76f541be2952ac8f1317d))

## [2.11.1](https://github.com/lenneTech/deploy.party/compare/v2.11.0...v2.11.1) (2025-11-28)


### Bug Fixes

* fix plausible service ([4a5c974](https://github.com/lenneTech/deploy.party/commit/4a5c974932f7a82dc3d4e2585196723e5ce93f0f))

# [2.11.0](https://github.com/lenneTech/deploy.party/compare/v2.10.1...v2.11.0) (2025-11-28)


### Features

* add plausible service ([a5981c3](https://github.com/lenneTech/deploy.party/commit/a5981c3da29e6cf508ad8a76c6aa61ad80d18d37))

## [2.10.1](https://github.com/lenneTech/deploy.party/compare/v2.10.0...v2.10.1) (2025-11-26)


### Bug Fixes

* optimize data fetching and skeleton loading states ([baa906c](https://github.com/lenneTech/deploy.party/commit/baa906caae5c3fbfbb1e67ab00986cef8a72e829))

# [2.10.0](https://github.com/lenneTech/deploy.party/compare/v2.9.1...v2.10.0) (2025-11-26)


### Features

* add skeleton loading states to improve perceived performance ([700b6d6](https://github.com/lenneTech/deploy.party/commit/700b6d6f10d846dc2f8a8f9cb46be417a51d6934))

## [2.9.1](https://github.com/lenneTech/deploy.party/compare/v2.9.0...v2.9.1) (2025-11-26)


### Bug Fixes

* simplify loader composable and integrate with GitHub/GitLab ([461e19f](https://github.com/lenneTech/deploy.party/commit/461e19f12f97f93e8dc134199a4751abb1734968))

# [2.9.0](https://github.com/lenneTech/deploy.party/compare/v2.8.0...v2.9.0) (2025-11-26)


### Features

* simplify GitHub/GitLab composables and enhance loader with request tracking ([d949977](https://github.com/lenneTech/deploy.party/commit/d9499773ef33068f0977260531d557ff920579e8))

# [2.8.0](https://github.com/lenneTech/deploy.party/compare/v2.7.0...v2.8.0) (2025-11-26)


### Features

* add log rotation to prevent MongoDB document size overflow ([297b4aa](https://github.com/lenneTech/deploy.party/commit/297b4aa02cc1043b1efd4b7a627a96c6323a8b45))

# [2.7.0](https://github.com/lenneTech/deploy.party/compare/v2.6.2...v2.7.0) (2025-11-26)


### Features

* add global polling indicator to track active data sync requests ([7f4947e](https://github.com/lenneTech/deploy.party/commit/7f4947e380f7116aabae7bda594c0e680b333bef))

## [2.6.2](https://github.com/lenneTech/deploy.party/compare/v2.6.1...v2.6.2) (2025-11-19)


### Bug Fixes

* trim whitespace from container names in Docker Compose generation ([28d26a7](https://github.com/lenneTech/deploy.party/commit/28d26a74639969828b5370d77dec5dd3fef351ab))

## [2.6.1](https://github.com/lenneTech/deploy.party/compare/v2.6.0...v2.6.1) (2025-11-19)


### Bug Fixes

* improve container migration error handling and API key validation ([849dcc6](https://github.com/lenneTech/deploy.party/commit/849dcc6ca939eb9a363c93c66a716bbc33bcc9ce))

# [2.6.0](https://github.com/lenneTech/deploy.party/compare/v2.5.0...v2.6.0) (2025-11-19)


### Features

* refactor update script for traefik ([44920f9](https://github.com/lenneTech/deploy.party/commit/44920f9dacf62f2aa3d1fc1f3ba1fec593d2949d))

# [2.5.0](https://github.com/lenneTech/deploy.party/compare/v2.4.0...v2.5.0) (2025-11-19)


### Features

* add deploy.party auto-update to Traefik v3 upgrade script ([7ee94a9](https://github.com/lenneTech/deploy.party/commit/7ee94a97393a2bdac74a27f116559f270410fc38))

# [2.4.0](https://github.com/lenneTech/deploy.party/compare/v2.3.0...v2.4.0) (2025-11-19)


### Features

* add Traefik v3 middleware migration endpoint and update upgrade script ([2b0b176](https://github.com/lenneTech/deploy.party/commit/2b0b176e0161cc6fa9e14681c69a56dc7f4d0d46))

# [2.3.0](https://github.com/lenneTech/deploy.party/compare/v2.2.0...v2.3.0) (2025-11-14)


### Features

* update to traefik:v3.6.1 ([0e3d294](https://github.com/lenneTech/deploy.party/commit/0e3d2943b73a21e94526c9331eb5fa5cd038f10c))

# [2.2.0](https://github.com/lenneTech/deploy.party/compare/v2.1.1...v2.2.0) (2025-11-13)


### Features

* remove verison in docker files because of obsolete ([b764be8](https://github.com/lenneTech/deploy.party/commit/b764be83ed165430df545cd6182838a5dc77784d))

## [2.1.1](https://github.com/lenneTech/deploy.party/compare/v2.1.0...v2.1.1) (2025-11-13)


### Bug Fixes

* fix versions in docker file ([d143b01](https://github.com/lenneTech/deploy.party/commit/d143b011b7b1e9b3b8f5bc1ba83735eed6a9e56c))

# [2.1.0](https://github.com/lenneTech/deploy.party/compare/v2.0.0...v2.1.0) (2025-11-13)


### Features

* update dockerode ([7ec6023](https://github.com/lenneTech/deploy.party/commit/7ec602326e45321f939e3c431040b87ad0ef9623))

# [2.0.0](https://github.com/lenneTech/deploy.party/compare/v1.37.0...v2.0.0) (2025-11-13)


### Features

* adjust changes for traefik v3 ([d469ec8](https://github.com/lenneTech/deploy.party/commit/d469ec8cffc6c12e82350d744017e7e7423b5a05))


### BREAKING CHANGES

* Label syntax changed, container needs restart

# [1.37.0](https://github.com/lenneTech/deploy.party/compare/v1.36.1...v1.37.0) (2025-11-13)


### Features

* update traefik version ([3923e3b](https://github.com/lenneTech/deploy.party/commit/3923e3b3c51cbd9e71e00fc15ee677a3264dc9e9))

## [1.36.1](https://github.com/lenneTech/deploy.party/compare/v1.36.0...v1.36.1) (2025-11-13)


### Bug Fixes

* fix linting ([b2eb97c](https://github.com/lenneTech/deploy.party/commit/b2eb97c4982234e086f686ea0faa7e910b921eb6))

# [1.36.0](https://github.com/lenneTech/deploy.party/compare/v1.35.0...v1.36.0) (2025-10-30)


### Features

* Add build image for service container ([7f19137](https://github.com/lenneTech/deploy.party/commit/7f1913792dc25da789bc45b6686e07f2fb2671b8))

# [1.35.0](https://github.com/lenneTech/deploy.party/compare/v1.34.0...v1.35.0) (2025-09-04)


### Features

* update Traefik configuration to support v3 and adjust Docker network settings ([766799c](https://github.com/lenneTech/deploy.party/commit/766799c18183664e0595628b1cb1944078d8f003))

# [1.34.0](https://github.com/lenneTech/deploy.party/compare/v1.33.0...v1.34.0) (2025-09-03)


### Features

* update Docker images to use latest tags and add new MongoDB and MariaDB versions ([fad51c6](https://github.com/lenneTech/deploy.party/commit/fad51c6373ab33b1dbdd57688f013eccbf22cd2b))

# [1.33.0](https://github.com/lenneTech/deploy.party/compare/v1.32.0...v1.33.0) (2025-09-02)


### Features

* implement service restore functionality with detailed logging and error handling ([b6919d2](https://github.com/lenneTech/deploy.party/commit/b6919d2aaf8c9cf5570ca2f630b6878c75be8d2a))

# [1.32.0](https://github.com/lenneTech/deploy.party/compare/v1.31.0...v1.32.0) (2025-09-02)


### Features

* enhance S3 upload process with success and verification messages ([601f7b6](https://github.com/lenneTech/deploy.party/commit/601f7b6221d82c8a3f55cccd7c8dfe94aae1af05))

# [1.31.0](https://github.com/lenneTech/deploy.party/compare/v1.30.1...v1.31.0) (2025-09-02)


### Features

* enhance PostgreSQL backup process with detailed logging and root user execution ([8a7bfb8](https://github.com/lenneTech/deploy.party/commit/8a7bfb8efdb3151318ba31336a207c7e6424c6e5))

## [1.30.1](https://github.com/lenneTech/deploy.party/compare/v1.30.0...v1.30.1) (2025-09-02)


### Bug Fixes

* update container name lookup to use string includes instead of array some method ([bf67ff3](https://github.com/lenneTech/deploy.party/commit/bf67ff3b1f853d8472dc673c9bb38f3a73c9e5fa))

# [1.30.0](https://github.com/lenneTech/deploy.party/compare/v1.29.1...v1.30.0) (2025-09-02)


### Features

* improve container lookup and enhance PostgreSQL dump command with package manager detection ([1fcbe95](https://github.com/lenneTech/deploy.party/commit/1fcbe9508b27b64415ec02a412c3789c372ea5bc))

## [1.29.1](https://github.com/lenneTech/deploy.party/compare/v1.29.0...v1.29.1) (2025-09-02)


### Bug Fixes

* use environment variables for PostgreSQL dump command in backup service ([ce58575](https://github.com/lenneTech/deploy.party/commit/ce5857567648753dd94ba490247dbd312c3b1de8))

# [1.29.0](https://github.com/lenneTech/deploy.party/compare/v1.28.0...v1.29.0) (2025-09-02)


### Features

* enhance service container retrieval by combining label and name filters ([08c2177](https://github.com/lenneTech/deploy.party/commit/08c21770e223718312f714880376a2c7dd00463f))

# [1.28.0](https://github.com/lenneTech/deploy.party/compare/v1.27.0...v1.28.0) (2025-09-01)


### Features

* add SERVICE backup type and enhance backup handling for service containers ([24ed721](https://github.com/lenneTech/deploy.party/commit/24ed721dd201191e220dfe43e2c45d98cceae2b6))

# [1.27.0](https://github.com/lenneTech/deploy.party/compare/v1.26.2...v1.27.0) (2025-09-01)


### Features

* **DEV-673:** add custom test reporter for enhanced test results overview ([afc116d](https://github.com/lenneTech/deploy.party/commit/afc116d2fceaeac42abb760fb5e2175b7f9da049))

## [1.26.2](https://github.com/lenneTech/deploy.party/compare/v1.26.1...v1.26.2) (2025-08-25)


### Bug Fixes

* **DEV-652:** improve Docker Swarm initialization check in install script ([af46e4b](https://github.com/lenneTech/deploy.party/commit/af46e4b7a2259e1899ff7144c9753f40cd71c19b))

## [1.26.1](https://github.com/lenneTech/deploy.party/compare/v1.26.0...v1.26.1) (2025-08-20)


### Bug Fixes

* remove unnecessary newline characters in environment variable section of install script ([9b0d0a2](https://github.com/lenneTech/deploy.party/commit/9b0d0a278cda34f04d23d36ac737ede6367e71c3))

# [1.26.0](https://github.com/lenneTech/deploy.party/compare/v1.25.0...v1.26.0) (2025-08-20)


### Features

* auto-detect production mode in install script and update README for bash usage ([7cb5093](https://github.com/lenneTech/deploy.party/commit/7cb50930db956912190bbd808b5eb8b4da80d3ba))

# [1.25.0](https://github.com/lenneTech/deploy.party/compare/v1.24.0...v1.25.0) (2025-07-24)


### Features

* update tag pattern handling to sanitize special characters for path-like format ([d3a5cac](https://github.com/lenneTech/deploy.party/commit/d3a5cac660a675716f7e5bcd8fbb146fb943116a))

# [1.24.0](https://github.com/lenneTech/deploy.party/compare/v1.23.0...v1.24.0) (2025-07-24)


### Features

* update tag pattern handling to normalize regex for container deployments ([ddb458d](https://github.com/lenneTech/deploy.party/commit/ddb458da4f50915fcf2eeaf01aabb30d14d87d41))

# [1.23.0](https://github.com/lenneTech/deploy.party/compare/v1.22.0...v1.23.0) (2025-07-24)


### Features

* fix tag retrieval logic to correctly handle path condition for PATTERN match type ([26cc4dd](https://github.com/lenneTech/deploy.party/commit/26cc4ddbab4dfa356216bf610dcd8d50f4af91a1))

# [1.22.0](https://github.com/lenneTech/deploy.party/compare/v1.21.0...v1.22.0) (2025-07-24)


### Features

* enhance container source retrieval to support tag pattern matching ([7f20385](https://github.com/lenneTech/deploy.party/commit/7f20385b8775f1cd2b6bef6af2686c11cac3c6e2))

# [1.21.0](https://github.com/lenneTech/deploy.party/compare/v1.20.0...v1.21.0) (2025-07-24)


### Features

* refresh container tag for TAG deployment type with PATTERN match type ([1407528](https://github.com/lenneTech/deploy.party/commit/140752845d6b9b20071e1f876d76373e4ffb6aa3))

# [1.20.0](https://github.com/lenneTech/deploy.party/compare/v1.19.0...v1.20.0) (2025-07-24)


### Features

* add support for release events in GitLab webhook configuration ([b8410c0](https://github.com/lenneTech/deploy.party/commit/b8410c05aecff17a0aef5fa9df5fa5b993ad5603))

# [1.19.0](https://github.com/lenneTech/deploy.party/compare/v1.18.0...v1.19.0) (2025-07-24)


### Features

* add tag pattern support and skip CI patterns for container deployments ([2824317](https://github.com/lenneTech/deploy.party/commit/28243175d24826dbffcc4e140907fffb25e46205))

# [1.18.0](https://github.com/lenneTech/deploy.party/compare/v1.17.0...v1.18.0) (2025-07-14)


### Features

* enhance install script with command line arguments and interactive prompts ([f211a0c](https://github.com/lenneTech/deploy.party/commit/f211a0c171efebdb0f33164c82c8a42380c7efa4))

# [1.17.0](https://github.com/lenneTech/deploy.party/compare/v1.16.1...v1.17.0) (2025-07-10)


### Features

* add deployment type selection and auto deploy option in CustomForm component ([ae402cd](https://github.com/lenneTech/deploy.party/commit/ae402cd648c98516ac847836026aac1ebdcc02c2))

## [1.16.1](https://github.com/lenneTech/deploy.party/compare/v1.16.0...v1.16.1) (2025-07-10)


### Bug Fixes

* simplify submission validation logic in CustomForm component ([6019d6e](https://github.com/lenneTech/deploy.party/commit/6019d6e485ec6e9ee5a12ab226ea099c4e0240a9))

# [1.16.0](https://github.com/lenneTech/deploy.party/compare/v1.15.1...v1.16.0) (2025-06-26)


### Features

* add support for container volumes in application form and related models ([01aeb77](https://github.com/lenneTech/deploy.party/commit/01aeb77bb4a7e124f3b0f9517361b0342543e346))

## [1.15.1](https://github.com/lenneTech/deploy.party/compare/v1.15.0...v1.15.1) (2025-05-15)


### Bug Fixes

* set default environment variables for Redis UI service ([9364154](https://github.com/lenneTech/deploy.party/commit/936415493720e8589e7423d006d14c87d14eb194))

# [1.15.0](https://github.com/lenneTech/deploy.party/compare/v1.14.3...v1.15.0) (2025-05-15)


### Features

* add Redis UI service support and update related configurations ([6eb49c0](https://github.com/lenneTech/deploy.party/commit/6eb49c01c08a3de5f17a2e8d0acea0db357e0482))

## [1.14.3](https://github.com/lenneTech/deploy.party/compare/v1.14.2...v1.14.3) (2025-05-13)


### Bug Fixes

* add timezone configuration for MongoDB service ([c086eef](https://github.com/lenneTech/deploy.party/commit/c086eef6137614bfd443de98e59089f40ad9ceea))

## [1.14.2](https://github.com/lenneTech/deploy.party/compare/v1.14.1...v1.14.2) (2025-05-07)


### Bug Fixes

* enable MongoDB admin access in docker.service.ts ([efd2729](https://github.com/lenneTech/deploy.party/commit/efd272906358bf47877f8cf1a51b23730b198f8c))

## [1.14.1](https://github.com/lenneTech/deploy.party/compare/v1.14.0...v1.14.1) (2025-05-07)


### Bug Fixes

* update environment variable formatting in docker.service.ts ([603b8e9](https://github.com/lenneTech/deploy.party/commit/603b8e9ffcf4d89e236bff8b7be9760d83cc1259))

# [1.14.0](https://github.com/lenneTech/deploy.party/compare/v1.13.0...v1.14.0) (2025-05-07)


### Features

* add MongoExpress service support and update related configurations ([48f26e1](https://github.com/lenneTech/deploy.party/commit/48f26e1b5d9cb0f2fe45bd693c7153f6b95cedbe))

# [1.13.0](https://github.com/lenneTech/deploy.party/compare/v1.12.2...v1.13.0) (2025-05-07)


### Features

* add PostgreSQL service and configure environment variables for RocketAdmin ([5acab3b](https://github.com/lenneTech/deploy.party/commit/5acab3b8cc63564a483319ac807af2cde9b80784))

## [1.12.2](https://github.com/lenneTech/deploy.party/compare/v1.12.1...v1.12.2) (2025-05-07)


### Bug Fixes

* replace crypto import with randomBytes for key generation in docker.service.ts ([c1d659e](https://github.com/lenneTech/deploy.party/commit/c1d659ef00159bdc97e3a9a8875f7e2b6ff9e1c6))

## [1.12.1](https://github.com/lenneTech/deploy.party/compare/v1.12.0...v1.12.1) (2025-05-07)


### Bug Fixes

* remove duplicate crypto import in docker.service.ts ([8877bdf](https://github.com/lenneTech/deploy.party/commit/8877bdfb8607ac2c595e67987ed42bff29f15e1e))

# [1.12.0](https://github.com/lenneTech/deploy.party/compare/v1.11.0...v1.12.0) (2025-05-07)


### Features

* add ROCKET_ADMIN to container types enumeration ([7767b31](https://github.com/lenneTech/deploy.party/commit/7767b31ec50b0ff691c9b56a18b1606bbc86a9c1))

# [1.11.0](https://github.com/lenneTech/deploy.party/compare/v1.10.10...v1.11.0) (2025-05-07)


### Features

* add support for RocketAdmin service and configure environment variables ([b37d21e](https://github.com/lenneTech/deploy.party/commit/b37d21ed24035956dce928f58d9ea5ee165b5f7f))

## [1.10.10](https://github.com/lenneTech/deploy.party/compare/v1.10.9...v1.10.10) (2025-05-06)


### Bug Fixes

* update Traefik service port to 80 and enable basic auth on container mount ([83cd644](https://github.com/lenneTech/deploy.party/commit/83cd644e9a6e7ace6c4a72468f48156713b6f8e3))

## [1.10.9](https://github.com/lenneTech/deploy.party/compare/v1.10.8...v1.10.9) (2025-05-06)


### Bug Fixes

* remove unnecessary redirect middleware from Adminer configuration ([dfa3a35](https://github.com/lenneTech/deploy.party/commit/dfa3a35166792705bf55885f023e983a366a76ac))

## [1.10.8](https://github.com/lenneTech/deploy.party/compare/v1.10.7...v1.10.8) (2025-05-06)


### Bug Fixes

* implement basic auth support in Adminer configuration and update form schema ([9bfb1c4](https://github.com/lenneTech/deploy.party/commit/9bfb1c4a4e2ee3fe28a11c5aa887171ab0b59e47))

## [1.10.7](https://github.com/lenneTech/deploy.party/compare/v1.10.6...v1.10.7) (2025-03-28)


### Bug Fixes

* rename SMTP_AUTH_PASSWORD to SMTP_AUTH_PASS for consistency ([7b0573c](https://github.com/lenneTech/deploy.party/commit/7b0573cc62b30f98b69304d32c36887d5e97374e))

## [1.10.6](https://github.com/lenneTech/deploy.party/compare/v1.10.5...v1.10.6) (2025-03-11)


### Bug Fixes

* add labels for container deployment and write environment variables to .env file ([e184ea1](https://github.com/lenneTech/deploy.party/commit/e184ea15c3813cc8caeea520b015a4574d184e6f))

## [1.10.5](https://github.com/lenneTech/deploy.party/compare/v1.10.4...v1.10.5) (2025-03-10)


### Bug Fixes

* format environment variable assignment in docker service for better readability ([a113834](https://github.com/lenneTech/deploy.party/commit/a113834eca9169a3bf42f3c473850072509381b8))

## [1.10.4](https://github.com/lenneTech/deploy.party/compare/v1.10.3...v1.10.4) (2025-03-10)


### Bug Fixes

* update condition for displaying .env file content based on container status ([d8aa5a5](https://github.com/lenneTech/deploy.party/commit/d8aa5a57a6cfbf017bceab9dacea08a707dcf1f8))

## [1.10.3](https://github.com/lenneTech/deploy.party/compare/v1.10.2...v1.10.3) (2025-03-10)


### Bug Fixes

* allow nullable environment variable in ServiceForm ([df906b5](https://github.com/lenneTech/deploy.party/commit/df906b59a1782e9edbd77e132b716ebb67203d2a))

## [1.10.2](https://github.com/lenneTech/deploy.party/compare/v1.10.1...v1.10.2) (2025-03-10)


### Bug Fixes

* update environment variable format in docker service ([2f78bcc](https://github.com/lenneTech/deploy.party/commit/2f78bcc7b9099f698d71414cbb4fe3059f39375d))

## [1.10.1](https://github.com/lenneTech/deploy.party/compare/v1.10.0...v1.10.1) (2025-03-10)


### Bug Fixes

* update condition for displaying .env file content in ServiceForm ([727f935](https://github.com/lenneTech/deploy.party/commit/727f9352b147a6780d2584d1f84fb77776f716dd))

# [1.10.0](https://github.com/lenneTech/deploy.party/compare/v1.9.0...v1.10.0) (2025-03-10)


### Features

* move environment variable generation for directus to docker service ([98b7abf](https://github.com/lenneTech/deploy.party/commit/98b7abf5b24a8382d5457b03b3fb0e5b7c524137))

# [1.9.0](https://github.com/lenneTech/deploy.party/compare/v1.8.17...v1.9.0) (2025-03-10)


### Features

* add environment variable configuration for directus container ([535ccd1](https://github.com/lenneTech/deploy.party/commit/535ccd1ad6d7d8212390f6353ec2a31873654681))

## [1.8.17](https://github.com/lenneTech/deploy.party/compare/v1.8.16...v1.8.17) (2025-02-26)


### Bug Fixes

* **DEV-79:** Fix compose for directus ([c387127](https://github.com/lenneTech/deploy.party/commit/c387127fc18af462088489795663c2352ef92643))

## [1.8.16](https://github.com/lenneTech/deploy.party/compare/v1.8.15...v1.8.16) (2025-02-20)


### Bug Fixes

* fix container static error ([6ff5a2d](https://github.com/lenneTech/deploy.party/commit/6ff5a2d0f3d73c36ef07574b5857fef6b7e4a9e0))

## [1.8.15](https://github.com/lenneTech/deploy.party/compare/v1.8.14...v1.8.15) (2025-02-13)


### Bug Fixes

* fix directus service ([65230c2](https://github.com/lenneTech/deploy.party/commit/65230c2bef4a08742e42a167a72e82090665dced))

## [1.8.14](https://github.com/lenneTech/deploy.party/compare/v1.8.13...v1.8.14) (2025-02-13)


### Bug Fixes

* fix directus service ([7029809](https://github.com/lenneTech/deploy.party/commit/7029809847a856f683f439ec8d866c3b78d5f570))

## [1.8.13](https://github.com/lenneTech/deploy.party/compare/v1.8.12...v1.8.13) (2025-02-13)


### Bug Fixes

* **DEV-79:** Fix compose for directus ([422209c](https://github.com/lenneTech/deploy.party/commit/422209c5df278f360bbe24f4f7a2e015c917bcb4))

## [1.8.12](https://github.com/lenneTech/deploy.party/compare/v1.8.11...v1.8.12) (2025-02-13)


### Bug Fixes

* **DEV-79:** Fix compose for directus ([b82b7a2](https://github.com/lenneTech/deploy.party/commit/b82b7a24e72ad772e009f4cdcc56068a4e3363b7))

## [1.8.11](https://github.com/lenneTech/deploy.party/compare/v1.8.10...v1.8.11) (2025-02-13)


### Bug Fixes

* **DEV-79:** Fix compose for directus ([9619cd8](https://github.com/lenneTech/deploy.party/commit/9619cd8134148e942ca07b3dacc839b7315c9785))

## [1.8.10](https://github.com/lenneTech/deploy.party/compare/v1.8.9...v1.8.10) (2025-02-12)


### Bug Fixes

* fix deploy db ([b7067a5](https://github.com/lenneTech/deploy.party/commit/b7067a5baa9fa3071d48e2ab6bede7daa059b6d3))

## [1.8.9](https://github.com/lenneTech/deploy.party/compare/v1.8.8...v1.8.9) (2025-02-12)


### Bug Fixes

* fix bug in build list ([c175492](https://github.com/lenneTech/deploy.party/commit/c1754928f7b943ced738c00829df4ffa6e37bb5d))

## [1.8.8](https://github.com/lenneTech/deploy.party/compare/v1.8.7...v1.8.8) (2025-02-12)


### Bug Fixes

* fix deploy of db ([5225c4e](https://github.com/lenneTech/deploy.party/commit/5225c4e4b53eb17e2c3267c8ba782b6bb1ede884))

## [1.8.7](https://github.com/lenneTech/deploy.party/compare/v1.8.6...v1.8.7) (2025-02-06)


### Bug Fixes

* fix pipeline ([82f9a63](https://github.com/lenneTech/deploy.party/commit/82f9a63602c38d01cc59966762e466c6c40844c6))

## [1.8.6](https://github.com/lenneTech/deploy.party/compare/v1.8.5...v1.8.6) (2025-02-06)


### Bug Fixes

* Change order of custom docker image commands ([1a8f3e2](https://github.com/lenneTech/deploy.party/commit/1a8f3e288e5102fbdb1b1ee08e662a00d8b8e642))
* fix pipeline ([1cf113e](https://github.com/lenneTech/deploy.party/commit/1cf113e99e242810067c012e0be2a53f6d56b558))

## [1.8.5](https://github.com/lenneTech/deploy.party/compare/v1.8.4...v1.8.5) (2024-12-23)


### Bug Fixes

* debug delete backup extern ([f029be0](https://github.com/lenneTech/deploy.party/commit/f029be014a4e7bb674926b804df1dafb2953c57b))

## [1.8.4](https://github.com/lenneTech/deploy.party/compare/v1.8.3...v1.8.4) (2024-12-23)


### Bug Fixes

* debug delete backup extern ([1435088](https://github.com/lenneTech/deploy.party/commit/1435088d1d68ad78b0c73e714d7e196f19a1caaf))

## [1.8.3](https://github.com/lenneTech/deploy.party/compare/v1.8.2...v1.8.3) (2024-12-23)


### Bug Fixes

* debug delete backup extern ([93845ac](https://github.com/lenneTech/deploy.party/commit/93845ac3723742dc02b2294d01d7af9661e46c24))

## [1.8.2](https://github.com/lenneTech/deploy.party/compare/v1.8.1...v1.8.2) (2024-12-23)


### Bug Fixes

* fix log ui ([749fb07](https://github.com/lenneTech/deploy.party/commit/749fb07bb5eeb7498f521a616511cea1ce9fac84))

## [1.8.1](https://github.com/lenneTech/deploy.party/compare/v1.8.0...v1.8.1) (2024-12-23)


### Bug Fixes

* fix build ui ([0b90ca3](https://github.com/lenneTech/deploy.party/commit/0b90ca3103d73412eb8e1dad16ac74e4ed821323))

# [1.8.0](https://github.com/lenneTech/deploy.party/compare/v1.7.1...v1.8.0) (2024-12-23)


### Features

* add timezone in env ([8ef764f](https://github.com/lenneTech/deploy.party/commit/8ef764f06820477d29272d3cb3e10bdffaf2c8ab))

## [1.7.1](https://github.com/lenneTech/deploy.party/compare/v1.7.0...v1.7.1) (2024-12-23)


### Bug Fixes

* fix build ui ([cd55d25](https://github.com/lenneTech/deploy.party/commit/cd55d25cfba11dd3f50fb7ae502bc489e985e08d))

# [1.7.0](https://github.com/lenneTech/deploy.party/compare/v1.6.11...v1.7.0) (2024-12-23)


### Features

* Optimizations ([f2abb88](https://github.com/lenneTech/deploy.party/commit/f2abb883e8044c7c41a03ae0b8391e000ce47273))

## [1.6.11](https://github.com/lenneTech/deploy.party/compare/v1.6.10...v1.6.11) (2024-12-23)


### Bug Fixes

* fix ([696f1f4](https://github.com/lenneTech/deploy.party/commit/696f1f40dd7bbe7154888571ccfed2b8603fc881))

## [1.6.10](https://github.com/lenneTech/deploy.party/compare/v1.6.9...v1.6.10) (2024-12-23)


### Bug Fixes

* fix ([21a8fdc](https://github.com/lenneTech/deploy.party/commit/21a8fdce999b43d07afab49e635e4a3c868207c8))

## [1.6.9](https://github.com/lenneTech/deploy.party/compare/v1.6.8...v1.6.9) (2024-12-23)


### Bug Fixes

* fix ([86e4144](https://github.com/lenneTech/deploy.party/commit/86e4144b384f8b3432b9c4615ac10e5a7fa5aba0))

## [1.6.8](https://github.com/lenneTech/deploy.party/compare/v1.6.7...v1.6.8) (2024-12-23)


### Bug Fixes

* fix ([e14a389](https://github.com/lenneTech/deploy.party/commit/e14a389704e40ff7270d7dd2570ea97571ef68f8))

## [1.6.7](https://github.com/lenneTech/deploy.party/compare/v1.6.6...v1.6.7) (2024-12-23)


### Bug Fixes

* fix typo in status ([f7ec166](https://github.com/lenneTech/deploy.party/commit/f7ec166c1ac697192fe411dd0b93ea3e1c26eb20))

## [1.6.6](https://github.com/lenneTech/deploy.party/compare/v1.6.5...v1.6.6) (2024-12-22)


### Bug Fixes

* remove id from callback ([764a155](https://github.com/lenneTech/deploy.party/commit/764a1552452d476ac4bf4c8508050478bcff8e61))

## [1.6.5](https://github.com/lenneTech/deploy.party/compare/v1.6.4...v1.6.5) (2024-12-22)


### Bug Fixes

* fix build for new tag ([0dc993a](https://github.com/lenneTech/deploy.party/commit/0dc993ad6c4aa97e9cf99ba9313fc224a256d6a4))

## [1.6.4](https://github.com/lenneTech/deploy.party/compare/v1.6.3...v1.6.4) (2024-12-22)


### Bug Fixes

* fix build for new tag ([80fd6fa](https://github.com/lenneTech/deploy.party/commit/80fd6fae90031b7a3487e299f886e719e65de578))

## [1.6.3](https://github.com/lenneTech/deploy.party/compare/v1.6.2...v1.6.3) (2024-12-22)


### Bug Fixes

* fix build for new tag ([9e99488](https://github.com/lenneTech/deploy.party/commit/9e99488ce5fd47d6bfac0b6d9349c0c144bf92cd))

## [1.6.2](https://github.com/lenneTech/deploy.party/compare/v1.6.1...v1.6.2) (2024-12-22)


### Bug Fixes

* fix build for new tag ([cd32cdc](https://github.com/lenneTech/deploy.party/commit/cd32cdcf3a01b27b2d6b2abfd6f34dd9a0510e73))

## [1.6.1](https://github.com/lenneTech/deploy.party/compare/v1.6.0...v1.6.1) (2024-12-22)


### Bug Fixes

* fix build for new tag ([a41b1f6](https://github.com/lenneTech/deploy.party/commit/a41b1f6834d568cd8ba1d73556d8ec13daf0bb34))

# [1.6.0](https://github.com/lenneTech/deploy.party/compare/v1.5.0...v1.6.0) (2024-12-22)


### Features

* add try catch for callback ([8a84d04](https://github.com/lenneTech/deploy.party/commit/8a84d0442193c81631b055873b9381dda3b8a6ff))

# [1.5.0](https://github.com/lenneTech/deploy.party/compare/v1.4.10...v1.5.0) (2024-12-22)


### Features

* add try catch for callback ([1edf97a](https://github.com/lenneTech/deploy.party/commit/1edf97ada02366f2714dbb2e522357d7d4fb718c))

## [1.4.10](https://github.com/lenneTech/deploy.party/compare/v1.4.9...v1.4.10) (2024-12-22)


### Bug Fixes

* fixes ([4ef6996](https://github.com/lenneTech/deploy.party/commit/4ef69962c5641ff848d2ca997cf1eb0d37b9b57a))

## [1.4.9](https://github.com/lenneTech/deploy.party/compare/v1.4.8...v1.4.9) (2024-12-22)


### Bug Fixes

* fixes ([8f300a0](https://github.com/lenneTech/deploy.party/commit/8f300a04f1e6cc5824eb028a9afd6d39ce553f1b))

## [1.4.8](https://github.com/lenneTech/deploy.party/compare/v1.4.7...v1.4.8) (2024-12-22)


### Bug Fixes

* fixes ([b56d702](https://github.com/lenneTech/deploy.party/commit/b56d70200831e2d1cb364b3fe37b70020def1a53))

## [1.4.7](https://github.com/lenneTech/deploy.party/compare/v1.4.6...v1.4.7) (2024-12-22)


### Bug Fixes

* fixes ([846e9bd](https://github.com/lenneTech/deploy.party/commit/846e9bd80c9426d952b3df254cbbf2f7866dc9fc))

## [1.4.6](https://github.com/lenneTech/deploy.party/compare/v1.4.5...v1.4.6) (2024-12-22)


### Bug Fixes

* fixes ([fc0b751](https://github.com/lenneTech/deploy.party/commit/fc0b751e2716bdf5240bb934adb749d6144bb158))

## [1.4.5](https://github.com/lenneTech/deploy.party/compare/v1.4.4...v1.4.5) (2024-12-22)


### Bug Fixes

* fixes ([0d23dae](https://github.com/lenneTech/deploy.party/commit/0d23dae475667914af1fe103163f788b5612579c))

## [1.4.4](https://github.com/lenneTech/deploy.party/compare/v1.4.3...v1.4.4) (2024-12-22)


### Bug Fixes

* fixes ([3313a7e](https://github.com/lenneTech/deploy.party/commit/3313a7ebc327d609300f979c4c23d7e4fb8e2c68))

## [1.4.3](https://github.com/lenneTech/deploy.party/compare/v1.4.2...v1.4.3) (2024-12-22)


### Bug Fixes

* fixes ([a5274fe](https://github.com/lenneTech/deploy.party/commit/a5274febd656f03eb6e423d9499da2123c9b81ec))

## [1.4.2](https://github.com/lenneTech/deploy.party/compare/v1.4.1...v1.4.2) (2024-12-22)


### Bug Fixes

* fix build service ([27c7b89](https://github.com/lenneTech/deploy.party/commit/27c7b89cbdc512d058d804798eefd30bb26878f3))

## [1.4.1](https://github.com/lenneTech/deploy.party/compare/v1.4.0...v1.4.1) (2024-12-22)


### Bug Fixes

* fix scripts ([17144eb](https://github.com/lenneTech/deploy.party/commit/17144ebdc07515ac41510ddc2acadcd9ec0fc9a4))
* fix scripts ([a92fa05](https://github.com/lenneTech/deploy.party/commit/a92fa053e910a8f50f476d27bd6f49f1653b14b9))

# [1.4.0](https://github.com/lenneTech/deploy.party/compare/v1.3.1...v1.4.0) (2024-12-21)


### Features

* install script improvements ([113aa08](https://github.com/lenneTech/deploy.party/commit/113aa086e0b73bca8689dfb9598e3fd62eaf9c27))

## [1.3.1](https://github.com/lenneTech/deploy.party/compare/v1.3.0...v1.3.1) (2024-12-21)


### Bug Fixes

* small fixes ([0044f25](https://github.com/lenneTech/deploy.party/commit/0044f25d7728eee4e77a97d64f891602cba360aa))

# [1.3.0](https://github.com/lenneTech/deploy.party/compare/v1.2.0...v1.3.0) (2024-12-21)


### Features

* rename config to template ([af89ee7](https://github.com/lenneTech/deploy.party/commit/af89ee78a62cf1ae3533898feaaabd95526a65a6))

# [1.2.0](https://github.com/lenneTech/deploy.party/compare/v1.1.5...v1.2.0) (2024-12-21)


### Features

* implement project config download and import ([2b8afbc](https://github.com/lenneTech/deploy.party/commit/2b8afbca412fc092cd5a816cc7a62c7473358c1d))

## [1.1.5](https://github.com/lenneTech/deploy.party/compare/v1.1.4...v1.1.5) (2024-12-20)


### Bug Fixes

* fix wrong ports ([1452994](https://github.com/lenneTech/deploy.party/commit/145299451649dec41ca5444383eaa7d631636514))

## [1.1.4](https://github.com/lenneTech/deploy.party/compare/v1.1.3...v1.1.4) (2024-12-20)


### Bug Fixes

* fixes ([8ace47e](https://github.com/lenneTech/deploy.party/commit/8ace47e122bca2efb99ef586367ea90a0231ff39))

## [1.1.3](https://github.com/lenneTech/deploy.party/compare/v1.1.2...v1.1.3) (2024-12-20)


### Bug Fixes

* fixes ([6f274b1](https://github.com/lenneTech/deploy.party/commit/6f274b1bddfa9fab8611f1b318049ebedf71d989))

## [1.1.2](https://github.com/lenneTech/deploy.party/compare/v1.1.1...v1.1.2) (2024-12-20)


### Bug Fixes

* fixes ([590a6cb](https://github.com/lenneTech/deploy.party/commit/590a6cbf8dfc2e8781baf7db109ddf9b722d04e7))

## [1.1.1](https://github.com/lenneTech/deploy.party/compare/v1.1.0...v1.1.1) (2024-12-20)


### Bug Fixes

* format code ([9d7ffd2](https://github.com/lenneTech/deploy.party/commit/9d7ffd26e65cb4602f1c01dba77d84b62a2b5ebe))

# [1.1.0](https://github.com/lenneTech/deploy.party/compare/v1.0.30...v1.1.0) (2024-12-20)


### Features

* update packages ([7f49961](https://github.com/lenneTech/deploy.party/commit/7f49961a2f952cdf1dbcbff5acb1d5d09403dc8a))

## [1.0.30](https://github.com/lenneTech/deploy.party/compare/v1.0.29...v1.0.30) (2024-12-20)


### Bug Fixes

* fixes ([7a78a65](https://github.com/lenneTech/deploy.party/commit/7a78a65e2ed37d48a47f8a4d6153c0989f3b66a5))

## [1.0.29](https://github.com/lenneTech/deploy.party/compare/v1.0.28...v1.0.29) (2024-12-20)


### Bug Fixes

* fixes ([bb87199](https://github.com/lenneTech/deploy.party/commit/bb87199d4ef00f2302daff435be94f8bec691531))

## [1.0.28](https://github.com/lenneTech/deploy.party/compare/v1.0.27...v1.0.28) (2024-12-20)


### Bug Fixes

* debug ([f6f7ebe](https://github.com/lenneTech/deploy.party/commit/f6f7ebe981c769953a521a6188c3116abf6e71cd))

## [1.0.27](https://github.com/lenneTech/deploy.party/compare/v1.0.26...v1.0.27) (2024-12-20)


### Bug Fixes

* debug ([3fe9262](https://github.com/lenneTech/deploy.party/commit/3fe9262702492b6db445b764a9135c84d2510a5f))

## [1.0.26](https://github.com/lenneTech/deploy.party/compare/v1.0.25...v1.0.26) (2024-12-20)


### Bug Fixes

* fix errors in install.sh ([a2f7b95](https://github.com/lenneTech/deploy.party/commit/a2f7b95625c4284c7edd6684143b8a4d1a220973))

## [1.0.25](https://github.com/lenneTech/deploy.party/compare/v1.0.24...v1.0.25) (2024-12-20)


### Bug Fixes

* fix errors in install.sh ([e87744d](https://github.com/lenneTech/deploy.party/commit/e87744df979704d5810ef6f65ac3faf9afb64f76))

## [1.0.24](https://github.com/lenneTech/deploy.party/compare/v1.0.23...v1.0.24) (2024-12-20)


### Bug Fixes

* fix errors in install.sh ([f5a1f29](https://github.com/lenneTech/deploy.party/commit/f5a1f294b758c418eb10bb173530aea8d5a4f874))

## [1.0.23](https://github.com/lenneTech/deploy.party/compare/v1.0.22...v1.0.23) (2024-12-20)


### Bug Fixes

* fix errors in install.sh ([8e5fa15](https://github.com/lenneTech/deploy.party/commit/8e5fa15993835a387173ef1694c9fbfbf4777b61))

## [1.0.22](https://github.com/lenneTech/deploy.party/compare/v1.0.21...v1.0.22) (2024-12-20)


### Bug Fixes

* fix errors in install.sh ([1bb4e8c](https://github.com/lenneTech/deploy.party/commit/1bb4e8c3b171fe0dc11ffecc9bca1e8f77bc396e))

## [1.0.21](https://github.com/lenneTech/deploy.party/compare/v1.0.20...v1.0.21) (2024-12-19)


### Bug Fixes

* fix local handling ([4759228](https://github.com/lenneTech/deploy.party/commit/4759228755e8d38717b2e0023b0ae5be79e347d5))

## [1.0.20](https://github.com/lenneTech/deploy.party/compare/v1.0.19...v1.0.20) (2024-12-19)


### Bug Fixes

* fix local handling ([4f2d2db](https://github.com/lenneTech/deploy.party/commit/4f2d2db768ed7d746f34ccf03c927db9ebcf803b))

## [1.0.19](https://github.com/lenneTech/deploy.party/compare/v1.0.18...v1.0.19) (2024-12-19)


### Bug Fixes

* fix wrong traefik config ([d60b50c](https://github.com/lenneTech/deploy.party/commit/d60b50cef7780ad053740bdda710a644702ccc55))

## [1.0.18](https://github.com/lenneTech/deploy.party/compare/v1.0.17...v1.0.18) (2024-12-19)


### Bug Fixes

* fix wrong images names ([6ec92a5](https://github.com/lenneTech/deploy.party/commit/6ec92a5b5a625a660f7eb58f839dc016118e0208))

## [1.0.17](https://github.com/lenneTech/deploy.party/compare/v1.0.16...v1.0.17) (2024-12-19)


### Bug Fixes

* fix wrong images names ([d5a8b4f](https://github.com/lenneTech/deploy.party/commit/d5a8b4f2519b4753bfa04443bf9b5595af1be957))

## [1.0.16](https://github.com/lenneTech/deploy.party/compare/v1.0.15...v1.0.16) (2024-12-19)


### Bug Fixes

* fix wrong images names ([1613f68](https://github.com/lenneTech/deploy.party/commit/1613f6820709c848335d901967e10ad117570d14))

## [1.0.15](https://github.com/lenneTech/deploy.party/compare/v1.0.14...v1.0.15) (2024-12-19)


### Bug Fixes

* fix errors in install.sh ([1085ab7](https://github.com/lenneTech/deploy.party/commit/1085ab7b9ce8641592ffa067d6aa266bf3f60fe8))

## [1.0.14](https://github.com/lenneTech/deploy.party/compare/v1.0.13...v1.0.14) (2024-12-19)


### Bug Fixes

* fix errors in install.sh ([7b00605](https://github.com/lenneTech/deploy.party/commit/7b006057a6dc97e4051bc60054b42c2923887848))

## [1.0.13](https://github.com/lenneTech/deploy.party/compare/v1.0.12...v1.0.13) (2024-12-19)


### Bug Fixes

* fix github ci ([e05da24](https://github.com/lenneTech/deploy.party/commit/e05da247bf82cf8ab83a44474f6390004b1e642f))

## [1.0.12](https://github.com/lenneTech/deploy.party/compare/v1.0.11...v1.0.12) (2024-12-19)


### Bug Fixes

* fix github ci ([417ae85](https://github.com/lenneTech/deploy.party/commit/417ae8589db4e9c65330ca6461c305db0d145259))

## [1.0.11](https://github.com/lenneTech/deploy.party/compare/v1.0.10...v1.0.11) (2024-12-19)


### Bug Fixes

* fix github ci ([ca023ea](https://github.com/lenneTech/deploy.party/commit/ca023eaceb60f0d60907e05e85cdda936d58f1f1))
* fix github ci ([80ca599](https://github.com/lenneTech/deploy.party/commit/80ca5998d3ead444df8e75e3d2cebfeb6dd2074b))

## [1.0.10](https://github.com/lenneTech/deploy.party/compare/v1.0.9...v1.0.10) (2024-12-19)


### Bug Fixes

* fix github ci ([0418fc2](https://github.com/lenneTech/deploy.party/commit/0418fc25aaa5f616d3d9e2cebbe5a753da997d25))

## [1.0.9](https://github.com/lenneTech/deploy.party/compare/v1.0.8...v1.0.9) (2024-12-19)


### Bug Fixes

* fix github ci ([78422c7](https://github.com/lenneTech/deploy.party/commit/78422c76d32dcb942289c69ceda0347bfd3033d3))
* fix github ci ([d9f39e2](https://github.com/lenneTech/deploy.party/commit/d9f39e283a43f85c0dfc66992d845cee41c3ab2c))
* fix github ci ([cf9e45d](https://github.com/lenneTech/deploy.party/commit/cf9e45d6f26769fc21091bec913e3caec7f30acc))

## [1.0.8](https://github.com/lenneTech/deploy.party/compare/v1.0.7...v1.0.8) (2024-12-19)


### Bug Fixes

* fix github ci ([262587b](https://github.com/lenneTech/deploy.party/commit/262587ba2e7c0a37224550d08b300d03686b854e))

## [1.0.7](https://github.com/lenneTech/deploy.party/compare/v1.0.6...v1.0.7) (2024-12-19)


### Bug Fixes

* fix github ci ([33e879b](https://github.com/lenneTech/deploy.party/commit/33e879b5a5d06edf8f38880d1b0e9747a3081efe))

## [1.0.6](https://github.com/lenneTech/deploy.party/compare/v1.0.5...v1.0.6) (2024-12-19)


### Bug Fixes

* fix github ci ([9cd7155](https://github.com/lenneTech/deploy.party/commit/9cd7155bcda0f5025cb65e7c68fffce677112223))

## [1.0.5](https://github.com/lenneTech/deploy.party/compare/v1.0.4...v1.0.5) (2024-12-19)


### Bug Fixes

* fix github ci ([39974f1](https://github.com/lenneTech/deploy.party/commit/39974f1ce30143073da399a30bffa7f5c432f3c1))

## [1.0.4](https://github.com/lenneTech/deploy.party/compare/v1.0.3...v1.0.4) (2024-12-19)


### Bug Fixes

* fix github ci ([1822967](https://github.com/lenneTech/deploy.party/commit/182296736a4ddd0e9adf6a68c00ca388d8bba192))
* fix github ci ([8da2d18](https://github.com/lenneTech/deploy.party/commit/8da2d186694126d3588ac183dd0516c8a103aef2))

## [1.0.3](https://github.com/lenneTech/deploy.party/compare/v1.0.2...v1.0.3) (2024-12-19)


### Bug Fixes

* fix github ci ([ae94eae](https://github.com/lenneTech/deploy.party/commit/ae94eae1cba0ea8244ceb218b3b4d082fdf5c669))

## [1.0.2](https://github.com/lenneTech/deploy.party/compare/v1.0.1...v1.0.2) (2024-12-19)


### Bug Fixes

* debug github ci ([b5ca836](https://github.com/lenneTech/deploy.party/commit/b5ca8365209f24bb1761b8e094705e9e8ffd057d))

## [1.0.1](https://github.com/lenneTech/deploy.party/compare/v1.0.0...v1.0.1) (2024-12-19)


### Bug Fixes

* debug github ci ([2eea685](https://github.com/lenneTech/deploy.party/commit/2eea68555f5b0385c35d51bab3a8c5ec882a2f00))

# 1.0.0 (2024-12-19)


### Bug Fixes

* fix github ci ([10e30d6](https://github.com/lenneTech/deploy.party/commit/10e30d63be810e5ea11b6f7fe66d56a793fb923e))
