// Regression tests for the standalone Browser with Playwright and Chromium.
// Experimental Database Schema files are served from a local checkout (CIVITA_EXPERIMENTAL_SCHEMA_DIR, default
// ../civita-experimental-database-schema); every other resource is fetched from GitHub. Test Types is published with its
// approved definitions (CIVITA-ADR-EDB-0015, CIVITA-ADR-EDB-0020); Conditioning Types and Conditioning Purposes are published with their
// approved terms (CIVITA-ADR-EDB-0016). Boundary Interface Types is published from its first approved definition, the platen
// (CIVITA-ADR-EDB-0018, BI-T07), with BI-F13 companion references. The generic vocabulary capabilities are exercised on a
// temporary copy of the page (which registers no additional vocabulary at present), with the schema repository's synthetic
// regression fixtures replacing the resources inside the test. Pinned resources are read from GitHub unless a test serves
// the local checkout at a fixed test revision (pinLocal).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = new URL("../", import.meta.url);
const schemaDir = resolve(process.env.CIVITA_EXPERIMENTAL_SCHEMA_DIR ?? new URL("../civita-experimental-database-schema", root).pathname);
const readSchemaFile = (path) => readFileSync(resolve(schemaDir, path), "utf8");
const schemaRaw = "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/main/";
const testsSchema = JSON.parse(readSchemaFile("tests.schema.json"));
const interfacesSchema = JSON.parse(readSchemaFile("boundary_interfaces.schema.json"));
const pageSource = readFileSync(new URL("civita-browser.html", root), "utf8");
const page_url = pathToFileURL(new URL("civita-browser.html", root).pathname).href;
// No vocabulary is currently registered for tests only; Boundary Interface Types was published under BI-T07.
const unpublished = [];
const documentationRaw = "https://raw.githubusercontent.com/civita-network/civita-documentation/main/";
const testFigureRaw = "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/main/";
const approvedTestTypes = JSON.parse(readSchemaFile("concrete-experimental-database-vocab/test_types.json")).entries;
const conditioningTypes = JSON.parse(readSchemaFile("concrete-experimental-database-vocab/conditioning_types.json"));
const conditioningPurposes = JSON.parse(readSchemaFile("concrete-experimental-database-vocab/conditioning_purposes.json"));

// Test-only page copy registering the unpublished vocabulary with the generic options.
const registrationAnchor = '        ["water_reducer_types", "Water Reducer Types"],\n';
// Navigation lists a vocabulary under the entities associated with it (CIVITA-ADR-INF-0008), so the test-only copy also
// associates each test-only vocabulary with the entity whose schema references it, in schema order.
const associationAnchors = [];
const testOnlyRegistrations = "";
let scratch;
let testOnlyUrl;

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
  assert.equal(pageSource.split(registrationAnchor).length, 2);
  scratch = mkdtempSync(join(tmpdir(), "civita-browser-test-"));
  const file = join(scratch, "civita-browser.html");
  let copy = pageSource.replace(registrationAnchor, testOnlyRegistrations + registrationAnchor);
  for (const [anchor, replacement] of associationAnchors) {
    assert.equal(copy.split(anchor).length, 2, anchor);
    copy = copy.replace(anchor, replacement);
  }
  writeFileSync(file, copy);
  testOnlyUrl = pathToFileURL(file).href;
});
after(async () => {
  await browser?.close();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

const requested = [];
// A fixed test revision: with pinLocal, the commit of the Experimental Database Schema resolves to it, and raw files at it
// are served from the local checkout (with overrides), so pinned resources can be tested with synthetic content.
const TEST_REVISION = "0123456789abcdef0123456789abcdef01234567";
const schemaPinnedRaw = "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/" + TEST_REVISION + "/";
async function open(overrides = {}, viewport = { width: 1440, height: 1000 }, url = page_url, { pinLocal = false, setup } = {}) {
  const context = await browser.newContext({ viewport });
  await setup?.(context);
  if (pinLocal) {
    await context.route((target) => target.href.startsWith(
      "https://api.github.com/repos/civita-network/civita-experimental-database-schema/commits/"), (route) =>
      route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ sha: TEST_REVISION }) }));
    await context.route((target) => target.href.startsWith(schemaPinnedRaw), (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname.split("/" + TEST_REVISION + "/")[1]);
      requested.push(path);
      let body;
      try { body = overrides[path] ?? readSchemaFile(path); } catch {
        return route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "Not found" });
      }
      const contentType = path.endsWith(".svg") ? "image/svg+xml" : "application/json";
      return route.fulfill({ status: 200, contentType, headers: { "access-control-allow-origin": "*" }, body });
    });
  }
  await context.route((url) => url.href.startsWith(schemaRaw), (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.split("/main/")[1]);
    requested.push(path);
    const body = overrides[path] ?? readSchemaFile(path);
    // The test illustrations are also read from this repository (test-figures/, T-03).
    const contentType = path.endsWith(".svg") ? "image/svg+xml" : "application/json";
    return route.fulfill({ status: 200, contentType, headers: { "access-control-allow-origin": "*" }, body });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await settled(page);
  return { page, errors, close: () => context.close() };
}

async function settled(page) {
  await page.waitForFunction(() => document.querySelector("#spinner").hidden && !document.querySelector("#catalog").hidden ||
    !document.querySelector("#overview").hidden || !document.querySelector("#landing").hidden ||
    document.querySelector("#status-box.error"), null, { timeout: 30000 });
  assert.equal(await page.locator("#status-box.error").count(), 0, await page.locator("#status-message").textContent());
}

async function select(page, id) {
  await page.evaluate((target) => {
    const route = routes.get(target);
    revealRoute(route);
    route.button.click();
  }, id);
  await page.waitForFunction((target) => selected?.id === target && !request, id, { timeout: 30000 });
  await settled(page);
}

const entry = (scope, title) => scope.locator("details.entry").filter({
  has: scope.page().locator(".entry-title", { hasText: new RegExp("^" + title + "$") })
}).first();

async function expand(card) {
  if (!(await card.evaluate((node) => node.open))) await card.locator("> summary").click();
  return card.locator("> .entry-body");
}

test("navigation registers Tests after Specimens with its three vocabularies, without unpublished vocabularies or legacy Tests resources", async () => {
  const { page, errors, close } = await open();
  const ids = await page.evaluate(() => {
    const collected = [];
    const walk = (nodes) => nodes.forEach((node) => {
      if (node.overview) collected.push(node.overview.id);
      if (node.id) collected.push(node.id);
      if (node.children) walk(node.children);
    });
    walk(navigation);
    return collected;
  });
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes("tests"));
  for (const id of unpublished) {
    assert.equal(ids.includes(id), false, id);
    assert.equal(await page.evaluate((target) => routes.has(target), id), false, id);
  }
  const entities = await page.evaluate(() => experimentalResources.entity.map(({ label }) => label));
  assert.deepEqual(entities.slice(-6), ["Specimens", "Tests", "Boundary Interfaces", "Measurement Devices", "Loading Histories", "Data"]);
  const vocabularies = await page.evaluate(() => experimentalResources.vocabulary.map(({ id, label }) => id + " " + label));
  assert.equal(vocabularies.filter((item) => /boundary_interface_types|Boundary Interface Types/.test(item)).join(),
    "boundary_interface_types Boundary Interface Types");
  assert.equal(vocabularies.filter((item) => /test_types|Test Types/.test(item)).join(), "test_types Test Types");
  assert.equal(vocabularies.filter((item) => /conditioning|Conditioning/.test(item)).join(),
    "conditioning_types Conditioning Types,conditioning_purposes Conditioning Purposes");
  for (const id of ["test_types", "conditioning_types", "conditioning_purposes"]) assert.ok(ids.includes(id), id);
  const labels = await page.locator("#navigation").textContent();
  assert.equal(labels.includes("Boundary Interface Types"), true);
  assert.deepEqual(await page.locator("#tree-tests [data-kind=\"vocabulary\"]").allTextContents(),
    ["Test Types", "Conditioning Types", "Conditioning Purposes"]);
  const paths = await page.evaluate(() => [...routes.values()].map((route) => route.source?.path ?? ""));
  for (const file of ["test_types.json", "conditioning_types.json", "conditioning_purposes.json"]) {
    assert.equal(paths.filter((path) => path.endsWith("/" + file)).join(), "concrete-experimental-database-vocab/" + file);
  }
  assert.equal(paths.filter((path) => path.endsWith("boundary_interface_types.json")).join(),
    "concrete-experimental-database-vocab/boundary_interface_types.json");
  for (const legacy of ["test_types_library", "curing_conditions", "tests_schema", "observed_mechanisms",
    "thermal_boundary_conditions", "hygral_boundary_conditions", "devices_and_supports"]) {
    assert.equal(paths.some((path) => path.includes(legacy)), false, legacy);
  }
  assert.deepEqual(errors, []);
  await close();
});

test("Tests entity shows the 14 authoritative properties, draft status and development notice", async () => {
  const { page, errors, close } = await open();
  await select(page, "tests");
  const properties = Object.keys(testsSchema.properties);
  assert.equal(properties.length, 14);
  assert.equal(await page.locator("#page-title").textContent(), "Tests");
  assert.equal(await page.locator("#count").textContent(), "14 properties");
  assert.deepEqual(await page.locator("#entries > details.entry .entry-title").allTextContents(), properties);
  assert.equal(await page.locator("#description").textContent(), testsSchema.metadata.description);
  const metadata = await page.locator("#metadata").textContent();
  for (const value of ["Entity definition", "Version 1.0.0", "draft"]) assert.ok(metadata.includes(value), value);
  const notice = await page.locator("#notice");
  assert.equal(await notice.isVisible(), true);
  for (const phrase of ["approved", "infrastructure is implemented", "progressive scientific development",
    "unconfined_compression (CIVITA-ADR-EDB-0015)", "splitting_tension (CIVITA-ADR-EDB-0020)", "validated locally against the schema",
    "experimental record ingestion are not yet available", "Conditioning Types and Conditioning Purposes vocabularies",
    "(CIVITA-ADR-EDB-0016) are approved and published", "not a formal release"]) {
    assert.ok((await notice.textContent()).includes(phrase), phrase);
  }
  for (const key of properties) {
    const card = entry(page.locator("#entries"), key);
    const badges = await card.locator(".identifier").allTextContents();
    const expected = testsSchema.required.includes(key) ? "Required"
      : ["test_standard", "test_standard_compliance"].includes(key) ? "Conditional" : "Optional";
    assert.ok(badges.includes(expected), key + " " + badges);
    assert.equal(await card.locator("> summary .entry-description").textContent(), testsSchema.properties[key].description);
  }
  assert.ok((await entry(page.locator("#entries"), "age_days").locator(".identifier").allTextContents()).includes("days"));

  // Related entities contain only published routes; the associated vocabularies follow the schema references.
  const related = page.locator("#resource-links .resource-link-group").filter({ hasText: "Related entities" });
  assert.deepEqual(await related.locator("button").allTextContents(), ["Specimens"]);
  const vocabularyLinks = page.locator("#resource-links .resource-link-group").filter({ hasText: "Controlled vocabularies" });
  assert.deepEqual(await vocabularyLinks.locator("button").allTextContents(), ["Test Types", "Conditioning Types", "Conditioning Purposes"]);

  // The registered vocabulary reference lists its admissible terms; the fail-closed source placeholder is explained.
  const testType = await expand(entry(page.locator("#entries"), "test_type"));
  assert.equal((await testType.textContent()).includes("no value is admissible"), false);
  assert.ok((await testType.textContent()).includes("Fail-closed placeholder: the generated validation schema admits exactly the terms"));
  const reference = testType.locator("a", { hasText: testsSchema.properties.test_type["x-civita-vocabulary"] });
  assert.match(await reference.getAttribute("href"), /^https:\/\/github\.com\/civita-network\/civita-experimental-database-schema\/blob\//);
  const terms = testType.locator("details.linked-terms");
  await terms.locator("> summary").click();
  await terms.locator(".entry-count", { hasText: /term/ }).waitFor();
  assert.equal(await terms.locator(".entry-count").textContent(), approvedTestTypes.length + (approvedTestTypes.length === 1 ? " term" : " terms"));
  assert.deepEqual(await terms.locator("li").allTextContents(), approvedTestTypes.map(({ term }) => term));

  const repeats = await expand(entry(page.locator("#entries"), "number_of_repeats"));
  assert.match(await repeats.textContent(), /Minimum\s*1/);

  const history = await expand(entry(page.locator("#entries"), "conditioning_history"));
  const items = history.locator("> details.nested-schema").filter({ hasText: "Items" });
  await items.locator("> summary").click();
  const nested = items.locator("details.nested-schema").filter({ hasText: "Nested properties" }).first();
  await nested.locator("> summary").click();
  const stage = testsSchema.properties.conditioning_history.items.properties;
  assert.deepEqual(await nested.locator("> details.entry .entry-title").allTextContents(), Object.keys(stage));
  for (const [key, unit] of [["start_age_days", "days"], ["end_age_days", "days"], ["temperature_degC", "degC"], ["relative_humidity_percent", "percent"]]) {
    const badges = await entry(nested, key).locator(".identifier").allTextContents();
    assert.ok(badges.includes(unit) && badges.includes("Optional"), key);
  }
  assert.ok((await entry(nested, "conditioning_type").locator(".identifier").allTextContents()).includes("Required"));
  // The standard and its compliance statement require each other; the reported edition only requires the standard.
  for (const [key, expected] of [["conditioning_standard", "Conditional"], ["conditioning_standard_compliance", "Conditional"],
    ["conditioning_standard_edition", "Optional"], ["conditioning_purpose", "Optional"], ["parameters", "Optional"]]) {
    assert.ok((await entry(nested, key).locator(".identifier").allTextContents()).includes(expected), key);
  }
  for (const [key, vocabulary] of [["conditioning_type", conditioningTypes], ["conditioning_purpose", conditioningPurposes]]) {
    let card = await expand(entry(nested, key));
    if (key === "conditioning_purpose") {
      // An array property: the vocabulary reference belongs to its items.
      const items = card.locator("> details.nested-schema").filter({ hasText: "Items" }).first();
      await items.locator("> summary").click();
      card = items;
    }
    assert.ok((await card.textContent()).includes(vocabulary.vocabulary_name + ".json"), key);
    const linked = card.locator("details.linked-terms").first();
    await linked.locator("> summary").click();
    await linked.locator(".entry-count", { hasText: /term/ }).waitFor();
    assert.deepEqual(await linked.locator("li").allTextContents(), vocabulary.entries.map(({ term }) => term), key);
  }
  const humidity = await expand(entry(nested, "relative_humidity_percent"));
  assert.match(await humidity.textContent(), /Maximum\s*100/);
  assert.deepEqual(errors, []);
  await close();
});

test("previous vocabulary deep links fall back like any unknown resource", async () => {
  const { page, errors, close } = await open();
  const fallback = await page.evaluate((ids) => ids.map((id) => (routes.get(id) ?? routes.get(initialResource)).id),
    ["devices_and_supports"]);
  assert.deepEqual(fallback, ["overview"]);
  assert.equal(await page.locator("#page-title").textContent(), "CIVITA Browser");
  assert.deepEqual(errors, []);
  await close();
});

for (const id of unpublished) {
  test(`test-only registration: empty ${id} vocabulary shows the generic empty notice`, async () => {
    const { page, errors, close } = await open({}, undefined, testOnlyUrl);
    await select(page, id);
    assert.equal(await page.locator("#count").textContent(), "0 terms");
    assert.equal(await page.locator("#entries details.entry").count(), 0);
    assert.equal(await page.locator("#notice").textContent(), "Test-only empty notice.");
    assert.equal(await page.locator("#notice").isVisible(), true);
    assert.equal(await page.locator("#empty").isVisible(), true);
    assert.equal((await page.locator("body").innerText()).includes("synthetic"), false);
    assert.deepEqual(errors, []);
    await close();
  });
}

test("synthetic fixture on the test-only registration: approved definitions render progressively", async () => {
  const fixture = JSON.parse(readSchemaFile("tests/fixtures/synthetic_tests_resources.json"));
  assert.equal(fixture.metadata.synthetic, true);
  const schema = structuredClone(testsSchema);
  schema["x-civita-test-standards"] = fixture.test_standards;
  schema.$defs.test_types.$defs = fixture.test_type_definitions;
  schema.$defs.shared = { $defs: fixture.shared_definitions };
  const { page, errors, close } = await open({
    "tests.schema.json": JSON.stringify(schema),
    "concrete-experimental-database-vocab/test_types.json": JSON.stringify(fixture.test_types)
  }, undefined, testOnlyUrl);
  await select(page, "test_types");
  assert.equal(await page.locator("#count").textContent(), "3 terms");
  assert.equal(await page.locator("#notice").isHidden(), true);
  // Matches only through the alias of synthetic_gamma.
  await page.fill("#search", "lonely_ambiguous");
  assert.equal(await page.locator("#count").textContent(), "1 of 3 terms");
  await page.fill("#search", "");

  const alpha = await expand(entry(page.locator("#entries"), "synthetic_alpha"));
  assert.ok((await page.locator("#entries details.entry").first().locator("> summary").textContent()).includes(fixture.test_types.entries[0].definition));
  const aliasText = await alpha.locator(".entry-field").filter({ hasText: "Aliases" }).textContent();
  for (const text of ["synthetic_shared_term", "synthetic_alpha_term", "Ambiguous", "true", "false"]) assert.ok(aliasText.includes(text), text);
  const definition = alpha.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Definition$/ }) });
  await definition.locator("h3", { hasText: "Applicable standards" }).waitFor();
  const standards = await definition.locator(".entry-field").filter({ hasText: "Applicable standards" }).textContent();
  for (const text of ["SYNTHETIC-ACTIVE", "active", "SYNTHETIC-WITHDRAWN", "withdrawn", "SYNTHETIC-UNKNOWN", "unknown"]) assert.ok(standards.includes(text), text);
  const nested = definition.locator("details.nested-schema").filter({ hasText: "Nested properties" }).first();
  await nested.locator("> summary").click();
  const parameters = await expand(entry(nested, "parameters"));
  const parameterList = parameters.locator("details.nested-schema").filter({ hasText: "Nested properties" }).first();
  await parameterList.locator("> summary").click();
  const span = await entry(parameterList, "synthetic_span_mm").locator(".identifier").allTextContents();
  assert.ok(span.includes("mm") && span.includes("Required") && span.includes("number"), span.join());
  assert.ok((await entry(parameterList, "synthetic_offset_mm").locator(".identifier").allTextContents()).includes("Optional"));
  assert.match(await (await expand(entry(parameterList, "synthetic_span_mm"))).textContent(), /Maximum\s*5000/);

  const beta = await expand(entry(page.locator("#entries"), "synthetic_beta"));
  const betaDefinition = beta.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Definition$/ }) });
  await betaDefinition.locator("h3", { hasText: "Applicable standards" }).waitFor();
  assert.ok((await betaDefinition.locator(".entry-field").filter({ hasText: "Applicable standards" }).textContent()).includes("None"));
  const betaNested = betaDefinition.locator("details.nested-schema").filter({ hasText: "Nested properties" }).first();
  await betaNested.locator("> summary").click();
  assert.ok((await entry(betaNested, "parameters").locator(".identifier").allTextContents()).includes("Not admissible"));
  assert.deepEqual(errors, []);
  await close();
});

