# CIVITA Browser

CIVITA Browser provides read-only navigation and inspection of CIVITA scientific JSON. It displays shared geometry libraries, controlled vocabularies, and entity schemas, along with the Experimental Database hierarchy. Each resource links to its authoritative GitHub source.

## Open locally

Clone this repository or download [`civita-browser.html`](civita-browser.html), then open the HTML file in a modern web browser. An internet connection is required to retrieve the current resources from GitHub.

## Architecture and data sources

The application is a single HTML file with embedded CSS and vanilla JavaScript. It needs no build step, server, accounts, or installed dependencies. A navigation configuration maps scientific resources to files fetched from GitHub `main` at runtime. Entity schemas can define display groups with `x-civita-field-groups`; the Browser lists any remaining properties after those groups.

- [civita-schema](https://github.com/civita-network/civita-schema) supplies shared geometry libraries, literature source types, and entity schemas.
- [civita-experimental-database-schema](https://github.com/civita-network/civita-experimental-database-schema) supplies the Experimental Database hierarchy, entity schemas, and controlled vocabularies.
- [civita-documentation](https://github.com/civita-network/civita-documentation) supplies the illustration of the Experimental Database hierarchy.

The Browser software uses the [MIT License](LICENSE). Scientific resources retain the terms of their source repositories.
