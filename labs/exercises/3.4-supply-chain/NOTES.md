# Lab 3.4 notes

Fill this in when your pipeline scans the real SaaS image. The checkpoint review reads it and asks about it.

## Your image under Trivy

Scan the digest your pipeline pushed: `trivy image --format json --output report.json <ecr-uri>@sha256:...`, then run your gate on it.

| Measurement                                                | Count |
| ---------------------------------------------------------- | ----- |
| Findings, all severities                                   |       |
| HIGH and CRITICAL                                          |       |
| HIGH and CRITICAL with a fix (`FixedVersion` set)          |       |
| Findings in OS packages (`Class: os-pkgs`)                 |       |
| Findings in Node packages (`Class: lang-pkgs`)             |       |
| Node findings that come from npm bundled in the base image |       |

What you changed in the Dockerfile to remove findings (for example, a newer base image or deleting npm from the runtime stage), and the counts afterwards:

## Trivy compared with ECR scanning

Look at the same digest with `aws ecr describe-image-scan-findings` (basic scanning on push).

| Scanner            | HIGH and CRITICAL | What it covers |
| ------------------ | ----------------- | -------------- |
| Trivy              |                   |                |
| ECR basic scanning |                   |                |

Why the numbers differ (2–3 sentences):

## Exceptions

Each entry you put in `.trivyignore.yaml`: the ID, why it's acceptable for now, and the expiry date you chose.

| ID  | Reason | Expires |
| --- | ------ | ------- |
|     |        |         |

## SBOM

Components in the CycloneDX SBOM of your image, and one question you could answer with it during an incident like the Trivy compromise:
