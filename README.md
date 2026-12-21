# CIVITA Browser

CIVITA Browser provides read-only navigation and inspection of CIVITA scientific JSON. Global Resources contains Libraries and Controlled Vocabularies. Each of the five CIVITA components has Libraries, Controlled Vocabularies, and Entities. Each published resource links to its authoritative GitHub source.

## Open locally

Clone this repository or download [`civita-browser.html`](civita-browser.html), then open the HTML file in a modern web browser. An internet connection is required to retrieve the current resources from GitHub.

## Architecture and data sources

The application is a single HTML file with embedded CSS and vanilla JavaScript. It needs no build step, server, accounts, or installed dependencies. A navigation configuration maps scientific resources to files fetched from GitHub `main` at runtime. Entity schemas can define display groups with `x-civita-field-groups`; the Browser lists any remaining properties after those groups.

- [civita-schema](https://github.com/civita-network/civita-schema) supplies the shared geometry libraries. The Browser resolves the current GitHub commit and loads the library and its repository-relative figures at that commit. It also recognizes the root paths on pre-migration commits. Download the current HTML when updating a local copy.
- civita-schema also supplies the global Geometry Standards controlled vocabulary (`libraries/geometry/geometry_standards.json`, CIVITA-ADR-EDB-0013), resolved at the current commit. Its terms are keyed by the vocabulary key (`keyIdentifier`). The page follows the vocabulary hierarchy. **Vocabulary conventions** shows only the general conventions. Entries are grouped by source, and each group opens with **Source details**, the shared metadata of that source record (`showLookupRecord`). Each entry shows its designation, exact or approximate representation, original dimensions with their units and locators, mappings in canonical units, the method description and formula of any equivalence mapping, contributor parameters, published properties, and limitations. The `entryLinks` option renders the generic geometry identifier as a button that opens the Geometry Library filtered to that geometry. The former Standardized Geometry Library is no longer registered.
- civita-schema also supplies the shared [Reinforcement Library](https://github.com/civita-network/civita-schema/tree/main/libraries/reinforcements) and its Bar Designations controlled vocabulary. The library and its figures are resolved at one commit. The Browser lists every entry under `reinforcements` and shows every figure under each entry's `reference_system.figures`, with its title, SVG, PDF, and TikZ sources. Selecting another figure leaves the selected resource unchanged. Adding a parametrization or figure to the library JSON requires no Browser change.
- [civita-experimental-database-schema](https://github.com/civita-network/civita-experimental-database-schema) supplies the Experimental Database hierarchy, entity schemas including Literature Sources, Keywords and Reinforcement Components, and controlled vocabularies including Literature Source Types. Schema annotations that identify global scientific resources (`x-civita-geometry-library`, `x-civita-geometry-standards` and `x-civita-reinforcement-library`) are shown as labelled links. Geometries links to the Geometry Library and the Geometry Standards vocabulary as related resources. Reinforcement Components also links to the Reinforcement Library and Bar Designations as related resources.
- The draft Tests entity (`tests.schema.json`) is shown for scientific inspection with a development notice. Under the CIVITA-ADR-EDB-0012 publication clarification, its Test Types and Conditioning Types vocabularies are not registered until their scientific definitions are approved and publication is authorized; each is published independently of the entity and of the other, and the schema's references to them link to the authoritative repository files. The generic vocabulary options remain available for that publication: `emptyNotice` (shown while a vocabulary has no entries) and `definitionField`, which resolves an entry pointer such as the Test Types `schema` field in `tests.schema.json` to show its parameters, units, constraints and applicable standards with their external status, so an approved test type then appears without a Browser change. Aliases may be strings or `{ alias, ambiguous }` objects. Legacy `test_types_library.json` and `curing_conditions.json` are not registered.
- [civita-documentation](https://github.com/civita-network/civita-documentation) supplies the illustration of the Experimental Database hierarchy.

## Tests

The regression tests drive the standalone HTML with the preinstalled Playwright and Chromium. They serve Experimental Database Schema files from a local checkout and fetch every other resource from GitHub. The unpublished vocabularies' generic rendering is tested on a temporary page copy that registers them for the test only, with the schema repository's synthetic fixture injected inside the test.

```sh
CIVITA_EXPERIMENTAL_SCHEMA_DIR=../civita-experimental-database-schema node --test tests/*.test.mjs
```

## Contributions

The standalone Browser is for public scientific browsing only. It has no contribution interface, no accounts, and no credentials or service configuration, and it never should.

The Website’s embedded Browser provides the **Contribute a New Geometry** dialog in the [Generic Geometry Library](https://civita.network/explore#geometry-library). Vetted CIVITA scientific working group members download the Geometry Authoring Skill ZIP, use it to generate their Geometry contribution ZIP, and submit the generated ZIP unchanged by pull request to `civita-geometry-contributions/submissions/` in the [private unified contribution archive](https://github.com/civita-network/civita-contributions). A designated maintainer verifies the submission and merges for archival. Scientific review and approval, Geometry Library integration, and official release follow separate workflows. Browser changes reach the Website through its snapshot workflow, `scripts/sync-civita-browser.mjs`.

The Browser software uses the [MIT License](LICENSE). Scientific resources retain the terms of their source repositories.