// CIVITA-ADR-EDB-0015: Test Types is published with the approved unconfined_compression definition.
test("Test Types is reached through Experimental Database, Tests and shows the approved definitions from GitHub", async () => {
  const { page, errors, close } = await open();
  const route = await page.evaluate(() => {
    const { id, label, kind, source, ancestors, definitionField, related, emptyNotice } = routes.get("test_types");
    return { id, label, kind, source, ancestors, definitionField, related, emptyNotice: emptyNotice ?? null };
  });
  assert.deepEqual(route.source, { owner: "civita-network", repository: "civita-experimental-database-schema", ref: "main",
    path: "concrete-experimental-database-vocab/test_types.json" });
  assert.equal(route.kind, "vocabulary");
  assert.equal(route.definitionField, "schema");
  assert.deepEqual(route.related, ["tests"]);
  assert.equal(route.emptyNotice, null);

  // Experimental Database > Tests > Test Types.
  await page.locator('button.tree-toggle[aria-controls="tree-experimental-database"]').click();
  await page.locator('#tree-experimental-database [data-kind="entity"]', { hasText: /^Tests$/ }).click();
  await page.waitForFunction(() => selected?.id === "tests" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.locator("#tree-tests").isVisible(), true);
  await page.locator("#tree-tests button", { hasText: /^Test Types$/ }).click();
  await page.waitForFunction(() => selected?.id === "test_types" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.locator("#page-title").textContent(), "Test Types");
  assert.equal(await page.locator("#breadcrumb").textContent(), "CIVITA ComponentsExperimental DatabaseTests");
  assert.equal(await page.locator("#count").textContent(), approvedTestTypes.length + (approvedTestTypes.length === 1 ? " term" : " terms"));
  assert.equal(await page.locator("#notice").isHidden(), true);
  assert.equal(await page.locator("#source-link").getAttribute("href"),
    "https://github.com/civita-network/civita-experimental-database-schema/blob/main/concrete-experimental-database-vocab/test_types.json");
  // Searching by the ambiguous alias finds the canonical term. The search matches every word in the indexed text, which
  // includes the resolved schema definitions, so other approved terms whose definitions use these words may also match.
  await page.fill("#search", "uniaxial_compression");
  assert.ok((await page.locator("#entries details.entry .entry-title").allTextContents()).includes("unconfined_compression"));
  await page.fill("#search", "");

  for (const approved of approvedTestTypes) {
    const card = entry(page.locator("#entries"), approved.term);
    assert.ok((await card.locator("> summary").textContent()).includes(approved.definition), approved.term);
    const body = await expand(card);
    const aliases = await body.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Aliases$/ }) }).textContent();
    for (const { alias, ambiguous } of approved.aliases) {
      assert.ok(aliases.includes(alias), alias);
      assert.ok(aliases.includes("Ambiguous") && aliases.includes(String(ambiguous)), alias);
    }
    // The schema pointer is resolved from GitHub by the generic definition mechanism.
    const definition = body.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Definition$/ }) });
    assert.equal(await definition.locator("> a").first().textContent(), approved.schema);
    await definition.locator("h3", { hasText: "Applicable standards" }).waitFor();
    const pointer = approved.schema.split("#")[1].slice(1).split("/");
    const target = pointer.reduce((node, part) => node[part], testsSchema);
    assert.equal(await definition.locator(".entry-description").first().textContent(), target.description);
    const standards = definition.locator(".entry-field").filter({ hasText: "Applicable standards" });
    const standardsText = await standards.textContent();
    for (const designation of target.properties.test_standard.enum) {
      // A title is shown where the catalogue records one; AS 1012.10 has none (CIVITA-ADR-EDB-0020).
      const { status, title } = testsSchema["x-civita-test-standards"][designation];
      for (const text of [designation, status, title].filter((text) => text !== undefined)) {
        assert.ok(standardsText.includes(text), designation + " " + text);
      }
    }
    assert.ok(!standardsText.includes("undefined"), approved.term);
    assert.equal(await standards.locator(".object-list > *").count(), target.properties.test_standard.enum.length);
    const nested = definition.locator("details.nested-schema").filter({ hasText: "Nested properties" }).first();
    await nested.locator("> summary").click();
    assert.ok((await entry(nested, "parameters").locator(".identifier").allTextContents()).includes("Required"));
    const parameters = await expand(entry(nested, "parameters"));
    const parameterList = parameters.locator("details.nested-schema").filter({ hasText: "Nested properties" }).first();
    await parameterList.locator("> summary").click();
    for (const [name, parameter] of Object.entries(target.properties.parameters.properties)) {
      const required = target.properties.parameters.required.includes(name);
      assert.ok((await entry(parameterList, name).locator(".identifier").allTextContents()).includes(required ? "Required" : "Optional"), name);
      const text = await (await expand(entry(parameterList, name))).textContent();
      for (const value of parameter.enum ?? []) assert.ok(text.includes(value), name + " " + value);
    }
    assert.ok((await parameters.textContent()).includes("false"), "closed parameters object");

    // The scientific manual is read from civita-documentation; the authoritative illustration, its sources and the
    // Test Figure Design Standard from test-figures/ of civita-experimental-database-schema (T-03, TF-D04, TF-D14).
    const documentation = body.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Scientific documentation$/ }) });
    const links = await documentation.locator("a").evaluateAll((nodes) => nodes.map((node) => node.href));
    assert.ok(links.includes("https://github.com/civita-network/civita-documentation/blob/main/main.pdf"));
    assert.ok(links.includes("https://github.com/civita-network/civita-experimental-database-schema/blob/main/test-figures/tikz/" + approved.term + ".tex"));
    assert.ok(links.every((href) => href === "https://github.com/civita-network/civita-documentation/blob/main/main.pdf"
      || href.startsWith("https://github.com/civita-network/civita-experimental-database-schema/blob/main/test-figures/")), links.join());
    const image = documentation.locator("img");
    await page.waitForFunction((node) => node.complete && node.naturalWidth > 0, await image.elementHandle(), { timeout: 30000 });
    assert.equal(await image.getAttribute("src"), testFigureRaw + "test-figures/generated/" + approved.term + ".svg");
    for (const name of ["SVG", "PDF", "TikZ source"]) assert.equal(await documentation.getByRole("link", { name, exact: true }).count(), 1, name);
  }
  assert.deepEqual(errors, []);
  await close();
});

test("test type documentation metadata covers exactly the approved terms and resolves on GitHub", async () => {
  const { page, errors, close } = await open();
  const documentation = await page.evaluate(() => routes.get("test_types").termDocumentation);
  assert.deepEqual(Object.keys(documentation).sort(), approvedTestTypes.map(({ term }) => term).sort());
  const rawBase = (source) => source?.repository === "civita-experimental-database-schema" ? testFigureRaw : documentationRaw;
  const urls = Object.values(documentation).flatMap(({ documents, figure, figure_source }) => [
    ...documents.map(([, path, source]) => rawBase(source) + path),
    ...[figure.path, figure.pdf_path, figure.source_path, ...figure.supporting_sources].map((path) => rawBase(figure_source) + path)
  ]);
  for (const { figure_source } of Object.values(documentation)) assert.equal(figure_source?.repository, "civita-experimental-database-schema");
  const statuses = await page.evaluate((list) => Promise.all(list.map((url) => fetch(url, { method: "HEAD" })
    .then((response) => response.status, () => 0))), urls);
  assert.deepEqual(statuses, urls.map(() => 200), urls.join());
  assert.deepEqual(errors, []);
  await close();
});

test("mobile layout keeps Test Types usable with its illustration", async () => {
  const { page, errors, close } = await open({}, { width: 390, height: 844 });
  await page.locator("#navigation-toggle").click();
  await page.locator('button.tree-toggle[aria-controls="tree-experimental-database"]').click();
  await page.locator('button.tree-toggle[aria-controls="tree-tests"]').click();
  await page.locator("#tree-tests button", { hasText: /^Test Types$/ }).click();
  await page.waitForFunction(() => selected?.id === "test_types" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.locator("#navigation").isHidden(), true);
  const body = await expand(entry(page.locator("#entries"), approvedTestTypes[0].term));
  const image = body.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Scientific documentation$/ }) }).locator("img");
  await page.waitForFunction((node) => node.complete && node.naturalWidth > 0, await image.elementHandle(), { timeout: 30000 });
  // Like every gallery figure, the illustration scrolls horizontally inside its frame on narrow screens.
  const box = await image.locator("xpath=ancestor::div[contains(@class, 'figure-frame')][1]").boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  assert.deepEqual(errors, []);
  await close();
});

// CIVITA-ADR-EDB-0014: the draft common Boundary Interfaces entity is public; its vocabulary is not (BI-17).
const BI_DEFINITION = "A Boundary Interface represents a physical interface through which interactions between an experimental " +
  "specimen and its external environment are established, controlled, or restricted during testing. It may involve a distinct " +
  "physical component, a surrounding medium, or a treated or exposed specimen surface. Its interface function does not provide measurements.";
const BI_PROPERTIES = ["boundary_interface_id", "source_id", "test_id", "boundary_interface_type", "parameters", "supporting_files", "notes"];

// CIVITA-ADR-EDB-0016: Conditioning Types and Conditioning Purposes are reached through Experimental Database, Tests.
test("Conditioning Types shows the approved types with criteria, aliases, parameters, purposes and standards", async () => {
  const { page, errors, close } = await open();
  await page.evaluate(() => revealInNavigation(routes.get("tests")));
  await page.locator('button.tree-toggle[aria-controls="tree-tests"]').click();
  await page.locator("#tree-tests button", { hasText: /^Conditioning Types$/ }).click();
  await page.waitForFunction(() => selected?.id === "conditioning_types" && !request, null, { timeout: 30000 });
  await settled(page);
  const entries = conditioningTypes.entries;
  assert.deepEqual(entries.map(({ term }) => term), ["air_exposure", "sealed_storage", "water_immersion", "surface_wetting", "unspecified"]);
  assert.equal(await page.locator("#page-title").textContent(), "Conditioning Types");
  assert.equal(await page.locator("#count").textContent(), "5 terms");
  assert.equal(await page.locator("#notice").isHidden(), true);
  assert.match(await page.locator("#metadata").textContent(), /civita\.experimental\.conditioning_types/);
  assert.deepEqual(await page.locator("#entries details.entry .entry-title").allTextContents(), entries.map(({ display_name }) => display_name));
  // An alias finds its canonical types; an ambiguous alias finds every type that shares it.
  await page.fill("#search", "standard_moist_curing");
  assert.deepEqual(await page.locator("#entries details.entry:visible .entry-title").allTextContents(),
    entries.filter(({ aliases }) => aliases.some(({ alias }) => alias === "standard_moist_curing")).map(({ display_name }) => display_name));
  await page.fill("#search", "membrane_curing");
  assert.equal(await page.locator("#count").textContent(), "1 of 5 terms");
  await page.fill("#search", "");

  for (const item of entries) {
    const body = await expand(entry(page.locator("#entries"), item.display_name));
    assert.ok((await entry(page.locator("#entries"), item.display_name).locator("> summary").textContent()).includes(item.definition), item.term);
    const text = await body.textContent();
    for (const sentence of [...item.includes, ...item.excludes, ...item.interpretation, item.temperature_interpretation]) {
      assert.ok(text.includes(sentence), item.term + ": " + sentence);
    }
    for (const { alias, ambiguous } of item.aliases) {
      const card = body.locator(".object-card").filter({ has: page.locator("dd", { hasText: new RegExp("^" + alias + "$") }) });
      assert.equal(await card.count(), 1, alias);
      assert.deepEqual(await card.locator("dd").allTextContents(), [alias, String(ambiguous)], alias);
    }
    for (const parameter of item.parameters) {
      assert.ok(text.includes(parameter.name) && text.includes(parameter.description), parameter.name);
      for (const value of parameter.values ?? []) assert.ok(text.includes(value.value) && text.includes(value.definition), value.value);
    }
    for (const purpose of item.typical_purposes) assert.ok(text.includes(purpose), item.term + " " + purpose);
    for (const standard of item.applicable_standards) assert.ok(text.includes(standard), item.term + " " + standard);
  }
  // File-level conventions and the conditioning standards catalogue with its verification records.
  assert.equal(await page.locator("#conventions-title").textContent(), "Vocabulary conventions and conditioning standards");
  const notes = await page.locator("#conventions-content").textContent();
  for (const [designation, record] of Object.entries(conditioningTypes.conditioning_standards)) {
    assert.ok(notes.includes(designation) && notes.includes(record.status) && notes.includes(record.current_edition_at_verification), designation);
    if (record.verification_limitations) assert.ok(notes.includes(record.verification_limitations), designation);
  }
  assert.ok(notes.includes(conditioningTypes.conventions.typical_purposes));
  // Related resources: the Tests entity and the Conditioning Purposes vocabulary.
  assert.deepEqual(await page.locator("#resource-links button").allTextContents(), ["Tests", "Conditioning Purposes"]);
  assert.equal((await page.locator("body").innerText()).includes("synthetic"), false);
  assert.deepEqual(errors, []);
  await close();
});

test("Conditioning Purposes shows the nine approved purposes without aliases", async () => {
  const { page, errors, close } = await open();
  await select(page, "conditioning_purposes");
  const entries = conditioningPurposes.entries;
  assert.equal(entries.length, 9);
  assert.equal(await page.locator("#page-title").textContent(), "Conditioning Purposes");
  assert.equal(await page.locator("#count").textContent(), "9 terms");
  assert.deepEqual(await page.locator("#entries details.entry .entry-title").allTextContents(), entries.map(({ display_name }) => display_name));
  for (const item of entries) {
    const card = entry(page.locator("#entries"), item.display_name);
    assert.ok((await card.locator("> summary").textContent()).includes(item.definition), item.term);
    assert.ok(entries.every((value) => !("aliases" in value)), item.term);
  }
  assert.deepEqual(await page.locator("#resource-links button").allTextContents(), ["Tests", "Conditioning Types"]);
  assert.deepEqual(errors, []);
  await close();
});

test("mobile layout keeps the conditioning vocabularies usable", async () => {
  const { page, errors, close } = await open({}, { width: 390, height: 844 });
  await page.locator("#navigation-toggle").click();
  await page.locator('button.tree-toggle[aria-controls="tree-experimental-database"]').click();
  await page.locator('button.tree-toggle[aria-controls="tree-tests"]').click();
  await page.locator("#tree-tests button", { hasText: /^Conditioning Types$/ }).click();
  await page.waitForFunction(() => selected?.id === "conditioning_types" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.locator("#navigation").isHidden(), true);
  await expand(entry(page.locator("#entries"), "Water Immersion"));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await select(page, "conditioning_purposes");
  assert.equal(await page.locator("#count").textContent(), "9 terms");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  assert.deepEqual(errors, []);
  await close();
});

test("Boundary Interfaces is registered as an Experimental Database entity with an authoritative GitHub source", async () => {
  const { page, errors, close } = await open();
  const route = await page.evaluate(() => {
    const { id, label, kind, source, ancestors, notice, related } = routes.get("boundary-interfaces");
    return { id, label, kind, source, ancestors, notice, related };
  });
  assert.deepEqual(route.source, { owner: "civita-network", repository: "civita-experimental-database-schema", ref: "main",
    path: "boundary_interfaces.schema.json" });
  assert.equal(route.kind, "entity");
  assert.equal(route.label, "Boundary Interfaces");
  assert.deepEqual(route.ancestors, ["CIVITA Components", "Experimental Database"]);
  assert.deepEqual(route.related, ["tests"]);
  // Hierarchy order (CIVITA-ADR-INF-0008, BR-ORG-12): Boundary Interfaces follows Tests and precedes Loading Histories
  // (CIVITA-ADR-EDB-0021), with Measurement Devices (CIVITA-ADR-EDB-0022) between them; Data (CIVITA-ADR-EDB-0023) is last.
  const entities = await page.evaluate(() => experimentalResources.entity.map(({ label }) => label));
  assert.deepEqual(entities.slice(-5), ["Tests", "Boundary Interfaces", "Measurement Devices", "Loading Histories", "Data"]);
  assert.equal(entities.length, 14);
  const ids = await page.evaluate(() => [...routes.keys()]);
  // Boundary Interface Roles (CIVITA-ADR-EDB-0021) is an approved Loading Histories vocabulary; Boundary Interface Types
  // is published under BI-T07 (CIVITA-ADR-EDB-0018).
  assert.deepEqual(ids.filter((id) => /boundary/.test(id)).sort(),
    ["boundary-interfaces", "boundary_interface_roles", "boundary_interface_types"]);
  // Displayed in the menu under the Experimental Database entities, with Boundary Interface Types under its entity.
  const menu = await page.locator("#tree-experimental-database .resource").allTextContents();
  assert.ok(menu.includes("Boundary Interfaces"));
  assert.ok(menu.includes("Boundary Interface Types"));
  const types = await page.evaluate(() => {
    const { kind, source, pinRevision, definitionField, boundaryInterfaceCompanions } = routes.get("boundary_interface_types");
    return { kind, path: source.path, pinRevision, definitionField, boundaryInterfaceCompanions };
  });
  assert.deepEqual(types, { kind: "vocabulary", path: "concrete-experimental-database-vocab/boundary_interface_types.json",
    pinRevision: true, definitionField: "schema", boundaryInterfaceCompanions: true });
  assert.deepEqual(errors, []);
  await close();
});

