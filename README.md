# CIVITA Browser

CIVITA Browser provides read-only navigation and inspection of CIVITA scientific JSON. Global Resources contains Libraries and Controlled Vocabularies. Each of the five CIVITA components has Libraries, Controlled Vocabularies, and Entities. Each published resource links to its authoritative GitHub source.

## Open locally

Clone this repository or download [`civita-browser.html`](civita-browser.html), then open the HTML file in a modern web browser. An internet connection is required to retrieve the current resources from GitHub.

## Architecture and data sources

The application is a single HTML file with embedded CSS and vanilla JavaScript. It needs no build step, server, accounts, or installed dependencies. A navigation configuration maps scientific resources to files fetched from GitHub `main` at runtime. Entity schemas can define display groups with `x-civita-field-groups`; the Browser lists any remaining properties after those groups.

- [civita-schema](https://github.com/civita-network/civita-schema) supplies the shared geometry libraries.
- [civita-experimental-database-schema](https://github.com/civita-network/civita-experimental-database-schema) supplies the Experimental Database hierarchy, entity schemas including Literature Sources and Keywords, and controlled vocabularies including Literature Source Types.
- [civita-documentation](https://github.com/civita-network/civita-documentation) supplies the illustration of the Experimental Database hierarchy.

## Contributions

The standalone Browser is for public scientific browsing only. It has no contribution interface, no accounts, and no credentials or service configuration, and it never should.

The embedded Browser on [civita.network/explore](https://civita.network/explore) provides access to public scientific resources. Vetted working group members submit the unchanged [Geometry Authoring Skill](https://github.com/civita-network/civita-skills/tree/main/skills/geometry-authoring) ZIP by pull request to the [private contribution archive](https://github.com/civita-network/civita-contributions/blob/main/civita-geometry-contributions/README.md) under `civita-geometry-contributions/submissions/`. The embedded Browser provides the skill download and submission prompt. A designated maintainer verifies the administrative checks and merges the ZIP for archival. Scientific review and approval, Geometry Library integration, and official release follow separate workflows. Browser changes reach the website through its snapshot workflow, `scripts/sync-civita-browser.mjs`.

The Browser software uses the [MIT License](LICENSE). Scientific resources retain the terms of their source repositories.
