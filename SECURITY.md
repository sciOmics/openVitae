# Security

openVitae holds health data, so security problems are taken seriously.

## Reporting a problem

Please report a vulnerability privately, not in a public issue: on GitHub, open the repository's **Security** tab and choose **Report a vulnerability**. Only the maintainer sees the report.

Include what you found, how to reproduce it, and which version (**Settings → About**) or commit it affects. Don't include anyone's real data. You'll get an answer within a week; once it's fixed and released, the advisory is published with credit to you, unless you'd rather not be named.

Please don't test against servers you don't run yourself; `openvitae demo` makes a server full of made-up data to try things on.

## Supported versions

Fixes go into the newest release (as a fix release, such as `2027.3.1`) and `main`. Older lines aren't patched: upgrading is safe and keeps your data (see [Versions and upgrades](docs/VERSIONING.md)).

## How openVitae protects data

The design (sign-in, two-factor, sessions and tokens, encryption of stored secrets, isolation between accounts, limits on requests to other servers, and what has been reviewed so far) is described in [ARCHITECTURE.md](docs/ARCHITECTURE.md#9-security), section 9.