// CIVITA-ADR-EDB-0022 (MD-T03): the draft Measurement Devices entity and its 18 approved types.
const devicesSchema = JSON.parse(readSchemaFile("measurement_devices.schema.json"));
const deviceTypes = JSON.parse(readSchemaFile("concrete-experimental-database-vocab/measurement_device_types.json")).entries;
const MD_PROPERTIES = ["measurement_device_id", "source_id", "test_id", "measurement_device_type", "measurement_points",
  "measurement_direction", "parameters", "notes"];
const MD_PARAMETERS = { load_cell: ["force_capacity", "N"], displacement_transducer: ["measurement_range", "mm"],
  extensometer: ["gauge_length", "mm"], strain_gauge: ["gauge_length", "mm"], pressure_transducer: ["pressure_capacity", "MPa"] };

test("Measurement Devices entity shows the eight common properties, the notice and its associations", async () => {
  const { page, errors, close } = await open();
  const route = await page.evaluate(() => {
    const { kind, source, ancestors, related, hierarchyKey, vocabularies } = routes.get("measurement-devices");
    return { kind, source, ancestors, related, hierarchyKey, vocabularies };
  });
  assert.deepEqual(route, { kind: "entity", source: { owner: "civita-network", repository: "civita-experimental-database-schema",
    ref: "main", path: "measurement_devices.schema.json" }, ancestors: ["CIVITA Components", "Experimental Database"],
  related: ["tests", "loading-histories", "data", "units"], hierarchyKey: "measurement_devices", vocabularies: ["measurement_device_types"] });
  await select(page, "measurement-devices");
  assert.deepEqual(Object.keys(devicesSchema.properties), MD_PROPERTIES);
  assert.equal(await page.locator("#page-title").textContent(), "Measurement Devices");
  assert.equal(await page.locator("#count").textContent(), "8 properties");
  assert.deepEqual(await page.locator("#entries > details.entry .entry-title").allTextContents(), MD_PROPERTIES);
  assert.equal(await page.locator("#description").textContent(), devicesSchema.metadata.description);
  for (const key of MD_PROPERTIES) {
    const badges = await entry(page.locator("#entries"), key).locator(".identifier").allTextContents();
    assert.ok(badges.includes(devicesSchema.required.includes(key) ? "Required" : "Optional"), key + " " + badges);
  }
  assert.ok((await (await expand(entry(page.locator("#entries"), "measurement_device_id"))).textContent()).includes("^DEV[0-9]{4}$"));
  const noticeText = await page.locator("#notice").textContent();
  for (const phrase of ["Draft for scientific inspection", "CIVITA-ADR-EDB-0022", "18 measurement device types",
    "five optional type-specific parameters", "never inferred", "formally accepted by the project leader (MD-T04)", "at most 0.001 (MD-09)", "not a formal release"]) {
    assert.ok(noticeText.includes(phrase), phrase);
  }
  assert.deepEqual(await page.locator('#tree-measurement-devices [data-kind="vocabulary"]').allTextContents(), ["Measurement Device Types"]);
  assert.equal(/devices_and_supports/.test(await page.locator("main").textContent()), false);
  assert.deepEqual(errors, []);
  await close();
});

test("Measurement Device Types publishes the 18 approved types and the five parameter associations", async () => {
  assert.equal(deviceTypes.length, 18);
  for (const [viewport, width] of [[{ width: 1440, height: 1000 }, 1440], [{ width: 390, height: 844 }, 390], [{ width: 360, height: 780 }, 360]]) {
    const { page, errors, close } = await open({}, viewport);
    const route = await page.evaluate(() => {
      const { kind, source, pinRevision, definitionField } = routes.get("measurement_device_types");
      return { kind, path: source.path, pinRevision, definitionField };
    });
    assert.deepEqual(route, { kind: "vocabulary", path: "concrete-experimental-database-vocab/measurement_device_types.json",
      pinRevision: true, definitionField: "schema" });
    await select(page, "measurement_device_types");
    assert.equal(await page.locator("#count").textContent(), "18 terms");
    assert.deepEqual(await page.locator("#entries > details.entry .entry-title").allTextContents(), deviceTypes.map(({ term }) => term));
    assert.deepEqual(await page.locator("#entries > details.entry > summary .entry-description").allTextContents(),
      deviceTypes.map(({ definition }) => definition));
    if (width === 1440) {
      for (const { term } of deviceTypes) {
        const body = await expand(entry(page.locator("#entries"), term));
        await body.getByText("Canonical Measurement Device Type " + term + ":", { exact: false }).first().waitFor({ timeout: 30000 });
        const text = await body.textContent();
        assert.ok(text.includes("measurement_devices.schema.json#/$defs/measurement_device_types/$defs/" + term), term);
        const approved = MD_PARAMETERS[term];
        assert.ok(text.includes(approved ? "Approved type-specific parameter: " + approved[0] : "No type-specific parameter is approved"), term);
      }
      // The nested definition of each parametrized type shows the parameter, its physical dimension, unit and bound.
      const dimensions = { N: "force", mm: "length", MPa: "pressure" };
      for (const [term, [parameter, unit]] of Object.entries(MD_PARAMETERS)) {
        const body = await expand(entry(page.locator("#entries"), term));
        for (let depth = 0; depth < 6; depth++) {
          await body.evaluate((node) => node.querySelectorAll("details:not([open]) > summary").forEach((summary) => summary.click()));
          await page.waitForTimeout(200);
        }
        const nested = (await body.innerText()).replace(/\s+/g, " ");
        assert.ok(nested.includes(parameter), term);
        assert.ok(new RegExp("Physical dimension " + dimensions[unit] + " Unit " + unit + " Exclusive minimum 0").test(nested), term + ": " + nested);
      }
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), String(width));
    assert.deepEqual(errors, []);
    await close();
  }
});

test("Boundary Interfaces entity shows the seven common properties, draft status and development notice", async () => {
  requested.length = 0;
  const { page, errors, close } = await open();
  await page.locator("#tree-experimental-database .resource", { hasText: /^Boundary Interfaces$/ }).evaluate((node) => {
    revealRoute(routes.get("boundary-interfaces"));
    node.click();
  });
  await page.waitForFunction(() => selected?.id === "boundary-interfaces" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.ok(requested.includes("boundary_interfaces.schema.json"));
  assert.deepEqual(Object.keys(interfacesSchema.properties), BI_PROPERTIES);
  assert.equal(await page.locator("#page-title").textContent(), "Boundary Interfaces");
  assert.equal(await page.title(), "Boundary Interfaces | CIVITA Browser");
  assert.equal(await page.locator("#breadcrumb").textContent(), "CIVITA ComponentsExperimental Database");
  assert.equal(await page.locator("#count").textContent(), "7 properties");
  assert.deepEqual(await page.locator("#entries > details.entry .entry-title").allTextContents(), BI_PROPERTIES);
  const description = await page.locator("#description").textContent();
  assert.equal(description, interfacesSchema.metadata.description);
  assert.ok(description.startsWith(BI_DEFINITION));
  const metadata = await page.locator("#metadata").textContent();
  for (const value of ["Entity definition", "Version 1.0.0", "draft"]) assert.ok(metadata.includes(value), value);
  assert.equal(await page.locator("#source-link").getAttribute("href"),
    "https://github.com/civita-network/civita-experimental-database-schema/blob/main/boundary_interfaces.schema.json");

  const notice = page.locator("#notice");
  assert.equal(await notice.isVisible(), true);
  const noticeText = await notice.textContent();
  for (const phrase of ["Draft for scientific inspection", "CIVITA-ADR-EDB-0014", "approved and implemented", "type-specific",
    "only scientifically approved boundary interface types are admissible", "platen", "CIVITA-ADR-EDB-0018",
    "further types will be added after their scientific approval", "ingestion are not yet available", "not a formal release"]) {
    assert.ok(noticeText.includes(phrase), phrase);
  }

  for (const key of BI_PROPERTIES) {
    const card = entry(page.locator("#entries"), key);
    const badges = await card.locator(".identifier").allTextContents();
    assert.ok(badges.includes(interfacesSchema.required.includes(key) ? "Required" : "Optional"), key + " " + badges);
    assert.equal(await card.locator("> summary .entry-description").textContent(), interfacesSchema.properties[key].description);
  }
  for (const [key, pattern] of [["boundary_interface_id", "^BIN[0-9]{4}$"], ["source_id", "^SRC[0-9]{4}$"], ["test_id", "^TST[0-9]{4}$"]]) {
    assert.ok((await (await expand(entry(page.locator("#entries"), key))).textContent()).includes(pattern), key);
  }
  const parameters = await expand(entry(page.locator("#entries"), "parameters"));
  assert.match(await parameters.textContent(), /Min Properties\s*1/);
  assert.match(await entry(page.locator("#entries"), "parameters").textContent(), /Type-specific geometrical and physical parameters/);
  const files = await expand(entry(page.locator("#entries"), "supporting_files"));
  assert.match(await files.textContent(), /Unique Items\s*(true|Yes)/i);

  // The vocabulary reference links to the authoritative repository file; the source property stays fail closed.
  const type = await expand(entry(page.locator("#entries"), "boundary_interface_type"));
  assert.ok((await type.textContent()).includes(interfacesSchema.properties.boundary_interface_type["x-civita-vocabulary"]));
  const reference = type.locator("a", { hasText: interfacesSchema.properties.boundary_interface_type["x-civita-vocabulary"] }).first();
  assert.equal(await reference.getAttribute("href"),
    "https://github.com/civita-network/civita-experimental-database-schema/blob/main/concrete-experimental-database-vocab/boundary_interface_types.json");

  // Related entities: the parent Test; Boundary Interface Types is listed among the controlled vocabularies.
  const related = page.locator("#resource-links .resource-link-group").filter({ hasText: "Related entities" });
  assert.deepEqual(await related.locator("button").allTextContents(), ["Tests"]);
  const vocabularyLinks = page.locator("#resource-links .resource-link-group").filter({ hasText: "Controlled vocabularies" });
  assert.ok((await vocabularyLinks.locator("button").allTextContents()).includes("Boundary Interface Types"));
  assert.equal(/synthetic|bearing_pad|moisture_sealing/i.test(await page.locator("main").textContent()), false);
  await related.getByRole("button", { name: "Tests", exact: true }).click();
  await page.waitForFunction(() => selected?.id === "tests" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.locator("#count").textContent(), "14 properties");
  assert.deepEqual(errors, []);
  await close();
});

function syntheticBoundaryInterfaceOverrides({ adopted = true, vocabulary } = {}) {
  const fixture = JSON.parse(readSchemaFile("tests/fixtures/synthetic_boundary_interfaces_resources.json"));
  assert.equal(fixture.metadata.synthetic, true);
  const schema = structuredClone(interfacesSchema);
  schema.$defs.boundary_interface_types.$defs = fixture.boundary_interface_type_definitions;
  schema.$defs.shared = { $defs: fixture.shared_definitions };
  const integrity = JSON.parse(readSchemaFile("boundary-interface-figures/integrity.json"));
  if (adopted) integrity.illustrations.synthetic_alpha = fixture.figure_integrity.illustrations.synthetic_alpha;
  return {
    fixture,
    overrides: {
      ...fixture.companion_files,
      "boundary_interfaces.schema.json": JSON.stringify(schema),
      "concrete-experimental-database-vocab/boundary_interface_types.json": JSON.stringify(vocabulary ?? fixture.boundary_interface_types),
      "boundary-interface-figures/integrity.json": JSON.stringify(integrity)
    }
  };
}

test("synthetic boundary interface definitions render through the generic definition field with BI-F13 companions", async () => {
  const { overrides } = syntheticBoundaryInterfaceOverrides();
  const { page, errors, close } = await open(overrides, undefined, page_url, { pinLocal: true });
  await select(page, "boundary_interface_types");
  assert.equal(await page.locator("#count").textContent(), "3 terms");
  assert.equal(await page.locator("#notice").isHidden(), true);
  await page.fill("#search", "lonely_ambiguous");
  assert.equal(await page.locator("#count").textContent(), "1 of 3 terms");
  await page.fill("#search", "");
  const alpha = await expand(entry(page.locator("#entries"), "synthetic_alpha"));
  const text = await alpha.textContent();
  for (const expected of ["Synthetic scope statement.", "Synthetic limitations statement.", "synthetic_alpha_term", "Ambiguous",
    "concrete-experimental-database-vocab/boundary_interface_types/synthetic_alpha/synthetic_alpha.md"]) {
    assert.ok(text.includes(expected), expected);
  }
  // The companion documentation links to the pinned revision; the adopted illustration is loaded from the asset path built
  // from the canonical identifier, at the same revision, with the caption.
  const companions = alpha.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Companion documentation/ }) });
  assert.equal(await companions.locator("a", { hasText: /synthetic_alpha\.md$/ }).getAttribute("href"),
    "https://github.com/civita-network/civita-experimental-database-schema/blob/" + TEST_REVISION +
    "/concrete-experimental-database-vocab/boundary_interface_types/synthetic_alpha/synthetic_alpha.md");
  const image = companions.locator(".figure-panel img");
  await image.waitFor({ state: "attached" });
  assert.equal(await image.getAttribute("src"), schemaPinnedRaw + "boundary-interface-figures/generated/synthetic_alpha.svg");
  assert.ok((await companions.locator("figcaption").textContent()).includes("Synthetic reference illustration."));
  const definition = alpha.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Definition$/ }) });
  const nested = definition.locator("details.nested-schema").filter({ hasText: "Nested properties" }).first();
  await nested.waitFor();
  await nested.locator("> summary").click();
  const parameters = await expand(entry(nested, "parameters"));
  const list = parameters.locator("details.nested-schema").filter({ hasText: "Nested properties" }).first();
  await list.locator("> summary").click();
  const width = await entry(list, "synthetic_width_mm").locator(".identifier").allTextContents();
  assert.ok(width.includes("mm") && width.includes("Required") && width.includes("number"), width.join());
  assert.ok((await entry(list, "synthetic_radius_mm").locator(".identifier").allTextContents()).includes("Conditional"));
  assert.equal(await definition.locator("h3", { hasText: "Applicable standards" }).count(), 0);
  assert.deepEqual(errors, []);
  await close();
});

