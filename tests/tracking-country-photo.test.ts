import assert from "node:assert/strict";
import test from "node:test";
import { countryOfHex } from "../lib/tracking/country";
import { isPlanespottersUrl, parsePhoto } from "../lib/tracking/photo";

test("pays d'un code OACI : plages attribuées aux États", () => {
  assert.equal(countryOfHex("ae1234"), "us");
  assert.equal(countryOfHex("AE1234"), "us");
  assert.equal(countryOfHex("3b7a2f"), "fr");
  assert.equal(countryOfHex("3c0001"), "de");
  assert.equal(countryOfHex("43c6e1"), "gb");
  assert.equal(countryOfHex("05c001"), "ml");
  assert.equal(countryOfHex("c00001"), "ca");
});

test("pays d'un code OACI : un territoire prime sur son pays, une adresse non attribuée donne null", () => {
  assert.equal(countryOfHex("400001"), "bm");
  assert.equal(countryOfHex("000000"), null);
  assert.equal(countryOfHex("zzzzzz"), null);
  assert.equal(countryOfHex("abc"), null);
});

test("photo : réponse valide lue, adresses d'un autre site refusées", () => {
  const good = {
    photos: [{ id: "1", thumbnail: { src: "https://t.plnspttrs.net/29145/1_t.jpg" }, link: "https://www.planespotters.net/photo/1/x?utm_source=api", photographer: "  Justin Stöckel " }],
  };
  assert.deepEqual(parsePhoto(good), { src: "https://t.plnspttrs.net/29145/1_t.jpg", link: "https://www.planespotters.net/photo/1/x?utm_source=api", photographer: "Justin Stöckel" });
  assert.equal(parsePhoto({ photos: [] }), null);
  assert.equal(parsePhoto(null), null);
  assert.equal(parsePhoto({ photos: [{ thumbnail: { src: "https://evil.example/a.jpg" }, link: "https://www.planespotters.net/photo/1", photographer: "X" }] }), null);
  assert.equal(parsePhoto({ photos: [{ thumbnail: { src: "https://t.plnspttrs.net/a.jpg" }, link: "https://www.planespotters.net/photo/1", photographer: "" }] }), null);
  assert.equal(isPlanespottersUrl("http://t.plnspttrs.net/a.jpg"), false);
  assert.equal(isPlanespottersUrl("https://planespotters.net.evil.example/a"), false);
});
