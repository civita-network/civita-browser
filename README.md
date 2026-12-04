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

The embedded Browser on [civita.network/explore](https://civita.network/explore) provides access to public scientific resources. Under the approved transition, Geometry Library proposals use public GitHub pull requests to [civita-schema](https://github.com/civita-network/civita-schema). The website suspension and updated contribution links follow the coordinated rollout. Use the [Geometry Authoring Skill](https://github.com/civita-network/civita-skills/tree/main/skills/geometry-authoring) to prepare and validate candidates. Maintainers review scientific contributions before incorporation. Browser changes reach the website through its snapshot workflow, `scripts/sync-civita-browser.mjs`.

The Browser software uses the [MIT License](LICENSE). Scientific resources retain the terms of their source repositories.
