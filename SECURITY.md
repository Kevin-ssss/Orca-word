# Security policy

## Supported versions

Security fixes are provided for the current 2.x release line.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub Security Advisories for
this repository. Do not open a public issue for a vulnerability that could put
users' documents or local files at risk.

Orca Word reads document bytes from Orca's document session and runs a trusted
worker for system font reads and optional LibreOffice conversion. It does not
start a local HTTP server and does not send document contents to a network
service.