// CIVITA-ADR-EDB-0018, BI-T07: the published platen, read from GitHub at a resolved commit (pinRevision).
const ACCEPTED_PLATEN_SVG = "e0b6e871ce401c375b7f41178aa86b9b60429f009b63d418269316f0cc6d7152";
test("Boundary Interface Types publishes the platen with its definition, documentation and adopted illustration", async () => {
  const figureRequests = [];
  const { page, errors, close } = await open();
  page.on("request", (request) => { if (/boundary-interface-figures\//.test(request.url())) figureRequests.push(request.url()); });
  try {
    await select(page, "boundary_interface_types");
    const sourceRef = (await page.locator("#source-link").getAttribute("href")).match(/\/blob\/([0-9a-f]{40})\//)?.[1];
    assert.ok(sourceRef);
    const vocabulary = JSON.parse(readSchemaFile("concrete-experimental-database-vocab/boundary_interface_types.json"));
    assert.equal(await page.locator("#count").textContent(), vocabulary.entries.length === 1 ? "1 term" : vocabulary.entries.length + " terms");
    assert.deepEqual(await page.locator("#entries details.entry .entry-title").allTextContents(), vocabulary.entries.map(({ term }) => term));
    const platen = await expand(entry(page.locator("#entries"), "platen"));
    const definition = platen.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Definition$/ }) });
    await definition.locator("details.nested-schema").first().waitFor();
    const companions = platen.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Companion documentation/ }) });
    assert.equal(await companions.locator("a", { hasText: /platen\.md$/ }).getAttribute("href"),
      "https://github.com/civita-network/civita-experimental-database-schema/blob/" + sourceRef +
      "/concrete-experimental-database-vocab/boundary_interface_types/platen/platen.md");
    const image = companions.locator(".figure-panel img");
    await image.waitFor({ state: "attached", timeout: 30000 });
    const src = await image.getAttribute("src");
    assert.equal(src, "https://raw.githubusercontent.com/civita-network/civita-experimental-database-schema/" + sourceRef +
      "/boundary-interface-figures/generated/platen.svg");
    await page.waitForFunction(() => document.querySelector(".figure-panel img")?.complete, null, { timeout: 30000 });
    assert.ok(await image.evaluate((node) => node.naturalWidth > 0));
    // The authoritative SVG at that commit is the accepted illustration (BI-T02 closure).
    const bytes = await page.evaluate(async (url) => {
      const buffer = await (await fetch(url, { credentials: "omit" })).arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", buffer);
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
    }, src);
    assert.equal(bytes, ACCEPTED_PLATEN_SVG);
    // The accepted caption, with its restricted markup rendered as elements, never as raw markup.
    const caption = companions.locator("figcaption .figure-caption-text");
    assert.equal(await caption.locator("code").first().textContent(), "platen");
    assert.deepEqual(await caption.locator("strong").allTextContents(), ["c", "n"]);
    assert.deepEqual(await caption.locator("sub").allTextContents(), ["x", "y", "z"]);
    const text = await caption.textContent();
    assert.equal(/`|\*\*|<sub>/.test(text), false);
    assert.ok(text.endsWith("Layer and film thicknesses are exaggerated for clarity."));
    const links = await companions.locator(".figure-links a").evaluateAll((nodes) => nodes.map((node) => node.href));
    for (const path of ["generated/platen.svg", "generated/platen.pdf", "tikz/platen.tex"]) {
      assert.ok(links.includes("https://github.com/civita-network/civita-experimental-database-schema/blob/" + sourceRef +
        "/boundary-interface-figures/" + path), path);
    }
    assert.ok(figureRequests.every((url) => url.includes("/" + sourceRef + "/")), figureRequests.join());
    assert.equal(/candidate_pending_adoption|bearing_pad|moisture_sealing/.test(await page.locator("main").textContent()), false);
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

test("BI-F13: unsafe or unadopted companion references are never followed", async () => {
  const fixture = JSON.parse(readSchemaFile("tests/fixtures/synthetic_boundary_interfaces_resources.json"));
  const cases = [
    ["https://example.invalid/x.svg", "URLs are not admissible"],
    ["//example.invalid/x.svg", "URLs are not admissible"],
    ["/boundary-interface-figures/generated/synthetic_alpha.svg", "absolute paths"],
    ["boundary-interface-figures/generated/../generated/synthetic_alpha.svg", "segments"],
    ["boundary-interface-figures\\generated\\synthetic_alpha.svg", "only / separates"],
    ["boundary-interface-figures/generated/synthetic_beta.svg", "must be boundary-interface-figures/generated/synthetic_alpha.svg"],
    ["boundary-interface-figures/tikz/synthetic_alpha.svg", "must be boundary-interface-figures/generated/synthetic_alpha.svg"]
  ];
  for (const [file, reason] of cases) {
    const vocabulary = structuredClone(fixture.boundary_interface_types);
    vocabulary.entries[0].illustrations[0].file = file;
    vocabulary.entries[0].documentation = ["https://example.invalid/doc.md", "concrete-experimental-database-vocab/boundary_interface_types/synthetic_beta/x.md"];
    const { overrides } = syntheticBoundaryInterfaceOverrides({ vocabulary });
    const external = [];
    const { page, errors, close } = await open(overrides, undefined, page_url, { pinLocal: true });
    page.on("request", (request) => { if (request.url().includes("example.invalid")) external.push(request.url()); });
    try {
      await select(page, "boundary_interface_types");
      const alpha = await expand(entry(page.locator("#entries"), "synthetic_alpha"));
      const companions = alpha.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Companion documentation/ }) });
      const text = await companions.textContent();
      assert.ok(text.includes("Illustration not shown (") && text.includes(reason), file + ": " + text);
      assert.equal(await companions.locator("img").count(), 0, file);
      assert.equal(await companions.locator("a").count(), 0, file);
      assert.equal((text.match(/Reference not shown/g) ?? []).length, 2);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
    } finally {
      await close();
    }
  }
  // A valid reference whose illustration is not adopted at the pinned revision is not shown.
  const { overrides } = syntheticBoundaryInterfaceOverrides({ adopted: false });
  const { page, errors, close } = await open(overrides, undefined, page_url, { pinLocal: true });
  try {
    await select(page, "boundary_interface_types");
    const alpha = await expand(entry(page.locator("#entries"), "synthetic_alpha"));
    const companions = alpha.locator(".entry-field").filter({ has: page.locator("h3", { hasText: /^Companion documentation/ }) });
    await companions.locator(".figure-error").waitFor();
    assert.match(await companions.textContent(), /not registered as adopted/);
    assert.equal(await companions.locator("img").count(), 0);
    // Types without illustrations show their entries without a figure.
    const beta = await expand(entry(page.locator("#entries"), "synthetic_beta"));
    assert.match(await beta.textContent(), /No companion documentation or illustration is referenced/);
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

test("mobile layout keeps Boundary Interfaces navigation usable", async () => {
  const { page, errors, close } = await open({}, { width: 390, height: 844 });
  await page.locator("#navigation-toggle").click();
  await page.locator("#navigation").waitFor({ state: "visible" });
  await select(page, "boundary-interfaces");
  assert.equal(await page.locator("#count").textContent(), "7 properties");
  assert.equal(await page.locator("#notice").isVisible(), true);
  assert.equal(await page.locator("#navigation").isHidden(), true);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.locator("#navigation-toggle").click();
  await page.locator("#navigation").waitFor({ state: "visible" });
  await select(page, "boundary_interface_types");
  const platen = await expand(entry(page.locator("#entries"), "platen"));
  await platen.locator(".figure-panel img").waitFor({ state: "attached", timeout: 30000 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  assert.deepEqual(errors, []);
  await close();
});

test("existing entities, vocabularies and libraries are unaffected", async () => {
  const { page, errors, close } = await open();
  assert.equal(await page.locator("#page-title").textContent(), "CIVITA Browser");
  await select(page, "geometry-library");
  assert.match(await page.locator("#count").textContent(), /geometry types$/);
  for (const [id, file, count] of [["specimens", "specimens.schema.json", "properties"],
    ["reinforcement-components", "reinforcement_components.schema.json", "properties"],
    ["reinforcement-layouts", "reinforcement_layouts.schema.json", "properties"]]) {
    await select(page, id);
    const expected = Object.keys(JSON.parse(readSchemaFile(file)).properties).length;
    assert.equal(await page.locator("#count").textContent(), expected + " " + count, id);
    assert.equal(await page.locator("#notice").isHidden(), true, id);
  }
  await select(page, "structural_form_types");
  const terms = JSON.parse(readSchemaFile("concrete-experimental-database-vocab/structural_form_types.json")).entries.length;
  assert.equal(await page.locator("#count").textContent(), terms + " terms");
  assert.equal(await page.locator("#empty").isHidden(), true);
  await select(page, "reinforcement-library");
  assert.match(await page.locator("#count").textContent(), /parametrizations$/);
  await select(page, "experimental-database");
  assert.match(await page.locator("#metadata").textContent(), /14 entities/);
  assert.deepEqual(errors, []);
  await close();
});

test("mobile layout keeps Tests navigation usable", async () => {
  const { page, errors, close } = await open({}, { width: 390, height: 844 });
  await page.locator("#navigation-toggle").click();
  await page.locator("#navigation").waitFor({ state: "visible" });
  await select(page, "tests");
  assert.equal(await page.locator("#count").textContent(), "14 properties");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  assert.deepEqual(errors, []);
  await close();
});

test("generic geometry companions use the SVG revision", async () => {
  const { page, close } = await open();
  try {
    await select(page, "geometry-library");
    const card = page.locator("#entries details.entry").first();
    await expand(card);
    const svg = new URL(await card.locator("img.geometry-figure").getAttribute("src"));
    const [, owner, repo, revision] = svg.pathname.split("/");
    assert.match(revision, /^[a-f0-9]{40}$/);
    const base = "https://github.com/" + owner + "/" + repo + "/blob/" + revision;
    const path = svg.pathname.split(revision)[1];
    assert.equal(await card.getByRole("link", { name: "PDF", exact: true }).getAttribute("href"),
      base + path.replace(/\.svg$/, ".pdf"));
    assert.equal(await card.getByRole("link", { name: "TikZ source" }).getAttribute("href"),
      base + path.replace("/generated/", "/tikz/").replace(/\.svg$/, ".tex"));
  } finally {
    await close();
  }
});

test("Geometry Standards is a controlled vocabulary with nine terms linked to the Geometry Library", async () => {
  const { page, errors, close } = await open();
  try {
    const registration = await page.evaluate(() => ({
      libraries: globalResources.library.map(({ id }) => id),
      vocabularies: globalResources.vocabulary.map(({ id }) => id),
      navigation: document.querySelector("#navigation").textContent
    }));
    assert.deepEqual(registration.libraries, ["geometry-library", "reinforcement-library"]);
    assert.deepEqual(registration.vocabularies, ["bar-designations", "geometry-standards", "units", "physical-quantities"]);
    assert.doesNotMatch(registration.navigation, /Standardized Geometry Library/);
    await select(page, "geometry-library");
    assert.equal(await page.locator("#count").textContent(), "8 geometry types");

    await select(page, "geometry-standards");
    assert.equal(await page.locator("#count").textContent(), "9 terms");
    assert.match(await page.locator("#metadata").textContent(), /civita\.common\.geometry_standards/);
    const identifiers = await page.locator("#entries .entry .identifier, #entries .entry code").allTextContents();
    for (const term of ["aashto_pci_type_i", "aashto_pci_type_iv", "aashto_pci_type_v", "aashto_pci_bt_54", "aashto_pci_bt_72"]) {
      assert.ok(identifiers.some((text) => text.includes(term)), term);
    }
    await page.locator("#search").fill("BT-63");
    assert.equal(await page.locator("#count").textContent(), "1 of 9 terms");
    await page.locator("#search").fill("approximate");
    assert.equal(await page.locator("#count").textContent(), "5 of 9 terms");
    await page.locator("#search").fill("");

    // General conventions only: no source, unit, geometry, or method specifics.
    assert.equal(await page.locator("#conventions-title").textContent(), "Vocabulary conventions");
    const conventions = await page.locator("#conventions-content").textContent();
    assert.match(conventions, /Units/);
    for (const specific of [/Original length/, /25\.4/, /AASHTO/, /PCI/, /A_exc_t/, /Area preserving/i, /Supporting references/, /Sources/]) {
      assert.doesNotMatch(conventions, specific, String(specific));
    }
    // Shared source metadata is shown once per source group.
    const groups = page.locator("#entries details.entry-group");
    assert.equal(await groups.count(), 2);
    for (const [index, reference] of [[0, "AASHTO I-Beams"], [1, "AASHTO-PCI Bulb-Tees"]]) {
      const group = groups.nth(index);
      await group.evaluate((node) => { node.open = true; });
      const record = group.locator("> .entry-group-children > details.group-record");
      assert.equal(await record.count(), 1);
      await record.locator("> summary").click();
      await record.locator("> .entry-body").waitFor();
      const text = await record.textContent();
      for (const expected of [reference, "revision Nov 11", "Verification references", "Brice", "SHA-256"]) assert.ok(text.includes(expected), expected);
    }
    // The equivalence formula belongs to the approximate entries only.
    const approximate = await expand(entry(page.locator("#entries"), "AASHTO-PCI BT-54"));
    const approximateText = await approximate.textContent();
    for (const expected of ["area_preserving_equivalent", "A_exc_t", "h_t_eq", "62.089", "Standard parameters (canonical units)"]) assert.ok(approximateText.includes(expected), expected);
    const exactText = await (await expand(entry(page.locator("#entries"), "AASHTO Type I"))).textContent();
    assert.ok(!exactText.includes("A_exc_t") && !exactText.includes("area_preserving_equivalent"));

    const card = entry(page.locator("#entries"), "AASHTO Type IV");
    await card.evaluate((node) => { for (let d = node.parentElement; d; d = d.parentElement) if (d.tagName === "DETAILS") d.open = true; });
    const body = await expand(card);
    const text = await body.textContent();
    for (const expected of ["exact", "1371.6", "152.4", "Contributor parameters", "length", "Appendix B-7"]) assert.ok(text.includes(expected), expected);
    await body.getByRole("button", { name: "GLOB-GEO0008 in Geometry Library" }).click();
    await page.waitForFunction(() => selected?.id === "geometry-library" && !request, null, { timeout: 30000 });
    await settled(page);
    assert.equal(await page.locator("#search").inputValue(), "GLOB-GEO0008");
    assert.equal(await page.locator("#count").textContent(), "1 of 8 geometry types");

    await select(page, "geometries");
    assert.match(await page.locator("main").textContent(), /geometry_standards\.json/);
    assert.doesNotMatch(await page.locator("main").textContent(), /standard_geometry_library|GLOB-SGEO/);
    assert.match(await page.locator("#resource-links").textContent(), /Geometry Standards/);
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

// CIVITA-ADR-INF-0007 (BR-LP-01 to BR-LP-08): the general Overview is the default landing page.
const OVERVIEW_SECTIONS = {
  "Global Resources": [
    ["Libraries", "Shared scientific definitions and parametrizations."],
    ["Controlled Vocabularies", "Standardized scientific terminology and classifications."]
  ],
  "CIVITA Components": [
    ["Experimental Database", "Experimental data structures and scientific definitions."],
    ["Computational Database", "Computational models, parameters, and simulation data."],
    ["Parameter Identification", "Model calibration methods and resources."],
    ["Validation", "Scientific assessment of model predictive capabilities."],
    ["Benchmarking", "Reference problems and computational comparisons."]
  ]
};
const landingGroup = (page, label) => page.locator("#landing > section.landing-group").filter({
  has: page.locator("> h2", { hasText: new RegExp("^" + label + "$") })
});
const landingSection = (page, label) => page.locator("#landing article.landing-section").filter({
  has: page.locator("> h3", { hasText: new RegExp("^" + label + "$") })
});

test("Overview is the default landing page with the approved heading, sections and provenance", async () => {
  const fetched = [];
  const { page, errors, close } = await open();
  page.on("request", (request) => fetched.push(request.url()));
  assert.equal(await page.evaluate(() => [initialResource, selected.id, selected.kind]).then((v) => v.join()), "overview,overview,landing");
  assert.equal(await page.title(), "Overview | CIVITA Browser");
  assert.equal(await page.locator("#page-title").textContent(), "CIVITA Browser");
  assert.equal(await page.locator("#expansion").textContent(), "Computational Infrastructure for Validation, Integration, Testing, and Assessment");
  assert.equal(await page.locator("#description").textContent(), "Explore the scientific resources, definitions, and data structures underlying CIVITA.");
  assert.equal(await page.locator("#breadcrumb").isHidden(), true);
  // The Overview has no single source and loads no resource: no GitHub source, Refresh, catalog or status.
  for (const id of ["#actions", "#catalog", "#overview", "#status-box", "#notice", "#metadata", "#conventions", "#associations"]) {
    assert.equal(await page.locator(id).isHidden(), true, id);
  }
  assert.equal(await page.locator("#landing").isVisible(), true);

  // Permanent first-level navigation item, current on the Overview.
  const first = page.locator("#navigation > .nav-group").first();
  assert.equal(await first.locator("button").textContent(), "Overview");
  assert.equal(await first.locator("button").getAttribute("aria-current"), "page");
  assert.deepEqual(await page.locator("#navigation > .nav-group > summary").allTextContents(), ["Global Resources", "CIVITA Components", "Applications"]);

  // Global Resources and the five components, in the approved order, with the approved descriptions.
  assert.deepEqual(await page.locator("#landing > section.landing-group > h2").allTextContents(), Object.keys(OVERVIEW_SECTIONS));
  for (const [group, sections] of Object.entries(OVERVIEW_SECTIONS)) {
    const block = landingGroup(page, group);
    assert.deepEqual(await block.locator("article.landing-section > h3").allTextContents(), sections.map(([label]) => label), group);
    assert.deepEqual(await block.locator("article.landing-section > .entry-description").allTextContents(), sections.map(([, text]) => text), group);
  }

  // Global categories list exactly the registered global resources.
  const globals = await page.evaluate(() => [globalResources.library.map(({ label }) => label), globalResources.vocabulary.map(({ label }) => label)]);
  assert.deepEqual(await landingSection(page, "Libraries").locator(".landing-links button").allTextContents(), globals[0]);
  assert.deepEqual(await landingSection(page, "Controlled Vocabularies").locator(".landing-links button").allTextContents(), globals[1]);

  // The other components keep Libraries, Controlled Vocabularies and Entities, including categories without published resources.
  for (const [label] of OVERVIEW_SECTIONS["CIVITA Components"].slice(1)) {
    const card = landingSection(page, label);
    assert.deepEqual(await card.locator("dt").allTextContents(), ["Libraries", "Controlled Vocabularies", "Entities"], label);
    assert.deepEqual(await card.locator("dd").allTextContents(), Array(3).fill("No published resources."), label);
    assert.equal(await card.locator("button").count(), 0, label);
  }
  // CIVITA-ADR-INF-0008: the Experimental Database section opens the Database Hierarchy and lists the entities in hierarchy
  // order, each with its associated vocabularies, without the former resource-type categories.
  const experimental = landingSection(page, "Experimental Database");
  assert.equal(await experimental.locator("dt").count(), 0);
  assert.deepEqual(await experimental.locator("> h3 button").allTextContents(), ["Experimental Database"]);
  assert.deepEqual(await experimental.locator(".landing-hierarchy button").evaluateAll((nodes) => nodes.map((node) => [node.textContent, node.dataset.resource])),
    [["Database hierarchy", "experimental-database"]]);
  const configured = await page.evaluate(() => experimentalResources.entity.map(({ id, vocabularies = [] }) => [id, vocabularies]));
  const items = experimental.locator(".landing-entities > li");
  assert.equal(await items.count(), configured.length);
  for (const [index, [id, vocabularies]] of configured.entries()) {
    const item = items.nth(index);
    assert.deepEqual(await item.locator("> button").evaluateAll((nodes) => nodes.map((node) => node.dataset.resource)), [id]);
    assert.deepEqual(await item.locator(".landing-links button").evaluateAll((nodes) => nodes.map((node) => node.dataset.resource)), vocabularies, id);
  }

  // Every registered resource is reachable from the Overview, and no link points elsewhere.
  const linked = [...new Set(await page.locator("#landing button").evaluateAll((nodes) => nodes.map((node) => node.dataset.resource)))].sort();
  const registered = await page.evaluate(() => [...routes.values()].filter(({ kind }) => kind !== "landing").map(({ id }) => id).sort());
  assert.deepEqual(linked, registered);

  // Navigational content only: no counts, percentages or development statuses.
  const text = await page.locator("#landing").textContent();
  assert.doesNotMatch(text, /\d|%|planned|in progress|under development|coming soon|draft/i);
  assert.equal(await page.locator("#landing .landing-provenance").textContent(),
    "Scientific resources are retrieved at runtime from the authoritative CIVITA repositories on GitHub. Each resource links to its GitHub source.");
  assert.deepEqual(fetched.filter((url) => url.endsWith(".json")), []);
  assert.deepEqual(errors, []);
  await close();
});

test("Overview sections navigate to their resources and the Overview item returns to the landing page", async () => {
  const { page, errors, close } = await open();
  const follow = async (section, label, id) => {
    await landingSection(page, section).getByRole("button", { name: label, exact: true }).click();
    await page.waitForFunction((target) => selected?.id === target && !request, id, { timeout: 30000 });
    await settled(page);
    assert.equal(await page.locator("#landing").isHidden(), true);
    assert.equal(await page.locator("#actions").isVisible(), true);
    assert.equal(await page.locator(`#navigation button[aria-current="page"]`).textContent(), label);
    assert.equal(await page.locator(`#navigation button[aria-current="page"]`).isVisible(), true, label + " revealed in navigation");
  };
  const home = async () => {
    await page.locator("#navigation > .nav-landing button").click();
    await settled(page);
    assert.equal(await page.evaluate(() => selected.id), "overview");
    assert.equal(await page.locator("#page-title").textContent(), "CIVITA Browser");
    assert.equal(await page.evaluate(() => document.activeElement.id), "page-title");
    for (const id of ["#landing", "#expansion"]) assert.equal(await page.locator(id).isVisible(), true, id);
    for (const id of ["#actions", "#catalog", "#overview", "#status-box", "#notice", "#resource-links"]) assert.equal(await page.locator(id).isHidden(), true, id);
  };

  await follow("Libraries", "Geometry Library", "geometry-library");
  assert.equal(await page.locator("#count").textContent(), "8 geometry types");
  await home();
  await follow("Controlled Vocabularies", "Geometry Standards", "geometry-standards");
  assert.match(await page.locator("#count").textContent(), /terms$/);
  await home();
  await follow("Experimental Database", "Tests", "tests");
  assert.equal(await page.locator("#count").textContent(), "14 properties");
  assert.equal(await page.locator("#notice").isVisible(), true);
  await home();
  await follow("Experimental Database", "Boundary Interfaces", "boundary-interfaces");
  assert.equal(await page.locator("#count").textContent(), "7 properties");
  await home();
  await follow("Experimental Database", "Structural Form Types", "structural_form_types");
  await home();
  await landingSection(page, "Experimental Database").locator("> h3 button").click();
  await page.waitForFunction(() => selected?.id === "experimental-database" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.locator("#overview").isVisible(), true);
  assert.match(await page.locator("#metadata").textContent(), /entities/);
  await home();
  // Selecting the current Overview again keeps it.
  await page.locator("#navigation > .nav-landing button").click();
  assert.equal(await page.evaluate(() => selected.id), "overview");
  assert.deepEqual(errors, []);
  await close();
});

