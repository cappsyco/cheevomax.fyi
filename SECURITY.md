# Security policy

## Supported versions

Cheevomax is currently a pre-1.0 project. Security fixes are applied to the
latest commit on `main`.

## Reporting a vulnerability

Please do not open a public issue for a vulnerability. Use GitHub's private
vulnerability reporting:

<https://github.com/cappsyco/cheevomax.fyi/security/advisories/new>

Include:

- a description of the issue and its impact,
- steps to reproduce or a proof of concept,
- the affected version or commit,
- any suggested mitigation.

You can expect an acknowledgement within a few days. Once a fix is available,
the advisory will be published with credit unless you prefer to stay anonymous.

## Secrets and deployment

The repository does not contain credentials. Production deployments supply
secrets through environment variables or CI secrets. If you believe a secret
has been committed, rotate it immediately and report the exposure privately.
