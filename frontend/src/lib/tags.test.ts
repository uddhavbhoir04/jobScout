// Run with: npm test  (node's built-in test runner; Node 22+ runs TypeScript directly)
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanHashtag, formatTags, parseTags } from "./tags.ts";

test("a row of hashtags", () => {
  assert.deepEqual(parseTags("#hiring #Python #ReactJS", "hashtag"), ["#hiring", "#python", "#reactjs"]);
});

test("a whole LinkedIn post: only the hashtags", () => {
  const post = "We're #hiring a Senior #Python developer in Pune!\nDM me.\n#remotejobs, #Django.";
  assert.deepEqual(parseTags(post, "hashtag"), ["#hiring", "#python", "#remotejobs", "#django"]);
});

test("LinkedIn's copied text writes hashtag#name", () => {
  assert.deepEqual(parseTags("hashtag#hiring hashtag#pythondeveloper hashtag#hiring", "hashtag"), ["#hiring", "#pythondeveloper"]);
});

test("plain words, commas and new lines, chips copied with their ×", () => {
  assert.deepEqual(parseTags("python, react\nnodejs", "hashtag"), ["#python", "#react", "#nodejs"]);
  assert.deepEqual(parseTags("#python × #react ×", "hashtag"), ["#python", "#react"]);
});

test("punctuation and symbols LinkedIn doesn't allow are dropped", () => {
  assert.equal(cleanHashtag("#Node.js,"), "#nodejs");
  assert.equal(cleanHashtag("##AI!"), "#ai");
  assert.equal(cleanHashtag("#"), "");
});

test("keywords keep spaces; hashtags in pasted text become keywords", () => {
  assert.deepEqual(parseTags("Machine  Learning, data analyst ×\nPython", "keyword"), ["machine learning", "data analyst", "python"]);
  assert.deepEqual(parseTags("Looking for #python and #react devs", "keyword"), ["python", "react"]);
  assert.deepEqual(parseTags("C#, .NET", "keyword"), ["c#", "net"]);
});

test("copy out", () => {
  assert.equal(formatTags(["#python", "#react"], "hashtag"), "#python #react");
  assert.equal(formatTags(["python developer", "react"], "keyword"), "python developer, react");
});

test("a row of cells copied from Excel / Sheets (tabs)", () => {
  assert.deepEqual(parseTags("python developer\treact\tnode.js", "keyword"), ["python developer", "react", "node.js"]);
  assert.deepEqual(parseTags("#python\t#react", "hashtag"), ["#python", "#react"]);
});

test("hashtags in scripts with vowel signs stay whole", () => {
  assert.deepEqual(parseTags("#नौकरी #jobs", "hashtag"), ["#नौकरी", "#jobs"]);
  assert.equal(cleanHashtag("#नौकरी!"), "#नौकरी");
});

test("space-separated PascalCase/compound tags split in both hashtag and keyword modes", () => {
  const pasted =
    "FullStackDeveloper MERNStackDeveloper NodeJSDeveloper ReactDeveloper Redis Microservices HyderabadJobs";
  assert.equal(parseTags(pasted, "hashtag").length, 7);
  assert.deepEqual(parseTags(pasted, "keyword"), [
    "fullstackdeveloper",
    "mernstackdeveloper",
    "nodejsdeveloper",
    "reactdeveloper",
    "redis",
    "microservices",
    "hyderabadjobs",
  ]);
  // Multi-word job titles with spaces still stay as one keyword
  assert.deepEqual(parseTags("NodeJS Developer", "keyword"), ["nodejs developer"]);
  assert.deepEqual(parseTags("Senior Python Backend Developer", "keyword"), ["senior python backend developer"]);
});