test("narrow layout opens the Overview and keeps its navigation usable", async () => {
  const { page, errors, close } = await open({}, { width: 390, height: 844 });
  assert.equal(await page.locator("#page-title").textContent(), "CIVITA Browser");
  assert.equal(await page.locator("#navigation").isHidden(), true);
  assert.equal(await page.locator("#landing").isVisible(), true);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const widths = await page.locator("#landing article.landing-section").evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().right));
  assert.ok(widths.every((right) => right <= 390), widths.join());
  await landingSection(page, "Experimental Database").getByRole("button", { name: "Specimens", exact: true }).click();
  await page.waitForFunction(() => selected?.id === "specimens" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.match(await page.locator("#count").textContent(), /properties$/);
  await page.locator("#navigation-toggle").click();
  await page.locator("#navigation > .nav-landing button").click();
  await settled(page);
  assert.equal(await page.locator("#navigation").isHidden(), true);
  assert.equal(await page.locator("#landing").isVisible(), true);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  assert.deepEqual(errors, []);
  await close();
});

// CIVITA-ADR-INF-0008 (BR-ORG-01 to BR-ORG-12): entity-centered Experimental Database organization.
const hierarchy = JSON.parse(readSchemaFile("database_hierarchy.json"));
const vocabularyFolder = "concrete-experimental-database-vocab/";
function schemaVocabularyPaths(value, found = []) {
  if (Array.isArray(value)) value.forEach((item) => schemaVocabularyPaths(item, found));
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (key === "x-civita-vocabulary" && typeof item === "string") { if (!found.includes(item)) found.push(item); }
      else schemaVocabularyPaths(item, found);
    }
  }
  return found;
}
// Published resource inventory before the reorganization (Browser 2e361c4): identifier, kind and authoritative source;
// test_types was added with its first approved definition (CIVITA-ADR-EDB-0015), conditioning_types and
// conditioning_purposes with their approved terms (CIVITA-ADR-EDB-0016), and the Loading Histories entity with its twelve
// vocabularies (CIVITA-ADR-EDB-0021), and the Measurement Devices entity with its vocabulary (CIVITA-ADR-EDB-0022).
const BASELINE_INVENTORY = {
  "measurement-devices": ["entity", "civita-experimental-database-schema:measurement_devices.schema.json"],
  measurement_device_types: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/measurement_device_types.json"],
  "loading-histories": ["entity", "civita-experimental-database-schema:loading_histories.schema.json"],
  loading_categories: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/loading_categories.json"],
  loading_quantities: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/loading_quantities.json"],
  condition_bases: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/condition_bases.json"],
  loading_history_qualifiers: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/loading_history_qualifiers.json"],
  environmental_media: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/environmental_media.json"],
  chemical_species: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/chemical_species.json"],
  pressure_references: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/pressure_references.json"],
  boundary_interface_roles: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/boundary_interface_roles.json"],
  control_modes: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/control_modes.json"],
  control_transformations: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/control_transformations.json"],
  termination_criterion_types: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/termination_criterion_types.json"],
  temporal_parametrizations: ["vocabulary", "civita-experimental-database-schema:concrete-experimental-database-vocab/temporal_parametrizations.json"],
  "overview": ["landing", null],
  "geometry-library": ["library", "civita-schema:libraries/geometry/geometry_library.json"],
  "reinforcement-library": ["library", "civita-schema:libraries/reinforcements/reinforcement_library.json"],
  "bar-designations": ["vocabulary", "civita-schema:libraries/reinforcements/bar_designations.json"],
  "geometry-standards": ["vocabulary", "civita-schema:libraries/geometry/geometry_standards.json"],
  // CIVITA-ADR-0017: the CIVITA-wide Units Library, added to Global Resources after the reorganization.
  "units": ["vocabulary", "civita-schema:libraries/units/units_types.json"],
  // CIVITA-ADR-EDB-0023 and Task 08.10: the Data entity, its seven vocabularies and the Physical Quantities Library.
  "physical-quantities": ["vocabulary", "civita-schema:libraries/physical_quantities/physical_quantities.json"],
  "data": ["entity", "civita-experimental-database-schema:data.schema.json"],
  ...Object.fromEntries(["data_column_types", "statistical_descriptors", "data_column_roles", "source_presentation_types",
    "extraction_methods", "quantity_origins", "data_storage_types"].map((id) =>
    [id, ["vocabulary", "civita-experimental-database-schema:" + vocabularyFolder + id + ".json"]])),
  "experimental-database": ["overview", "civita-experimental-database-schema:database_hierarchy.json"],
  ...Object.fromEntries(["aggregate_types", "air_entrainment_types", "cement_types", "fiber_types", "fly_ash_classes",
    "hydration_accelerator_types", "materials_class", "reinforcement_material_types", "rheology_modifier_types",
    "structural_form_types", "superplasticizer_types", "water_reducer_types", "test_types", "conditioning_types",
    "conditioning_purposes", "boundary_interface_types"].map((id) =>
    [id, ["vocabulary", "civita-experimental-database-schema:" + vocabularyFolder + id + ".json"]])),
  "source-types": ["vocabulary", "civita-experimental-database-schema:" + vocabularyFolder + "source_types.json"],
  ...Object.fromEntries(["boundary_interfaces", "geometries", "keywords", "literature_sources", "material_batches",
    "printing_variables", "reinforcement_components", "reinforcement_layouts", "reinforcement_materials", "specimens", "tests"].map((key) =>
    [key.replace(/_/g, "-"), ["entity", "civita-experimental-database-schema:" + key + ".schema.json"]]))
};

test("published resource inventory, identifiers, sources and draft notices are unchanged by the reorganization", async () => {
  const { page, errors, close } = await open();
  const inventory = await page.evaluate(() => Object.fromEntries([...routes.values()].map((route) =>
    [route.id, [route.kind, route.source ? route.source.repository + ":" + route.source.path : null]])));
  assert.deepEqual(inventory, BASELINE_INVENTORY);
  const notices = await page.evaluate(() => [...routes.values()].filter((route) => route.notice).map((route) => route.id).sort());
  assert.deepEqual(notices, ["boundary-interfaces", "data", "loading-histories", "measurement-devices", "tests", "units"]);
  for (const id of unpublished) assert.equal(await page.evaluate((target) => routes.has(target), id), false, id);
  assert.deepEqual(errors, []);
  await close();
});

test("entities follow database_hierarchy.json and their vocabularies follow the schema references", async () => {
  const { page, errors, close } = await open();
  // BR-ORG-12: the root entity, then its children array; limited to the registered entities.
  const root = hierarchy.source_association.source_entity;
  assert.equal(root, "literature_sources");
  assert.equal(hierarchy.database_hierarchy[root].parent, undefined);
  const order = [root, ...hierarchy.database_hierarchy[root].children];
  assert.equal(new Set(order).size, order.length);
  assert.deepEqual([...order].sort(), Object.keys(hierarchy.database_hierarchy).sort());
  const configured = await page.evaluate(() => experimentalResources.entity.map(({ id, hierarchyKey, source, vocabularies = [] }) =>
    ({ id, hierarchyKey, path: source.path, vocabularies })));
  assert.deepEqual(configured.map(({ hierarchyKey }) => hierarchyKey), order.filter((key) => configured.some((item) => item.hierarchyKey === key)));
  assert.deepEqual(configured.map(({ hierarchyKey }) => hierarchyKey), ["literature_sources", "keywords", "material_batches", "geometries",
    "reinforcement_layouts", "reinforcement_materials", "reinforcement_components", "printing_variables", "specimens", "tests", "boundary_interfaces",
    "measurement_devices", "loading_histories", "data"]);
  // The navigation and the Overview show the same order.
  const labels = await page.evaluate(() => experimentalResources.entity.map(({ label }) => label));
  assert.deepEqual(await page.locator('#tree-experimental-database [data-kind="entity"]').allTextContents(), labels);
  assert.deepEqual(await landingSection(page, "Experimental Database").locator(".landing-entities > li > button").allTextContents(), labels);

  // BR-ORG-04, BR-ORG-08: associations are the registered vocabularies that each schema references, in schema order.
  const registered = await page.evaluate(() => experimentalResources.vocabulary.map(({ id, source }) => [source.path, id]));
  const byPath = new Map(registered);
  for (const { id, path, vocabularies } of configured) {
    const expected = schemaVocabularyPaths(JSON.parse(readSchemaFile(path))).map((reference) => byPath.get(reference)).filter(Boolean);
    assert.deepEqual(vocabularies, expected, id);
  }
  // Every registered vocabulary remains reachable through at least one entity.
  const associated = new Set(configured.flatMap(({ vocabularies }) => vocabularies));
  for (const [, id] of registered) assert.ok(associated.has(id), id);
  assert.deepEqual(errors, []);
  await close();
});

test("Experimental Database navigation is entity-centered without resource-type categories", async () => {
  const { page, errors, close } = await open();
  const tree = page.locator("#tree-experimental-database");
  // BR-ORG-02: no Libraries, Controlled Vocabularies or Entities categories beneath the Experimental Database.
  assert.equal(await tree.locator("details, summary").count(), 0);
  assert.equal(/^(Libraries|Controlled Vocabularies|Entities)$/m.test((await tree.locator("button").allTextContents()).join("\n")), false);
  const configured = await page.evaluate(() => experimentalResources.entity.map(({ id, label, vocabularies = [] }) => ({ id, label, vocabularies })));
  for (const { id, label, vocabularies } of configured) {
    const children = page.locator("#tree-" + id);
    if (!vocabularies.length) {
      // Entities without subordinate resources have no empty branch.
      assert.equal(await children.count(), 0, id);
      continue;
    }
    assert.equal(await children.isHidden(), true, id);
    const toggle = page.locator(`button.tree-toggle[aria-controls="tree-${id}"]`);
    assert.equal(await toggle.getAttribute("aria-expanded"), "false", id);
    assert.equal(await toggle.getAttribute("aria-label"), "Show " + label + " resources");
    const ids = await children.locator('[data-kind="vocabulary"]').evaluateAll((nodes) => nodes.map((node) => node.textContent));
    const labels = await page.evaluate((list) => list.map((item) => routes.get(item).label), vocabularies);
    assert.deepEqual(ids, labels, id);
  }

  // BR-ORG-03: Experimental Database still opens the Database Hierarchy page with its figure and sources.
  await page.locator("#navigation .tree-row > .tree-select", { hasText: /^Experimental Database$/ }).click();
  await page.waitForFunction(() => selected?.id === "experimental-database" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.locator("#overview").isVisible(), true);
  assert.equal(await page.locator("#overview-title").textContent(), "Database hierarchy");
  assert.match(await page.locator("#hierarchy-link").getAttribute("href"), /database_hierarchy\.json$/);
  assert.match(await page.locator("#hierarchy-image").getAttribute("src"), /civita-documentation\/main\/figs\/database_hierarchy\.png$/);
  assert.equal(await tree.isVisible(), true);

  // An entity without vocabularies opens directly.
  await tree.locator('[data-kind="entity"]', { hasText: /^Keywords$/ }).click();
  await page.waitForFunction(() => selected?.id === "keywords" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.locator("#breadcrumb").textContent(), "CIVITA ComponentsExperimental Database");
  assert.equal(await page.locator("#resource-links").isHidden(), true);

  // Selecting an entity opens its definition and expands its vocabularies; the vocabulary keeps its identifier and source.
  await tree.locator('[data-kind="entity"]', { hasText: /^Material Batches$/ }).click();
  await page.waitForFunction(() => selected?.id === "material-batches" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.locator("#page-title").textContent(), "Material Batches");
  assert.match(await page.locator("#metadata").textContent(), /Entity definition/);
  assert.equal(await page.locator("#tree-material-batches").isVisible(), true);
  await page.locator("#tree-material-batches button", { hasText: /^Cement Types$/ }).click();
  await page.waitForFunction(() => selected?.id === "cement_types" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.match(await page.locator("#count").textContent(), /terms$/);
  assert.equal(await page.locator("#breadcrumb").textContent(), "CIVITA ComponentsExperimental DatabaseMaterial Batches");
  assert.equal(await page.locator("#source-link").getAttribute("href"),
    "https://github.com/civita-network/civita-experimental-database-schema/blob/main/concrete-experimental-database-vocab/cement_types.json");
  assert.equal(await page.locator('#navigation [aria-current="page"]').textContent(), "Cement Types");
  // The toggle collapses and expands the branch.
  const toggle = page.locator('button.tree-toggle[aria-controls="tree-material-batches"]');
  await toggle.click();
  assert.equal(await page.locator("#tree-material-batches").isHidden(), true);
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  assert.deepEqual(errors, []);
  await close();
});

test("Global Resources and the other components keep their navigation", async () => {
  const { page, errors, close } = await open();
  const groups = await page.evaluate(() => {
    const [, global, components] = [...document.querySelectorAll("#navigation > *")];
    const categories = [...global.querySelectorAll(":scope > .tree-children > details")].map((category) =>
      [category.querySelector("summary").textContent, [...category.querySelectorAll(".resource")].map((node) => node.textContent)]);
    const planned = [...components.querySelectorAll(":scope > .tree-children > details")].map((component) =>
      [component.querySelector("summary").textContent.replace(" (Planned development)", ""),
        [...component.querySelectorAll(".tree-children > span.planned")].map((node) => node.textContent.replace(" (Planned development)", ""))]);
    return { categories, planned };
  });
  assert.deepEqual(groups.categories, [["Libraries", ["Geometry Library", "Reinforcement Library"]],
    ["Controlled Vocabularies", ["Bar Designations", "Geometry Standards", "Units", "Physical Quantities"]]]);
  assert.deepEqual(groups.planned, ["Computational Database", "Parameter Identification", "Validation", "Benchmarking"].map((label) =>
    [label, ["Libraries", "Controlled Vocabularies", "Entities"]]));
  // Global vocabularies and libraries are not duplicated within the Experimental Database (BR-ORG-07).
  assert.equal(await page.locator("#tree-experimental-database").locator("button", { hasText: /Geometry Library|Geometry Standards|Reinforcement Library|Bar Designations|^Units$/ }).count(), 0);
  await select(page, "geometry-standards");
  const related = page.locator("#resource-links .resource-link-group").filter({ hasText: "Related resources" });
  assert.deepEqual(await related.locator("button").allTextContents(), ["Geometry Library", "Geometries"]);
  assert.deepEqual(errors, []);
  await close();
});

test("entity pages give access to associated vocabularies, libraries and related entities", async () => {
  const { page, errors, close } = await open();
  const groups = () => page.locator("#resource-links .resource-link-group").evaluateAll((nodes) => nodes.map((node) =>
    [node.querySelector("span").textContent, [...node.querySelectorAll("button")].map((button) => button.textContent)]));
  const expected = {
    "literature-sources": [["Controlled vocabularies", ["Literature Source Types"]]],
    "material-batches": [["Controlled vocabularies", ["Material Classes", "Cement Types", "Fly Ash Classes", "Aggregate Types",
      "Superplasticizer Types", "Water Reducer Types", "Air Entrainment Types", "Rheology Modifier Types",
      "Hydration Accelerator Types", "Fiber Types"]]],
    "geometries": [["Controlled vocabularies", ["Geometry Standards"]], ["Libraries", ["Geometry Library"]]],
    "reinforcement-layouts": [["Related entities", ["Geometries", "Reinforcement Components"]]],
    "reinforcement-materials": [["Controlled vocabularies", ["Reinforcement Material Types"]]],
    "reinforcement-components": [["Controlled vocabularies", ["Bar Designations"]], ["Libraries", ["Reinforcement Library"]]],
    "specimens": [["Controlled vocabularies", ["Structural Form Types"]],
      ["Related entities", ["Material Batches", "Geometries", "Reinforcement Layouts", "Printing Variables"]]],
    "tests": [["Controlled vocabularies", ["Test Types", "Conditioning Types", "Conditioning Purposes"]], ["Related entities", ["Specimens"]]],
    "boundary-interfaces": [["Controlled vocabularies", ["Boundary Interface Types"]], ["Related entities", ["Tests"]]],
    // CIVITA-ADR-EDB-0022: the Measurement Device Types vocabulary, then the CIVITA-wide Units Library.
    "measurement-devices": [["Controlled vocabularies", ["Measurement Device Types", "Units"]], ["Related entities", ["Tests", "Loading Histories", "Data"]]],
    // CIVITA-ADR-EDB-0021: the twelve vocabularies in schema order, then the CIVITA-wide Units Library.
    "loading-histories": [["Controlled vocabularies", ["Loading Categories", "Loading Quantities", "Condition Bases",
      "Loading History Qualifiers", "Environmental Media", "Chemical Species", "Pressure References", "Boundary Interface Roles",
      "Control Modes", "Control Transformations", "Termination Criterion Types", "Temporal Parametrizations", "Units"]],
      ["Related entities", ["Tests", "Boundary Interfaces", "Measurement Devices"]]],
    // CIVITA-ADR-EDB-0023: the seven Data vocabularies in schema order, then the CIVITA-wide libraries.
    "data": [["Controlled vocabularies", ["Source Presentation Types", "Extraction Methods", "Quantity Origins", "Data Column Types",
      "Statistical Descriptors", "Data Column Roles", "Data Storage Types", "Physical Quantities", "Units"]],
      ["Related entities", ["Tests", "Measurement Devices"]]]
  };
  for (const id of await page.evaluate(() => experimentalResources.entity.map(({ id }) => id))) {
    await select(page, id);
    assert.deepEqual(await groups(), expected[id] ?? [], id);
  }
  // The printing configuration associations are still read from the hierarchy.
  await select(page, "printing-variables");
  await page.locator("#associations-list").waitFor();
  assert.equal(await page.locator("#associations-list li").count(), 4);

  // An associated vocabulary opens its single authoritative resource and is revealed beneath its entity.
  await select(page, "material-batches");
  await page.evaluate(() => revealInNavigation(routes.get("material-batches")));
  await page.locator('button.tree-toggle[aria-controls="tree-material-batches"]').click();
  assert.equal(await page.locator("#tree-material-batches").isHidden(), true);
  await page.locator("#resource-links").getByRole("button", { name: "Fiber Types", exact: true }).click();
  await page.waitForFunction(() => selected?.id === "fiber_types" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.locator("#tree-material-batches").isVisible(), true);
  assert.equal(await page.locator('#navigation [aria-current="page"]').isVisible(), true);
  const terms = JSON.parse(readSchemaFile(vocabularyFolder + "fiber_types.json")).entries.length;
  assert.equal(await page.locator("#count").textContent(), terms + " terms");
  // Global references remain functional.
  await select(page, "geometries");
  await page.locator("#resource-links").getByRole("button", { name: "Geometry Library", exact: true }).click();
  await page.waitForFunction(() => selected?.id === "geometry-library" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.match(await page.locator("#count").textContent(), /geometry types$/);
  assert.equal(await page.locator("#breadcrumb").textContent(), "Global ResourcesLibraries");
  assert.deepEqual(errors, []);
  await close();
});

test("related entities on every entity page follow the database hierarchy order", async () => {
  // BR-ORG-12 regression: Related entities are listed in the order of database_hierarchy.json.
  const { page, errors, close } = await open();
  const root = hierarchy.source_association.source_entity;
  const order = [root, ...hierarchy.database_hierarchy[root].children];
  const entities = await page.evaluate(() => experimentalResources.entity.map(({ id, label, hierarchyKey }) => ({ id, label, hierarchyKey })));
  const rank = new Map(entities.map(({ label, hierarchyKey }) => [label, order.indexOf(hierarchyKey)]));
  let checked = 0;
  for (const { id } of entities) {
    await select(page, id);
    const group = page.locator("#resource-links .resource-link-group").filter({ hasText: "Related entities" });
    if (!await group.count()) continue;
    const labels = await group.locator("button").allTextContents();
    const ranks = labels.map((label) => rank.get(label));
    assert.ok(ranks.every((value) => value >= 0), id);
    assert.deepEqual(ranks, [...ranks].sort((first, second) => first - second), id + ": " + labels.join(", "));
    checked++;
  }
  assert.equal(checked, 7);
  assert.deepEqual(errors, []);
  await close();
});

test("test-only shared association: a vocabulary listed under two entities keeps one canonical resource", async () => {
  // Presentation test only: Cement Types is temporarily listed under Specimens as well as Material Batches.
  const anchor = '          vocabularies: ["structural_form_types"],\n';
  assert.equal(pageSource.split(anchor).length, 2);
  const file = join(scratch, "shared-association.html");
  writeFileSync(file, pageSource.replace(anchor, '          vocabularies: ["structural_form_types", "cement_types"],\n'));
  const { page, errors, close } = await open({}, undefined, pathToFileURL(file).href);
  const placements = page.locator('#tree-experimental-database [data-kind="vocabulary"]', { hasText: /^Cement Types$/ });
  assert.equal(await placements.count(), 2);
  assert.equal(await page.evaluate(() => [...routes.keys()].filter((id) => id === "cement_types").length), 1);
  assert.equal(await page.evaluate(() => routes.size), Object.keys(BASELINE_INVENTORY).length);
  await page.evaluate(() => revealInNavigation(routes.get("specimens")));
  await page.locator('button.tree-toggle[aria-controls="tree-specimens"]').click();
  await page.locator("#tree-specimens button", { hasText: /^Cement Types$/ }).click();
  await page.waitForFunction(() => selected?.id === "cement_types" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.evaluate(() => selected === routes.get("cement_types")), true);
  assert.equal(await page.locator("#source-link").getAttribute("href"),
    "https://github.com/civita-network/civita-experimental-database-schema/blob/main/concrete-experimental-database-vocab/cement_types.json");
  // Both placements show the active resource.
  assert.deepEqual(await placements.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-current"))), ["page", "page"]);
  await select(page, "keywords");
  assert.deepEqual(await placements.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-current"))), [null, null]);
  assert.deepEqual(errors, []);
  await close();
});

test("entity navigation is keyboard accessible", async () => {
  const { page, errors, close } = await open();
  await page.locator('button.tree-toggle[aria-controls="tree-experimental-database"]').focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#tree-experimental-database").isVisible(), true);
  const toggle = page.locator('button.tree-toggle[aria-controls="tree-reinforcement-materials"]');
  await toggle.focus();
  await page.keyboard.press("Enter");
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Reinforcement Material Types");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => selected?.id === "reinforcement_material_types" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.evaluate(() => document.activeElement.id), "page-title");
  assert.deepEqual(errors, []);
  await close();
});

test("narrow layout keeps entity navigation usable without horizontal overflow", async () => {
  const { page, errors, close } = await open({}, { width: 390, height: 844 });
  await page.locator("#navigation-toggle").click();
  await page.locator('button.tree-toggle[aria-controls="tree-experimental-database"]').click();
  await page.locator('button.tree-toggle[aria-controls="tree-material-batches"]').click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const rows = await page.locator("#navigation .tree-row, #navigation .resource").evaluateAll((nodes) =>
    nodes.filter((node) => node.getClientRects().length).map((node) => node.getBoundingClientRect().right));
  assert.ok(rows.every((right) => right <= 390), rows.join());
  await page.locator("#tree-material-batches button", { hasText: /^Aggregate Types$/ }).click();
  await page.waitForFunction(() => selected?.id === "aggregate_types" && !request, null, { timeout: 30000 });
  await settled(page);
  assert.equal(await page.locator("#navigation").isHidden(), true);
  await page.locator("#navigation-toggle").click();
  await page.locator("#navigation > .nav-landing button").click();
  await settled(page);
  const widths = await page.locator("#landing .landing-entities").evaluateAll((lists) => lists.map((list) => list.getBoundingClientRect().right));
  assert.ok(widths.every((right) => right <= 390), widths.join());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  assert.deepEqual(errors, []);
  await close();
});

// CIVITA-ADR-0017 (Task 08.09, UL-T00): the CIVITA-wide Units Library under Global Resources -> Controlled Vocabularies.
const unitsRaw = "https://raw.githubusercontent.com/civita-network/civita-schema/main/libraries/units/units_types.json";
const unitsTransferSha256 = "a132c6d71fac98cb696b85910e5931967ee12824b820ce2c97e8a27c555a1a90";
async function authoritativeUnits() {
  const response = await fetch(unitsRaw, { cache: "no-store" });
  assert.equal(response.ok, true, "civita-schema units_types.json HTTP " + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  return { bytes, data: JSON.parse(bytes.toString("utf8")) };
}

test("Units is a global controlled vocabulary showing every authoritative identifier and its metadata", async () => {
  const { bytes, data } = await authoritativeUnits();
  const { createHash } = await import("node:crypto");
  // The Browser reads the transferred file unchanged; a later approved revision updates this expectation.
  assert.equal(createHash("sha256").update(bytes).digest("hex"), unitsTransferSha256);
  const { page, errors, close } = await open();
  try {
    const route = await page.evaluate(() => {
      const units = routes.get("units");
      return { kind: units.kind, label: units.label, source: units.source, pinned: units.pinRevision };
    });
    assert.deepEqual(route, { kind: "vocabulary", label: "Units", pinned: true,
      source: { owner: "civita-network", repository: "civita-schema", ref: "main", path: "libraries/units/units_types.json" } });
    // Navigation: Global Resources -> Controlled Vocabularies -> Units, never under the Experimental Database.
    const path = await page.evaluate(() => {
      const button = routes.get("units").button;
      const labels = [];
      for (let node = button.parentElement; node; node = node.parentElement) {
        if (node.tagName === "DETAILS") labels.unshift(node.querySelector(":scope > summary").textContent.trim());
      }
      return labels;
    });
    assert.deepEqual(path, ["Global Resources", "Controlled Vocabularies"]);
    assert.equal(await page.locator("#tree-experimental-database").locator("button", { hasText: /^Units$/ }).count(), 0);

    await select(page, "units");
    assert.equal(await page.locator("#page-title").textContent(), "Units");
    const total = data.entries.length;
    assert.equal(total, 285);
    assert.equal(await page.locator("#count").textContent(), total + " units");
    assert.equal(await page.locator("#catalog-title").textContent(), "Unit identifiers");
    // Every identifier, in authoritative order.
    const shown = await page.locator("#entries details.entry .entry-title").allTextContents();
    assert.deepEqual(shown, data.entries);
    // File-level metadata.
    const metadata = await page.locator("#metadata").textContent();
    assert.match(metadata, /units/);
    assert.match(metadata, /Version 1\.0/);
    assert.equal(await page.locator("#description").textContent(), data.description);
    assert.match(await page.locator("#notice").textContent(), /CIVITA-wide Units Library/);
    assert.equal(await page.locator("#conventions-title").textContent(), "Vocabulary metadata");
    const notes = await page.locator("#conventions-content").textContent();
    assert.ok(notes.includes(data.naming_convention) && notes.includes(data.vocabulary_name));
    // Authoritative sources: GitHub source resolved to one civita-schema commit, JSON, provenance and README.
    assert.match(await page.locator("#source-link").getAttribute("href"),
      /^https:\/\/github\.com\/civita-network\/civita-schema\/blob\/[0-9a-f]{40}\/libraries\/units\/units_types\.json$/);
    const documents = page.locator("#resource-links .resource-link-group").filter({ hasText: "Authoritative sources" }).locator("a");
    assert.deepEqual(await documents.allTextContents(), ["Units Library JSON", "Transfer provenance", "README"]);
    const jsonLink = await documents.first().getAttribute("href");
    assert.match(jsonLink, /\/civita-schema\/blob\/[0-9a-f]{40}\/libraries\/units\/units_types\.json$/);
    // The linked revision serves the complete file byte for byte (raw download).
    const raw = jsonLink.replace("https://github.com/", "https://raw.githubusercontent.com/").replace("/blob/", "/");
    const downloaded = Buffer.from(await (await fetch(raw)).arrayBuffer());
    assert.equal(downloaded.equals(bytes), true);

    // Search (case-insensitive, as for every vocabulary) and the identifier filter.
    await page.locator("#search").fill("MPa");
    const mpa = data.entries.filter((unit) => unit.toLowerCase().replace(/[_-]/g, " ").includes("mpa"));
    assert.equal(await page.locator("#count").textContent(), mpa.length + " of " + total + " units");
    assert.deepEqual(await page.locator("#entries details.entry:visible .entry-title").allTextContents(), mpa);
    await page.locator("#search").fill("no such unit");
    assert.equal(await page.locator("#count").textContent(), "0 of " + total + " units");
    await page.locator("#search").fill("");
    assert.equal(await page.locator("#filter-label").textContent(), "Identifier starts with");
    const kChoice = await page.locator("#filter option", { hasText: /^K$/ }).getAttribute("value");
    await page.locator("#filter").selectOption(kChoice);
    const startsWithK = data.entries.filter((unit) => unit[0].toUpperCase() === "K");
    assert.equal(await page.locator("#count").textContent(), startsWithK.length + " of " + total + " units");
    await page.locator("#filter").selectOption("");
    assert.equal(await page.locator("#count").textContent(), total + " units");

    // The Overview lists Units under Controlled Vocabularies.
    await select(page, "overview");
    const vocabularies = await landingSection(page, "Controlled Vocabularies").locator("button, a").allTextContents();
    assert.ok(vocabularies.includes("Units"), vocabularies.join(", "));
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

test("Units does not duplicate unit definitions in the Browser source", () => {
  // Identifiers are read from civita-schema at runtime; the page source holds none of the distinctive entries.
  for (const unit of ["yyyy-mm-dd_hh-mm-ss", "N_mm_mm2", "mW_mmK", "cal_gC", "microstrain_per_day", "eco_points"]) {
    assert.equal(pageSource.includes('"' + unit + '"'), false, unit);
  }
});

test("mobile layout keeps the Units vocabulary usable without horizontal overflow", async () => {
  for (const width of [390, 360]) {
    const { page, errors, close } = await open({}, { width, height: 800 });
    try {
      await select(page, "units");
      assert.equal(await page.locator("#count").textContent(), "285 units");
      await page.locator("#search").fill("degC");
      assert.equal(await page.locator("#count").textContent(), "1 of 285 units");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, "horizontal overflow " + overflow + " px at " + width + " px");
      assert.ok(await page.locator("#source-link").isVisible());
      assert.ok(await page.locator("#resource-links a", { hasText: "Units Library JSON" }).isVisible());
      assert.deepEqual(errors, []);
    } finally {
      await close();
    }
  }
});

// CIVITA-ADR-EDB-0021: Loading Histories entity, its twelve vocabularies and the interactive illustration of the nine
// temporal parametrizations. The illustration must use the temporal module of the schema repository, imported at the
// resolved commit of the displayed vocabulary; the expected drawings are derived here from the approved conventions.
const loadingHistoriesVocabularies = ["loading_categories", "loading_quantities", "condition_bases", "loading_history_qualifiers",
  "environmental_media", "chemical_species", "pressure_references", "boundary_interface_roles", "control_modes",
  "control_transformations", "termination_criterion_types", "temporal_parametrizations"];
const temporalModulePath = "tools/loading_histories/temporal.mjs";

test("Loading Histories is registered after Boundary Interfaces with its notice and its twelve vocabularies", async () => {
  const { page, errors, close } = await open();
  try {
    const route = await page.evaluate(() => {
      const { kind, source, notice, vocabularies, related, hierarchyKey } = routes.get("loading-histories");
      return { kind, source, notice, vocabularies, related, hierarchyKey };
    });
    assert.equal(route.kind, "entity");
    assert.equal(route.hierarchyKey, "loading_histories");
    assert.equal(route.source.path, "loading_histories.schema.json");
    assert.deepEqual(route.vocabularies, loadingHistoriesVocabularies);
    assert.match(route.notice, /CIVITA-ADR-EDB-0021/);
    assert.match(route.notice, /not a formal release/);
    assert.match(route.notice, /Measurement Device references are resolved/);
    assert.match(route.notice, /other dataset-level checks/);
    await select(page, "loading-histories");
    assert.equal(await page.locator("#page-title").textContent(), "Loading Histories");
    assert.equal(await page.locator("#notice").isVisible(), true);
    const schema = JSON.parse(readSchemaFile("loading_histories.schema.json"));
    assert.match(await page.locator("#count").textContent(), new RegExp("^" + Object.keys(schema.properties).length + " properties"));
    // The legacy loading mode vocabulary is superseded and not registered.
    assert.equal(await page.evaluate(() => routes.has("loading_mode_types")), false);
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

test("each Loading Histories vocabulary lists every authoritative term", async () => {
  const { page, errors, close } = await open();
  try {
    for (const id of loadingHistoriesVocabularies) {
      await select(page, id);
      const entries = JSON.parse(readSchemaFile(vocabularyFolder + id + ".json")).entries;
      assert.equal(await page.locator("#count").textContent(), entries.length + " terms", id);
      const identifiers = await page.locator("#entries details.entry .identifier").allTextContents();
      for (const { term } of entries) assert.ok(identifiers.includes(term), id + ": " + term);
    }
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

async function openTemporalTerm(page, term) {
  const card = page.locator("#entries details.entry").filter({
    has: page.locator(".identifier", { hasText: new RegExp("^" + term + "$") })
  }).first();
  const body = await expand(card);
  const preview = body.locator(".temporal-preview");
  await preview.waitFor();
  await page.waitForFunction((node) => {
    const status = node.querySelector('p[role="status"]');
    return status && status.textContent !== "Evaluating…";
  }, await preview.elementHandle(), { timeout: 30000 });
  return preview;
}

const markerCounts = (preview) => preview.locator("svg").evaluate((svg) => ({
  polylines: svg.querySelectorAll("polyline").length,
  bands: svg.querySelectorAll("rect[data-band]").length,
  filled: svg.querySelectorAll('circle[data-marker="filled"]').length,
  open: svg.querySelectorAll('circle[data-marker="open"]').length
}));

test("Temporal Parametrizations draws every parametrization with the temporal module at the vocabulary commit", async () => {
  const moduleRequests = [];
  const { page, errors, close } = await open();
  page.on("request", (request) => { if (request.url().endsWith(temporalModulePath)) moduleRequests.push(request.url()); });
  try {
    await select(page, "temporal_parametrizations");
    // The vocabulary is read at a resolved commit (pinRevision); its source link names that commit.
    const sourceRef = (await page.locator("#source-link").getAttribute("href")).match(/\/blob\/([0-9a-f]{40})\//)?.[1];
    assert.ok(sourceRef);
    const terms = JSON.parse(readSchemaFile(vocabularyFolder + "temporal_parametrizations.json")).entries.map(({ term }) => term);
    assert.equal(terms.length, 9);
    for (const term of terms) {
      const preview = await openTemporalTerm(page, term);
      assert.equal(await preview.locator(".temporal-message.error").count(), 0, term);
      const counts = await markerCounts(preview);
      assert.ok(counts.polylines + counts.bands + counts.filled > 0, term);
    }
    // One import per commit, from the authoritative repository at a resolved 40-hex commit.
    assert.equal(moduleRequests.length, 1);
    assert.match(moduleRequests[0], new RegExp("^https://raw\\.githubusercontent\\.com/civita-network/" +
      "civita-experimental-database-schema/[0-9a-f]{40}/" + temporalModulePath.replace(/\./g, "\\.") + "$"));
    assert.ok(moduleRequests[0].includes("/" + sourceRef + "/"));
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

test("temporal illustration follows the marker conventions and draws large cycle counts as an envelope", async () => {
  // The temporal module is imported from the local Experimental Database checkout at a pinned test revision.
  const { page, errors, close } = await open({}, undefined, undefined, { pinLocal: true });
  try {
    await select(page, "temporal_parametrizations");
    // Rectangular, ten cycles starting at the upper level: every jump has an open marker at the excluded endpoint
    // (two per cycle, minus the terminal boundary, where no new cycle starts), and no line crosses a jump. Each of the
    // twenty levels starts with a filled marker, and the terminal value (left limit) is filled.
    let preview = await openTemporalTerm(page, "rectangular");
    assert.deepEqual(await markerCounts(preview), { polylines: 20, bands: 0, filled: 21, open: 19 });
    // Repeated sequence of two continuous linear constituents: filled markers only at the beginning and terminal value.
    preview = await openTemporalTerm(page, "repeated_sequence");
    const sequence = await markerCounts(preview);
    assert.equal(sequence.open, 0);
    assert.equal(sequence.filled, 2);
    // Tabulated without interpolation: discrete markers only.
    preview = await openTemporalTerm(page, "tabulated");
    assert.deepEqual(await markerCounts(preview), { polylines: 0, bands: 0, filled: 4, open: 0 });
    // Sinusoidal, two million cycles: an envelope instead of individual cycles, rendered promptly.
    preview = await openTemporalTerm(page, "sinusoidal");
    assert.deepEqual(await markerCounts(preview), { polylines: 0, bands: 1, filled: 0, open: 0 });
    assert.match(await preview.locator('p[role="status"]').textContent(), /drawn as their envelope/);
    // Zooming to the first second resolves five cycles, beginning at the minimum (zero phase, cosine convention).
    const inputs = preview.locator("input");
    await inputs.nth(0).fill("0");
    await inputs.nth(1).fill("1");
    const started = Date.now();
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => node.querySelectorAll("svg polyline").length === 1, await preview.elementHandle());
    assert.ok(Date.now() - started < 5000);
    assert.match(await preview.locator('p[role="status"]').textContent(), /Stage 1: cycles in view 5\./);
    const lowest = await preview.locator("svg").evaluate((svg) => {
      const points = svg.querySelector("polyline").getAttribute("points").trim().split(" ").map((pair) => pair.split(",").map(Number));
      const maxY = Math.max(...points.map(([, y]) => y));
      return Math.abs(points[0][1] - maxY) < 0.5;
    });
    assert.equal(lowest, true);
    // Redundant parameters that disagree (LH-R03): a quantified warning, and the stage is neither reconstructed nor drawn.
    await preview.locator("textarea").fill(JSON.stringify({ type: "sinusoidal", begin_time: 0,
      parameters: { minimum_value: 0, maximum_value: 1, frequency: 2, period: 1, phase: 0, number_of_cycles: 1 } }));
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => /periodic_relation_inconsistent/.test(node.textContent), await preview.locator('p[role="status"]').elementHandle());
    assert.match(await preview.locator('p[role="status"]').textContent(), /warning periodic_relation_inconsistent/);
    assert.match(await preview.locator('p[role="status"]').textContent(), /not numerically reconstructed/);
    assert.equal(await preview.locator("svg polyline, svg circle, svg rect").count(), 0);
    // A definite contradiction remains an error and draws nothing.
    await preview.locator("textarea").fill(JSON.stringify({ type: "linear", parameters: { initial_value: 0, final_value: 1, rate: -1 } }));
    await preview.getByRole("button", { name: "Draw" }).click();
    await preview.locator(".temporal-message.error").waitFor();
    assert.match(await preview.locator(".temporal-message.error").textContent(), /linear_duration_nonpositive/);
    assert.equal(await preview.locator("svg > *").count(), 0);
    // LH-F17: a beginning derived from the end, the period and the number of cycles overlaps the preceding stage, a
    // definitive contradiction shown as an error with nothing drawn.
    const constant = { type: "constant", begin_time: 0, end_time: 5, parameters: { value: 1 } };
    await preview.locator("textarea").fill(JSON.stringify({ temporal_evolution: [constant, { type: "sinusoidal", end_time: 6,
      parameters: { minimum_value: 0, maximum_value: 2, period: 4, number_of_cycles: 1, phase: 0 } }] }));
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => /stage_overlap/.test(node.textContent), await preview.locator('p[role="status"]').elementHandle());
    assert.match(await preview.locator(".temporal-message.error").textContent(), /stage_overlap.*derived/);
    assert.equal(await preview.locator("svg > *").count(), 0);
    // LH-F19: an unresolved tabulated domain is a warning, not an overlap; the candidates are stated.
    await preview.locator("textarea").fill(JSON.stringify({ temporal_evolution: [{ ...constant, end_time: 1 },
      { type: "tabulated", begin_time: 0.5, parameters: { values: [[1, 1], [2, 3]], interpolation: "linear" } }] }));
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => /domain unresolved/.test(node.textContent), await preview.locator('p[role="status"]').elementHandle());
    const unresolved = await preview.locator('p[role="status"]').textContent();
    assert.match(unresolved, /tabulated_endpoint_inconsistent/);
    assert.match(unresolved, /Stage 2: temporal domain unresolved \(candidate beginnings 0\.5, 1; candidate ends 2; established 1 to 2\)/);
    assert.doesNotMatch(unresolved, /stage_overlap/);
    assert.equal(await preview.locator(".temporal-message.error").count(), 0);
    // LH-F21: an event-dependent stage followed by a stage of unknown beginning shows the initial point only; no
    // conditional continuation of the prescribed law is drawn.
    await preview.locator("textarea").fill(JSON.stringify({ temporal_evolution: [{ type: "linear", begin_time: 0, end_time: 10,
      parameters: { initial_value: 0, rate: 1 }, termination_criteria: [{ type: "specimen_failure" }] },
      { type: "constant", parameters: { value: 3 } }] }));
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => /Stage 2 is not placed/.test(node.textContent), await preview.locator('p[role="status"]').elementHandle());
    assert.equal(await preview.locator("svg polyline").count(), 0);
    assert.match(await preview.locator('p[role="status"]').textContent(), /only the initial value is shown/);
    // LH-R09 / LH-R10: in a fractional final repetition (A 10 N on [0, 2], a point 30 N at 2 s, B 20 N on [2, 4]; T = 4 s,
    // N = 1.5) the incoming constituent B governs 2 s, where the point is excluded (open); at the terminal time 6 s B is not
    // activated and the explicitly included point governs (filled 30 N above the left limit 10 N); nothing is drawn beyond 6 s.
    await preview.locator("textarea").fill(JSON.stringify({ temporal_evolution: [{ type: "repeated_sequence", begin_time: 0,
      parameters: { period: 4, number_of_cycles: 1.5, sequence: [{ type: "constant", begin_time: 0, end_time: 2, parameters: { value: 10 } },
        { type: "tabulated", parameters: { values: [[2, 30]] } }, { type: "constant", begin_time: 2, end_time: 4, parameters: { value: 20 } }] } }] }));
    // The time window of the previous drawing is kept; show the complete history.
    await preview.getByLabel("From t (s)").fill("0");
    await preview.getByLabel("To t (s)").fill("6");
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => node.querySelectorAll("svg polyline").length === 3, await preview.elementHandle());
    const terminal = await preview.locator("svg").evaluate((svg) => {
      const at = (kind) => [...svg.querySelectorAll('circle[data-marker="' + kind + '"]')].map((c) => [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))]);
      const ends = [...svg.querySelectorAll("polyline")].map((line) => line.getAttribute("points").trim().split(" ").map((pair) => pair.split(",").map(Number)));
      return { filled: at("filled"), open: at("open"), ends };
    });
    const right = Math.max(...terminal.ends.flat().map(([x]) => x));
    const last = terminal.ends.find((line) => line.at(-1)[0] === right).at(-1);
    const point = terminal.filled.filter(([x]) => Math.abs(x - right) < 0.5).sort((a, b) => a[1] - b[1]);
    assert.ok(point.length >= 1 && point[0][1] < last[1], "the terminal point 30 N lies above the left limit 10 N: " + JSON.stringify(terminal));
    assert.equal(terminal.open.length, 1, "the excluded point at the internal boundary 2 s: " + JSON.stringify(terminal));
    assert.ok(terminal.open[0][0] < right && terminal.open[0][1] < last[1]);
    assert.equal(await preview.locator(".temporal-message.error").count(), 0);
    // LH-R10: two point stages at the same time are a structural chronology error; no value is selected and nothing is drawn.
    await preview.locator("textarea").fill(JSON.stringify({ temporal_evolution: [constant,
      { type: "tabulated", parameters: { values: [[5, 10]] } }, { type: "tabulated", parameters: { values: [[5, 20]] } }] }));
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => /stage_point_domain_duplicate/.test(node.textContent), await preview.locator('p[role="status"]').elementHandle());
    assert.equal(await preview.locator("svg > *").count(), 0);
    // A point inside the interior of an interval stage is an error.
    await preview.locator("textarea").fill(JSON.stringify({ temporal_evolution: [constant, { type: "tabulated", parameters: { values: [[2, 7]] } }] }));
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => /stage_overlap/.test(node.textContent), await preview.locator('p[role="status"]').elementHandle());
    assert.equal(await preview.locator("svg > *").count(), 0);
    // LH-F25 / LH-R09.11: at an interstage boundary (1 kN on [0, 1], 3 kN on [1, 2]) the incoming stage governs; its value is
    // the filled marker and the overridden outgoing endpoint is open. The terminal value of the history (3 kN at 2 s) is filled.
    const markers = async () => preview.locator("svg").evaluate((svg) => {
      const at = (kind) => [...svg.querySelectorAll('circle[data-marker="' + kind + '"]')].map((c) => [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))]);
      return { filled: at("filled"), open: at("open") };
    });
    await preview.locator("textarea").fill(JSON.stringify({ temporal_evolution: [{ type: "constant", begin_time: 0, end_time: 1, parameters: { value: 1 } },
      { type: "constant", begin_time: 1, end_time: 2, parameters: { value: 3 } }] }));
    await preview.getByLabel("From t (s)").fill("0");
    await preview.getByLabel("To t (s)").fill("2");
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => node.querySelectorAll("svg polyline").length === 2, await preview.elementHandle());
    const boundary = await markers();
    const middle = (boundary.filled.map(([x]) => x).reduce((a, b) => Math.max(a, b)) + boundary.filled.map(([x]) => x).reduce((a, b) => Math.min(a, b))) / 2;
    const atBoundary = (list) => list.filter(([x]) => Math.abs(x - middle) < 0.5);
    assert.equal(atBoundary(boundary.filled).length, 1, "one filled marker at the shared boundary: " + JSON.stringify(boundary));
    assert.equal(atBoundary(boundary.open).length, 1, "the overridden outgoing endpoint is open: " + JSON.stringify(boundary));
    assert.ok(atBoundary(boundary.filled)[0][1] < atBoundary(boundary.open)[0][1], "the filled marker is the incoming 3 kN, above the open 1 kN");
    assert.equal(boundary.filled.length, 3, "beginning, governing incoming value and terminal value");
    // A continuous boundary (1 kN on both sides) is marked once, filled.
    await preview.locator("textarea").fill(JSON.stringify({ temporal_evolution: [{ type: "constant", begin_time: 0, end_time: 1, parameters: { value: 1 } },
      { type: "linear", begin_time: 1, end_time: 2, parameters: { initial_value: 1, rate: 2 } }] }));
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => node.querySelectorAll("svg polyline").length === 2 && node.querySelectorAll('circle[data-marker="open"]').length === 0 &&
      node.querySelectorAll('circle[data-marker="filled"]').length === 3, await preview.elementHandle());
    // LH-R15: a sequence with period 0.7 s and three repetitions (derived end 2.0999999999999996 s) followed by a stage beginning
    // at 2.1 s: the incoming stage governs the equivalent coordinate (filled 8 kN); the sequence terminal value is open; no
    // additional repetition is drawn.
    await preview.locator("textarea").fill(JSON.stringify({ temporal_evolution: [{ type: "repeated_sequence", begin_time: 0,
      parameters: { period: 0.7, number_of_cycles: 3, sequence: [{ type: "linear", begin_time: 0, end_time: 0.35, parameters: { initial_value: 0, rate: 2 } },
        { type: "constant", begin_time: 0.35, end_time: 0.7, parameters: { value: 5 } }] } },
      { type: "constant", begin_time: 2.1, end_time: 3, parameters: { value: 8 } }] }));
    await preview.getByLabel("From t (s)").fill("0");
    await preview.getByLabel("To t (s)").fill("3");
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => node.querySelectorAll("svg polyline").length === 7, await preview.elementHandle());
    const sequenceBoundary = await markers();
    const ends = await preview.locator("svg").evaluate((svg) => [...svg.querySelectorAll("polyline")].map((line) =>
      line.getAttribute("points").trim().split(" ").map((pair) => pair.split(",").map(Number))));
    const switchX = ends[6][0][0];
    assert.equal(sequenceBoundary.filled.filter(([x]) => Math.abs(x - switchX) < 0.5).length, 1, JSON.stringify(sequenceBoundary));
    assert.equal(sequenceBoundary.open.filter(([x]) => Math.abs(x - switchX) < 0.5).length, 1, JSON.stringify(sequenceBoundary));
    assert.ok(ends.slice(0, 6).every((line) => line.every(([x]) => x <= switchX + 0.5)), "no additional repetition beyond the terminal coordinate");
    // LH-R12: an executed terminal point constituent coinciding with a top-level point is a structural chronology error.
    await preview.locator("textarea").fill(JSON.stringify({ temporal_evolution: [{ type: "repeated_sequence", begin_time: 0,
      parameters: { period: 1, number_of_cycles: 3, sequence: [{ type: "constant", begin_time: 0, end_time: 1, parameters: { value: 1 } },
        { type: "tabulated", parameters: { values: [[1, 5]] } }] } }, { type: "tabulated", parameters: { values: [[3, 7]] } }] }));
    await preview.getByRole("button", { name: "Draw" }).click();
    await page.waitForFunction((node) => /stage_point_domain_duplicate/.test(node.textContent), await preview.locator('p[role="status"]').elementHandle());
    assert.equal(await preview.locator("svg > *").count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

// LH-F33 (LH-T08.10): point-domain ownership in repeated sequences is decided by the shared temporal module. A point constituent at an
// internal translated constituent boundary is overridden by the incoming interval and carries no governing marker in any repetition;
// a point constituent at the truncation of a fractional final repetition governs the terminal coordinate and is drawn there.
test("repeated-sequence point constituents: overridden points carry no marker and a terminal point governs (LH-F33), desktop and mobile", async () => {
  const level = (b, e, v) => ({ type: "constant", begin_time: b, end_time: e, parameters: { value: v } });
  const point = (t, v) => ({ type: "tabulated", parameters: { values: [[t, v]] } });
  const sequence = (constituents, period, cycles) => ({ type: "repeated_sequence", begin_time: 0, parameters: { period, number_of_cycles: cycles, sequence: constituents } });
  const markers = async (preview) => preview.locator("svg").evaluate((svg) => {
    const at = (kind) => [...svg.querySelectorAll('circle[data-marker="' + kind + '"]')].map((c) => [Number(c.getAttribute("cx")), Number(c.getAttribute("cy"))]);
    return { filled: at("filled"), open: at("open") };
  });
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const { page, errors, close } = await open({}, viewport, undefined, { pinLocal: true });
    try {
      await select(page, "temporal_parametrizations");
      const preview = await openTemporalTerm(page, "repeated_sequence");
      const draw = async (stage) => {
        await preview.locator("textarea").fill(JSON.stringify(stage));
        await preview.getByRole("button", { name: "Draw" }).click();
        await page.waitForFunction((node) => node.querySelector('p[role="status"]').textContent !== "Evaluating…", await preview.elementHandle());
        assert.equal(await preview.locator(".temporal-message.error").count(), 0, JSON.stringify(stage));
        return markers(preview);
      };
      // Four repetitions of 1 kN, a 2 kN point at 0.025 s and 3 kN (period 0.1 s): the governing (filled) markers equal those of the same
      // sequence without the point constituent, and the overridden point appears in every repetition, first, intermediate and final,
      // only as an open (non-governing) marker at its value, between the two levels.
      const withPoint = await draw(sequence([level(0, 0.025, 1), point(0.025, 2), level(0.025, 0.1, 3)], 0.1, 4));
      const withoutPoint = await draw(sequence([level(0, 0.025, 1), level(0.025, 0.1, 3)], 0.1, 4));
      assert.deepEqual(withPoint.filled, withoutPoint.filled, `${viewport.width} px: overridden internal points are not drawn as governing values`);
      assert.equal(withPoint.open.length, withoutPoint.open.length + 4, `${viewport.width} px: ${JSON.stringify(withPoint)}`);
      const extra = withPoint.open.filter(([x, y]) => !withoutPoint.open.some(([u, v]) => u === x && v === y));
      const levels = withPoint.filled.map(([, y]) => y);
      assert.equal(new Set(extra.map(([, y]) => y)).size, 1, "one point value");
      assert.ok(extra.every(([, y]) => y < Math.max(...levels) && y > Math.min(...levels)), "the point value lies between the levels");
      const xs = extra.map(([x]) => x).sort((p, q) => p - q);
      const steps = xs.slice(1).map((x, i) => x - xs[i]);
      assert.ok(steps.every((d) => Math.abs(d - steps[0]) < 1.5), `${viewport.width} px: one marker per repetition ${JSON.stringify(xs)}`);
      // 2.5 repetitions with the point at 0.5 s of a 1 s reference: the terminal filled marker is the point value 2 kN, between the levels.
      const terminal = await draw(sequence([level(0, 0.5, 1), point(0.5, 2), level(0.5, 1, 3)], 1, 2.5));
      const ys = terminal.filled.map(([, y]) => y);
      const last = terminal.filled.reduce((a, b) => (b[0] > a[0] ? b : a));
      assert.ok(last[1] < Math.max(...ys) && last[1] > Math.min(...ys), `${viewport.width} px: terminal point marker ${JSON.stringify(terminal)}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(overflow, false, `${viewport.width} px: no horizontal overflow`);
      assert.deepEqual(errors, []);
    } finally {
      await close();
    }
  }
});

test("mobile layout keeps the temporal illustration usable without horizontal overflow", async () => {
  for (const width of [390, 360]) {
    const { page, errors, close } = await open({}, { width, height: 800 });
    try {
      await select(page, "temporal_parametrizations");
      const preview = await openTemporalTerm(page, "trapezoidal");
      const box = await preview.locator("svg").boundingBox();
      assert.ok(box.width <= width, "plot width " + box.width);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, "horizontal overflow " + overflow + " px at " + width + " px");
      assert.ok(await preview.getByRole("button", { name: "Draw" }).isVisible());
      // The representative examples keep the panel within the viewport with the longest example label selected.
      await select(page, "loading-histories");
      const examples = page.locator("#examples");
      await examples.locator("> summary").click();
      await examples.locator("select").selectOption("sequence_boundaries");
      for (const selector of [".temporal-preview", ".temporal-preview select", ".temporal-preview textarea", ".temporal-preview > p"]) {
        const right = await examples.locator(selector).first().evaluate((node) => node.getBoundingClientRect().right);
        assert.ok(right <= width, selector + " right edge " + right + " px at " + width + " px");
      }
      assert.deepEqual(errors, []);
    } finally {
      await close();
    }
  }
});

test("Loading Histories representative examples separate incomparable quantities, gaps and vector components", async () => {
  const { page, errors, close } = await open();
  try {
    await select(page, "loading-histories");
    const examples = page.locator("#examples");
    assert.equal(await examples.isVisible(), true);
    await examples.locator("> summary").click();
    const status = examples.locator('p[role="status"]');
    const settledExample = async (id) => {
      await examples.locator("select").selectOption(id);
      await page.waitForFunction((node) => node.textContent !== "Evaluating…", await status.elementHandle());
      return examples.locator(".temporal-plots").evaluate((node) => [...node.querySelectorAll("svg")].map((svg) => ({
        label: svg.querySelector("text[data-label]").textContent,
        polylines: svg.querySelectorAll("polyline").length,
        filled: svg.querySelectorAll('circle[data-marker="filled"]').length,
        open: svg.querySelectorAll('circle[data-marker="open"]').length
      })));
    };
    // A force preload under direct control and a feedback-loop CMOD target: two panels, never joined; the event-based
    // end is reported without predicting the duration.
    let panels = await settledExample("feedback_flexure");
    assert.deepEqual(panels.map(({ label }) => label), ["Loading quantity (direct control): force [kN]",
      "Control target (feedback_loop control): crack_mouth_opening_displacement [mm]"]);
    assert.deepEqual(panels.map(({ polylines }) => polylines), [1, 0]);
    assert.equal(panels[1].filled, 1);
    // Conservative evaluation (LH-R07a): only the initial point of the event-dependent stage, with the module's note.
    assert.equal(panels[1].polylines, 0);
    assert.match(await status.textContent(), /may end at an event \(specimen_failure\); its actual duration is not predicted/);
    assert.match(await status.textContent(), /actual stage duration is not established; only the initial value is shown/);
    assert.match(await status.textContent(), /never joined/);
    // An undocumented interval between two stages is not connected: two polylines with their own end markers.
    panels = await settledExample("creep_with_gap");
    assert.equal(panels.length, 1);
    assert.deepEqual([panels[0].polylines, panels[0].filled, panels[0].open], [2, 4, 0]);
    // Mixed-control repeated sequence (LH-R08): each constituent is drawn in the panel of its own effective quantity.
    panels = await settledExample("sequence_mixed_control");
    assert.deepEqual(panels.map(({ label }) => label), ["Loading quantity (direct control): force [N]",
      "Control target (feedback_loop control): crack_mouth_opening_displacement [mm]"]);
    assert.deepEqual(panels.map(({ polylines }) => polylines), [3, 3]);
    // Repetition boundaries (LH-R05): the incoming repetition governs t = 2 s, where the curve continues at 0 and the
    // observation 8 of the first repetition is excluded (open); the terminal value at t = 4 s is the final tabulated
    // observation 8 (filled), distinct from its left limit 0 (open).
    panels = await settledExample("sequence_boundaries");
    assert.equal(panels.length, 1);
    const boundaryMarkers = await examples.locator(".temporal-plots svg").evaluate((svg) => {
      const y = (circle) => Number(circle.getAttribute("cy"));
      const x = (circle) => Number(circle.getAttribute("cx"));
      const at = (kind) => [...svg.querySelectorAll('circle[data-marker="' + kind + '"]')].map((c) => [x(c), y(c)]);
      return { filled: at("filled"), open: at("open") };
    });
    const order = (list) => list.map(([cx, cy]) => [Math.round(cx), Math.round(cy)]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const [filled, open] = [order(boundaryMarkers.filled), order(boundaryMarkers.open)];
    assert.equal(filled.length, 2, JSON.stringify(boundaryMarkers));
    assert.equal(open.length, 2, JSON.stringify(boundaryMarkers));
    const [x0, x2, x4] = [filled[0][0], open[0][0], filled[1][0]];
    assert.ok(x0 < x2 && x2 < x4 && open[1][0] === x4, JSON.stringify(boundaryMarkers));
    assert.ok(filled[1][1] < filled[0][1], "the terminal value 8 lies above the initial value 0");
    assert.equal(open[1][1], filled[0][1], "the open terminal marker is the left limit 0");
    // A vector history draws its three components.
    panels = await settledExample("vector_displacement");
    assert.equal(panels[0].polylines, 3);
    assert.match(await status.textContent(), /vector components/);
    // Other entity pages have no examples panel.
    await select(page, "tests");
    assert.equal(await examples.isVisible(), false);
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

test("vocabulary illustrations display the quantity and unit of the synthetic record", async () => {
  const { page, errors, close } = await open();
  try {
    await select(page, "temporal_parametrizations");
    const preview = await openTemporalTerm(page, "constant");
    assert.equal(await preview.locator("svg text[data-label]").textContent(), "Loading quantity: temperature [degC]");
    const record = JSON.parse(await preview.locator("textarea").inputValue());
    assert.equal(record.temporal_evolution.length, 1);
    assert.equal(record.temporal_evolution[0].type, "constant");
    assert.deepEqual(errors, []);
  } finally {
    await close();
  }
});

// CIVITA-ADR-EDB-0023 (DAT-T06): the Data entity page and its synthetic regression records.
async function openDataExamples(page) {
  const examples = page.locator("#examples");
  await examples.waitFor();
  if (!(await examples.evaluate((node) => node.open))) await examples.locator("> summary").click();
  await page.locator("#examples-content .data-examples select option").first().waitFor({ state: "attached", timeout: 30000 });
}
const dataIndex = JSON.parse(readSchemaFile("examples/data/index.json"));

test("Data is registered after Loading Histories with its seven vocabularies and a Phase I notice", async () => {
  const { page, errors, close } = await open();
  try {
    const data = await page.evaluate(() => {
      const route = routes.get("data");
      return { vocabularies: route.vocabularies, notice: route.notice, related: route.related };
    });
    assert.deepEqual(data.vocabularies, ["source_presentation_types", "extraction_methods", "quantity_origins",
      "data_column_types", "statistical_descriptors", "data_column_roles", "data_storage_types"]);
    assert.match(data.notice, /CIVITA-ADR-EDB-0023/);
    assert.match(data.notice, /not yet been independently verified or formally accepted/);
    assert.match(data.notice, /not a formal release/);
    assert.deepEqual(data.related, ["tests", "measurement-devices", "physical-quantities", "units"]);
    const order = await page.evaluate(() => experimentalResources.entity.map(({ id }) => id));
    assert.equal(order.at(-1), "data");
    // The legacy Data vocabularies are not registered.
    for (const legacy of ["data_types", "quantity_reported", "quantity_reported_types", "extraction_method_types"]) {
      assert.equal(await page.evaluate((id) => routes.has(id), legacy), false, legacy);
    }
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test("Data examples render every synthetic record with the shared module, CSV files, plots and check results", async () => {
  const { page, errors, close } = await open({}, undefined, page_url, { pinLocal: true });
  try {
    requested.length = 0;
    await select(page, "data");
    await openDataExamples(page);
    const panel = page.locator("#examples-content .data-examples");
    const options = await panel.locator("select option").evaluateAll((nodes) => nodes.map((node) => node.value));
    assert.deepEqual(options, dataIndex.records.map((record) => record.file));
    assert.match(await panel.textContent(), /not experimental data/);
    assert.match(await panel.textContent(), /synthetic/);
    for (const record of dataIndex.records) {
      await panel.locator("select").selectOption(record.file);
      await page.waitForFunction((id) => {
        const text = document.querySelector("#examples-content .data-examples")?.textContent ?? "";
        return text.includes(id) && text.includes("Local and file checks");
      }, record.file.replace(".json", ""), { timeout: 15000 });
      const text = await panel.textContent();
      assert.match(text, /no failed check/, record.configuration + ": " + text.slice(0, 400));
      assert.doesNotMatch(text, /Select Refresh/, record.configuration);
      const json = JSON.parse(readSchemaFile(dataIndex.package_root + "/" + record.file));
      // Every plot whose checks pass is drawn, with one polyline or marker set per ordinate column.
      const plots = await panel.locator("svg.temporal-plot").count();
      assert.equal(plots, (json.plots ?? []).length, record.configuration);
      // The observation table has one header cell per declared column.
      const headers = await panel.locator(".data-table").nth(1).locator("th").count();
      assert.equal(headers, json.columns.length, record.configuration);
    }
    // The module, the CSV files and the synthetic fixture are read from the schema repository at the resolved commit.
    assert.ok(requested.includes("tools/data/core.mjs"));
    assert.ok(requested.includes("examples/data/files/DAT0007_stress_strain.csv"));
    assert.ok(requested.includes("tests/fixtures/data_synthetic_physical_quantities.json"));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test("Data examples keep exact numerical lexemes and distinguish missing values from empty strings", async () => {
  const { page, errors, close } = await open({}, undefined, page_url, { pinLocal: true });
  try {
    await select(page, "data");
    await openDataExamples(page);
    const panel = page.locator("#examples-content .data-examples");
    await panel.locator("select").selectOption("DAT0016.json");
    await page.waitForFunction(() => (document.querySelector("#examples-content .data-examples")?.textContent ?? "").includes("DAT0016"));
    const cells = await panel.locator(".data-table").nth(1).locator("td.number").allTextContents();
    for (const lexeme of ["1.50", "2.000", "1.0e-3", "-0", "9007199254740993", "6.02E23", "1E3"]) {
      assert.ok(cells.includes(lexeme), lexeme + " in " + cells.join(" "));
    }
    await panel.locator("select").selectOption("DAT0011.json");
    await page.waitForFunction(() => (document.querySelector("#examples-content .data-examples")?.textContent ?? "").includes("DAT0011"));
    const table = panel.locator(".data-table").nth(1);
    assert.ok(await table.locator("td.missing").count() > 0);
    assert.ok((await table.locator("td").allTextContents()).includes('""'));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test("Data examples report failed checks from the module instead of drawing invalid plots", async () => {
  const record = JSON.parse(readSchemaFile(dataIndex.package_root + "/DAT0006.json"));
  record.plots = [{ x_column: record.columns[0].name, y_columns: ["undeclared_column"] }];
  const { page, errors, close } = await open({ [dataIndex.package_root + "/DAT0006.json"]: JSON.stringify(record) },
    undefined, page_url, { pinLocal: true });
  try {
    await select(page, "data");
    await openDataExamples(page);
    const panel = page.locator("#examples-content .data-examples");
    await panel.locator("select").selectOption("DAT0006.json");
    await page.waitForFunction(() => (document.querySelector("#examples-content .data-examples")?.textContent ?? "").includes("DAT0006"));
    const text = await panel.textContent();
    assert.match(text, /1 failed/);
    assert.match(text, /plot_references/);
    assert.match(text, /Plot 1 is not drawn/);
    assert.equal(await panel.locator("svg.temporal-plot").count(), 0);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

// Task 08.10: the Physical Quantities Library under Global Resources -> Controlled Vocabularies, served here from a local
// civita-schema checkout (CIVITA_COMMON_SCHEMA_DIR, default ../civita-schema) at a fixed test revision.
const commonSchemaDir = resolve(process.env.CIVITA_COMMON_SCHEMA_DIR ?? new URL("../civita-schema", root).pathname);
const COMMON_REVISION = "fedcba9876543210fedcba9876543210fedcba98";
async function serveCommonSchema(context, overrides = {}) {
  await context.route((target) => target.href.startsWith("https://api.github.com/repos/civita-network/civita-schema/commits/"),
    (route) => route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ sha: COMMON_REVISION }) }));
  const prefix = "https://raw.githubusercontent.com/civita-network/civita-schema/" + COMMON_REVISION + "/";
  await context.route((target) => target.href.startsWith(prefix), (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname.split("/" + COMMON_REVISION + "/")[1]);
    let body;
    try { body = overrides[path] ?? readFileSync(resolve(commonSchemaDir, path), "utf8"); } catch {
      return route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "Not found" });
    }
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body });
  });
}
const physicalQuantitiesPath = "libraries/physical_quantities/physical_quantities.json";
let physicalQuantitiesAvailable = true;
try { readFileSync(resolve(commonSchemaDir, physicalQuantitiesPath)); } catch { physicalQuantitiesAvailable = false; }

test("Physical Quantities is a global controlled vocabulary with an empty-library notice", { skip: !physicalQuantitiesAvailable &&
  "civita-schema checkout without the Physical Quantities Library" }, async () => {
  const { page, errors, close } = await open({}, undefined, page_url, { setup: (context) => serveCommonSchema(context) });
  try {
    const path = await page.evaluate(() => {
      const labels = [];
      for (let node = routes.get("physical-quantities").button.parentElement; node; node = node.parentElement) {
        if (node.tagName === "DETAILS") labels.unshift(node.querySelector(":scope > summary").textContent.trim());
      }
      return labels;
    });
    assert.ok(path.includes("Global Resources") && path.includes("Controlled Vocabularies"), path.join(" > "));
    await select(page, "physical-quantities");
    const library = JSON.parse(readFileSync(resolve(commonSchemaDir, physicalQuantitiesPath), "utf8"));
    const body = await page.locator("main").textContent();
    if (!library.entries.length) assert.match(body, /No entry is adopted yet/);
    assert.match(body, /Task 08\.10/);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test("Physical Quantities shows adopted entries and drops the empty-library notice", { skip: !physicalQuantitiesAvailable &&
  "civita-schema checkout without the Physical Quantities Library" }, async () => {
  const library = JSON.parse(readFileSync(resolve(commonSchemaDir, physicalQuantitiesPath), "utf8"));
  const synthetic = JSON.parse(readFileSync(resolve(commonSchemaDir, "tests/fixtures/physical_quantities/synthetic_library.json"), "utf8"));
  const { page, errors, close } = await open({}, undefined, page_url, { setup: (context) => serveCommonSchema(context,
    { [physicalQuantitiesPath]: JSON.stringify({ ...library, entries: synthetic.entries }) }) });
  try {
    await select(page, "physical-quantities");
    const body = await page.locator("main").textContent();
    assert.doesNotMatch(body, /No entry is adopted yet/);
    for (const entry of synthetic.entries) assert.match(body, new RegExp(entry.term));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
